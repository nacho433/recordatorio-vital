// Motor de sincronización offline-first.
// Cada corrida, en este orden de prioridad:
//   0) recibe los pulsos medidos en el reloj (Data Layer → lecturas_pendientes);
//      no necesita internet: reloj y teléfono se hablan por Bluetooth.
//      Después, la presión que midió el Galaxy Watch con Samsung Health Monitor,
//      leída de Samsung Health en el teléfono (6R.5b); tampoco necesita internet,
//   1) sube los pedidos de ayuda (caidas_pendientes) y, como respaldo, las
//      caídas que detectó el reloj (si el envío nativo todavía no las subió),
//   2) sube la cola de confirmaciones,
//   3) sube las métricas de voz,
//   4) sube las lecturas (presión cargada a mano y pulso del reloj),
//   5) baja el feed de la ventana (hoy + 48 h) y los teléfonos de los acompañantes;
//      si alguno puede ver la ubicación, actualiza la última conocida (6U.4b),
//   6) reprograma las alarmas locales con lo que haya en el teléfono.
// El paso 6 se hace siempre, aun sin conexión.
//
// Confirmar es local primero: se encola, se marca en feed_cache y se cancela
// la alarma al instante; la subida ocurre cuando haya red. Pedir ayuda también
// se encola primero, pero se intenta enviar en el momento, sin esperar al sync.
import * as caidasRepo from '../db/caidasRepo';
import * as perfilLocal from '../accesibilidad/perfilLocal';
import * as telemetria from '../accesibilidad/telemetria';
import * as feedRepo from '../db/feedRepo';
import * as colaRepo from '../db/colaRepo';
import * as metaRepo from '../db/metaRepo';
import * as metricasVozRepo from '../db/metricasVozRepo';
import * as lecturasRepo from '../db/lecturasRepo';
import {
  aFilaLocal, controlQueCumple, decodificarCaidaReloj, decodificarPulsoReloj, lecturaDesdeSamsung,
  lecturaManualDesdeFormulario, validarLecturaManual, verificarLecturaReloj,
} from '@rv/client';

const HORIZONTE_H = 48;
// Presión automática (6R.5b, D5): la primera vez se leen 30 días; después, una
// ventana de 7 días hacia atrás desde la última lectura, así entran también las
// mediciones que Samsung sincroniza tarde
const SAMSUNG_PRIMERA_VEZ_MS = 30 * 24 * 3600 * 1000;
const SAMSUNG_VENTANA_MS = 7 * 24 * 3600 * 1000;
const RETENCION_H = 48; // lo anterior a esto se borra del teléfono
// Token de caídas: 7 días de vigencia; se renueva cuando le quedan menos de 6
const RENOVAR_TOKEN_CAIDAS_SI_QUEDAN_MS = 6 * 24 * 3600 * 1000;
// Última ubicación conocida en el sync (6U.4b, U10): como mucho cada 15 minutos
export const UBICACION_SYNC_CADA_MS = 15 * 60 * 1000;

function inicioDelDia(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// generarId: UUID para id_origen de cada lectura (expo-crypto en la app; se
// inyecta para poder testear). Se llama UNA vez, al crear la lectura.
// reloj: adaptador de la Data Layer y del lado nativo de las caídas
// (modules/rv-reloj), o null donde no hay reloj (iOS) y en los tests que no lo usan.
// apiUrl: el gateway, para el envío nativo de las caídas con la app cerrada.
// ubicacion: { posicion() } → { lat, lon, obtenida_en } o null, para la última
// conocida del sync (6U.4b); null en los tests que no la usan.
// samsung: adaptador de Samsung Health (modules/rv-samsung-salud), o null donde
// no existe (iOS, tests que no lo usan): queda la carga manual, que es la base.
export function createMotor({
  getDb, endpoints, alarmas, getUsuario, generarId, reloj = null, samsung = null, apiUrl = null, ubicacion = null,
  ahora = () => new Date(), logger = console,
}) {
  let corriendo = null;
  const oyentes = new Set();
  // Lecturas del reloj que conviene confirmar con un tensiómetro de brazo (6R.6b):
  // solo el medido_en, SOLO EN MEMORIA. El aviso es de calidad del dato en el
  // momento: no se guarda en la base, no se envía y no escala.
  const lecturasParaVerificar = new Set();

  // Confirmación local de un control de presión (6R.6b): misma cola que las tomas
  // (sube en el sync, sin red funciona igual) y cancela su alarma. Sin la
  // telemetría de accesibilidad, que mide la demora en confirmar REMEDIOS.
  async function confirmarMedicion(db, instanciaId, canal, confirmadoEn) {
    const nueva = await colaRepo.encolar(db, {
      instancia_id: instanciaId, canal, confirmado_en: confirmadoEn, creado_en: ahora().toISOString(),
    });
    if (nueva) await feedRepo.marcarConfirmado(db, instanciaId, { canal, confirmado_en: confirmadoEn });
    await alarmas.cancelar(instanciaId).catch(() => {});
    return nueva;
  }

  // Cumplido automático (6R.6b, A1 y B1/B2): una lectura de presión registrada
  // (carga manual o reloj) cumple el control sin cumplir cuya ventana contiene su
  // medido_en, el más cercano (empate: el más temprano), con canal automatico y
  // confirmado_en = medido_en. Se resuelve en el teléfono, con lo que ya está en
  // feed_cache: no se cruzan datos entre servicios (regla 3).
  async function cumplirControl(db, medidoEn) {
    const usuario = await getUsuario();
    if (!usuario) return null;
    const control = controlQueCumple(medidoEn, await feedRepo.controlesSinCumplir(db, usuario.id));
    if (!control) return null;
    await confirmarMedicion(db, control.id, 'automatico', medidoEn);
    return control.id;
  }

  async function referenciaBrazalete(db) {
    try {
      return JSON.parse((await metaRepo.leer(db, metaRepo.CLAVES.REFERENCIA_BRAZALETE)) || 'null');
    } catch {
      return null;
    }
  }
  const avisar = () => oyentes.forEach((fn) => fn());

  function enviarCaida(c) {
    const ubicacion = c.lat != null && c.lon != null ? { lat: c.lat, lon: c.lon } : undefined;
    return endpoints.registrarCaida(c.detectado_en, ubicacion);
  }

  // Pedidos de ayuda: primero que todo. El servidor es idempotente por
  // detectado_en, así que reenviar uno que ya llegó no genera un segundo aviso.
  // Un 503 (la caída quedó guardada pero no se pudo avisar) no es permanente:
  // se reintenta en la próxima corrida.
  async function subirCaidas(db) {
    const resultado = { subidas: 0, rechazadas: 0, sinRed: false };
    for (const c of await caidasRepo.pendientes(db)) {
      try {
        await enviarCaida(c);
        await caidasRepo.marcarSubida(db, c.id);
        resultado.subidas += 1;
      } catch (err) {
        if (err.code === 'SESSION_EXPIRED') throw err;
        if (err.isPermanent) {
          await caidasRepo.marcarRechazada(db, c.id, `${err.status} ${err.code}: ${err.message}`);
          logger.warn?.('[sync] pedido de ayuda rechazado:', err.code);
          resultado.rechazadas += 1;
          continue;
        }
        await caidasRepo.marcarFallo(db, c.id, err.isNetwork ? 'sin conexión' : `${err.status} ${err.code}`);
        if (err.isNetwork) {
          resultado.sinRed = true;
          break;
        }
      }
    }
    return resultado;
  }

  // Teléfonos de los acompañantes activos, guardados para llamarlos sin datos.
  // No es crítico: si falla se conserva la última lista conocida.
  async function guardarAcompanantes(db) {
    try {
      const vinculos = await endpoints.relationships();
      // 6U.4b (U10): ¿algún acompañante activo puede ver la ubicación?
      const alguienVe = vinculos.some((v) => v.estado === 'activo' && v.puede_ver_ubicacion);
      await metaRepo.escribir(db, metaRepo.CLAVES.UBICACION_COMPARTIDA, alguienVe ? '1' : '0');
      const lista = vinculos
        .filter((v) => v.estado === 'activo' && v.cuidador_telefono)
        .map((v) => ({ nombre: v.cuidador_nombre, telefono: v.cuidador_telefono }));
      await metaRepo.escribir(db, metaRepo.CLAVES.ACOMPANANTES, JSON.stringify(lista));
      // También al almacenamiento seguro nativo: el aviso de una caída del reloj con
      // la app cerrada ofrece "Llamar a {acompañante}"
      if (reloj) await reloj.guardarAcompanantes(lista).catch(() => {});
    } catch (err) {
      if (err.code === 'SESSION_EXPIRED') throw err;
      logger.warn?.('[sync] no se pudieron actualizar los acompañantes:', err.code || err.message);
    }
  }

  // 6U.4b (U10): la última ubicación conocida se actualiza en el sync SOLO
  // mientras algún acompañante tenga el permiso (lo dice el último sync de los
  // vínculos), y como mucho cada UBICACION_SYNC_CADA_MS. No es crítico: si falla,
  // queda la anterior. Nunca pide permisos: sin "todo el tiempo" o sin posición,
  // no envía nada.
  async function actualizarUbicacion(db) {
    if (!ubicacion) return false;
    if ((await metaRepo.leer(db, metaRepo.CLAVES.UBICACION_COMPARTIDA)) !== '1') return false;
    const ultima = Date.parse((await metaRepo.leer(db, metaRepo.CLAVES.ULTIMA_UBICACION_SYNC)) ?? '');
    if (Number.isFinite(ultima) && ahora().getTime() - ultima < UBICACION_SYNC_CADA_MS) return false;
    try {
      const pos = await ubicacion.posicion();
      if (!pos) return false;
      await endpoints.enviarUbicacion({ lat: pos.lat, lon: pos.lon }, pos.obtenida_en);
      await metaRepo.escribir(db, metaRepo.CLAVES.ULTIMA_UBICACION_SYNC, ahora().toISOString());
      return true;
    } catch (err) {
      if (err.code === 'SESSION_EXPIRED') throw err;
      logger.warn?.('[sync] no se pudo actualizar la ubicación:', err.code || err.message);
      return false;
    }
  }

  async function subirCola(db, usuario) {
    const resultado = { subidas: 0, rechazadas: 0, sinRed: false };
    for (const c of await colaRepo.pendientes(db)) {
      try {
        const inst = await endpoints.confirm(usuario.id, c.instancia_id, {
          canal: c.canal,
          confirmado_en: c.confirmado_en,
        });
        await colaRepo.marcarSubida(db, c.id);
        if (inst?.confirmado_en) {
          await feedRepo.marcarConfirmado(db, c.instancia_id, {
            canal: inst.canal_confirmacion, confirmado_en: new Date(inst.confirmado_en).toISOString(),
          });
        }
        resultado.subidas += 1;
      } catch (err) {
        if (err.code === 'SESSION_EXPIRED') throw err;
        if (err.isPermanent) {
          await colaRepo.marcarRechazada(db, c.id, `${err.status} ${err.code}: ${err.message}`);
          resultado.rechazadas += 1;
          continue;
        }
        await colaRepo.marcarFallo(db, c.id, err.isNetwork ? 'sin conexión' : `${err.status} ${err.code}`);
        // Sin red no tiene sentido seguir intentando el resto en esta corrida
        if (err.isNetwork) {
          resultado.sinRed = true;
          break;
        }
      }
    }
    return resultado;
  }

  // Métricas de voz: después de las confirmaciones (tienen prioridad). Mismo
  // manejo de errores; si el servicio voice falla, no bloquea el resto del sync.
  async function subirMetricasVoz(db) {
    const resultado = { subidas: 0, sinRed: false };
    for (const m of await metricasVozRepo.pendientes(db)) {
      try {
        await endpoints.registrarInteraccionVoz({
          intencion: m.intencion,
          exito: m.exito === 1,
          intentos: m.intentos,
          duracion_ms: m.duracion_ms,
          reconocido_en: m.reconocido_en,
        });
        await metricasVozRepo.marcarSubida(db, m.id);
        resultado.subidas += 1;
      } catch (err) {
        if (err.code === 'SESSION_EXPIRED') throw err;
        if (err.isPermanent) {
          await metricasVozRepo.marcarRechazada(db, m.id, `${err.status} ${err.code}: ${err.message}`);
          continue;
        }
        await metricasVozRepo.marcarFallo(db, m.id, err.isNetwork ? 'sin conexión' : `${err.status} ${err.code}`);
        if (err.isNetwork) {
          resultado.sinRed = true;
          break;
        }
      }
    }
    return resultado;
  }

  // Caídas del reloj, RESPALDO de JavaScript (6R.4b). El camino principal es el
  // envío nativo con la app cerrada (EnvioCaidaWorker). Si ese no pudo (sin token,
  // por ejemplo), al abrir la app se suben acá. CRÍTICO: con el detectado_en del
  // DataItem TAL CUAL, nunca la hora de llegada: si los dos caminos mandan la
  // misma caída, la idempotencia del servidor (user_id, detectado_en) la une.
  // El DataItem se borra recién cuando el servidor la tiene (o la rechaza para siempre).
  async function subirCaidasDelReloj() {
    const resultado = { subidas: 0, sinRed: false };
    if (!reloj) return resultado;
    let items;
    try {
      items = await reloj.caidasPendientes();
    } catch (err) {
      logger.warn?.('[sync] no se pudieron leer las caídas del reloj:', err.message);
      return resultado;
    }
    for (const item of items) {
      const caida = decodificarCaidaReloj(item.datos);
      if (!caida) {
        logger.warn?.('[sync] caída del reloj mal formada, se descarta:', item.uri);
        await reloj.confirmarCaida(item.uri).catch(() => {});
        continue;
      }
      try {
        await endpoints.registrarCaida(caida.detectado_en, undefined, { origen: caida.origen });
        resultado.subidas += 1;
      } catch (err) {
        if (err.code === 'SESSION_EXPIRED') throw err;
        if (err.isNetwork) {
          resultado.sinRed = true;
          break;
        }
        if (!err.isPermanent) continue; // 503: se reintenta (el DataItem sigue ahí)
        logger.warn?.('[sync] caída del reloj rechazada:', err.code);
      }
      await reloj.confirmarCaida(item.uri).catch(() => {});
    }
    return resultado;
  }

  // Token de caídas (6R.4a/b): el envío nativo lo necesita para subir una caída
  // con la app cerrada. Se renueva en la sincronización, que también corre en
  // segundo plano (expo-background-task, sobre WorkManager): se pide uno nuevo
  // cuando el que hay tiene más de un día (le quedan menos de 6 de sus 7). Si el
  // teléfono no sincroniza en 7 días, vence y el aviso remoto se pausa (límite
  // declarado); el botón de ayuda y la llamada local siguen.
  async function renovarTokenCaidas() {
    if (!reloj || !apiUrl) return;
    try {
      const vence = await reloj.credencialVenceEn();
      if (vence && Date.parse(vence) - ahora().getTime() > RENOVAR_TOKEN_CAIDAS_SI_QUEDAN_MS) return;
      const { token, vence_en } = await endpoints.tokenCaidas();
      await reloj.guardarCredencial(token, vence_en, apiUrl);
    } catch (err) {
      if (err.code === 'SESSION_EXPIRED') throw err;
      logger.warn?.('[sync] no se pudo renovar el token de caídas:', err.code || err.message);
    }
  }

  // Pulso del reloj (6R.2b): cada DataItem de /rv/pulso/ es una medición. Se
  // guarda en la cola local y RECIÉN DESPUÉS se confirma (se borra el DataItem,
  // y el borrado llega al reloj). Si el insert falla, no se confirma: la Data
  // Layer lo vuelve a entregar. Una entrega repetida no duplica (id_origen
  // UNIQUE). Un ítem mal formado se descarta y se confirma, para no traer
  // siempre lo mismo. Nunca bloquea el resto del sync.
  async function recibirDelReloj(db) {
    const resultado = { recibidas: 0, repetidas: 0, descartadas: 0 };
    if (!reloj) return resultado;
    let items;
    try {
      items = await reloj.pulsosPendientes();
    } catch (err) {
      logger.warn?.('[sync] no se pudo leer el reloj:', err.message);
      return resultado;
    }
    for (const item of items) {
      const lectura = decodificarPulsoReloj(item.datos);
      if (!lectura) {
        logger.warn?.('[sync] pulso del reloj mal formado, se descarta:', item.uri);
        resultado.descartadas += 1;
        await reloj.confirmarPulso(item.uri).catch(() => {});
        continue;
      }
      try {
        const nueva = await lecturasRepo.encolarSiNoExiste(db, { ...lectura, creado_en: ahora().toISOString() });
        resultado[nueva ? 'recibidas' : 'repetidas'] += 1;
      } catch (err) {
        logger.warn?.('[sync] no se pudo guardar un pulso del reloj, se reintenta:', err.message);
        continue; // sin confirmar: la Data Layer lo vuelve a entregar
      }
      await reloj.confirmarPulso(item.uri).catch((err) => {
        logger.warn?.('[sync] no se pudo confirmar un pulso del reloj:', err.message); // vuelve y no duplica
      });
    }
    if (resultado.recibidas) avisar();
    return resultado;
  }

  // Presión automática (6R.5b, docs/decision-fase6.md §13): lee de Samsung
  // Health lo que midió el Galaxy Watch con Samsung Health Monitor y lo encola
  // en lecturas_pendientes, con id_origen = el uid ESTABLE de Samsung Health.
  // - Solo si ya está conectada (permiso otorgado): nunca muestra pantallas.
  // - Relee una ventana (D5). Los uid ya encolados de esa ventana se recuerdan en
  //   sync_meta (sin valores), para no reenviar lo que el servidor ya tiene; si
  //   igual se reenviara, el servidor no duplica (idempotencia por id_origen).
  // - La marca avanza solo si la lectura salió bien. Nunca bloquea el resto del sync.
  async function recibirDeSamsung(db) {
    const resultado = { recibidas: 0, repetidas: 0, descartadas: 0 };
    if (!samsung) return resultado;
    try {
      if ((await samsung.estado()) !== 'listo') return resultado;
      const t = ahora();
      const marca = await metaRepo.leer(db, metaRepo.CLAVES.SAMSUNG_MARCA);
      const desde = marca
        ? new Date(Math.min(Date.parse(marca), t.getTime()) - SAMSUNG_VENTANA_MS)
        : new Date(t.getTime() - SAMSUNG_PRIMERA_VEZ_MS);
      let vistos = {};
      try {
        vistos = JSON.parse((await metaRepo.leer(db, metaRepo.CLAVES.SAMSUNG_VISTOS)) || '{}') || {};
      } catch {
        vistos = {};
      }

      // Sin red sirve la referencia cacheada; sin referencia, solo el criterio (b)
      const referencia = await referenciaBrazalete(db);
      for (const punto of await samsung.leerPresion(desde.toISOString())) {
        const lectura = lecturaDesdeSamsung(punto);
        if (!lectura) {
          resultado.descartadas += 1; // no se puede enviar tal cual: no se adivina
          continue;
        }
        if (vistos[lectura.id_origen]) {
          resultado.repetidas += 1;
          continue;
        }
        const nueva = await lecturasRepo.encolarSiNoExiste(db, { ...lectura, creado_en: t.toISOString() });
        resultado[nueva ? 'recibidas' : 'repetidas'] += 1;
        vistos[lectura.id_origen] = lectura.medido_en;
        if (nueva && verificarLecturaReloj(lectura, referencia)) lecturasParaVerificar.add(lectura.medido_en);
        if (nueva) await cumplirControl(db, lectura.medido_en);
      }

      // Solo se recuerdan los de la ventana que se va a releer la próxima vez
      const limite = t.getTime() - SAMSUNG_VENTANA_MS;
      vistos = Object.fromEntries(Object.entries(vistos).filter(([, medido]) => Date.parse(medido) >= limite));
      await metaRepo.escribir(db, metaRepo.CLAVES.SAMSUNG_VISTOS, JSON.stringify(vistos));
      await metaRepo.escribir(db, metaRepo.CLAVES.SAMSUNG_MARCA, t.toISOString());
    } catch (err) {
      logger.warn?.('[sync] no se pudo leer la presión de Samsung Health:', err.message);
    }
    if (resultado.recibidas) avisar();
    return resultado;
  }

  // Lecturas de presión cargadas a mano (6R.1b): después de las otras colas
  // (son las menos urgentes). Siempre se reenvía el MISMO id_origen, así que un
  // reintento no duplica. La fila se borra apenas el servidor la tiene, o si la
  // rechaza para siempre (ya se validó con sus reglas: sería un error de la app).
  async function subirLecturas(db) {
    const resultado = { enviadas: 0, rechazadas: 0, sinRed: false };
    for (const l of await lecturasRepo.pendientes(db)) {
      try {
        await endpoints.registrarLecturas([{
          id_origen: l.id_origen,
          fuente: l.fuente,
          sistolica: l.sistolica,
          diastolica: l.diastolica,
          frecuencia_cardiaca: l.frecuencia_cardiaca,
          medido_en: l.medido_en,
        }]);
        await lecturasRepo.borrar(db, l.id);
        resultado.enviadas += 1;
      } catch (err) {
        if (err.code === 'SESSION_EXPIRED') throw err;
        if (err.isPermanent) {
          logger.warn?.('[sync] lectura de presión rechazada:', err.code);
          await lecturasRepo.borrar(db, l.id);
          resultado.rechazadas += 1;
          continue;
        }
        await lecturasRepo.marcarFallo(db, l.id, err.isNetwork ? 'sin conexión' : `${err.status} ${err.code}`);
        if (err.isNetwork) {
          resultado.sinRed = true;
          break;
        }
      }
    }
    return resultado;
  }

  // Referencia de brazalete (6R.6b): la mediana de 30 días que calcula health se
  // cachea en sync_meta en cada sync, para usarla sin red. No es crítica: si falla
  // queda la anterior; si health dice que no hay (menos de 3 lecturas), se guarda null.
  async function actualizarReferenciaBrazalete(db, usuario) {
    if (!samsung) return; // solo la usa la presión del reloj
    try {
      const r = await endpoints.referenciaPresion(usuario.id);
      const valor = r?.sistolica != null && r?.diastolica != null ? { sistolica: r.sistolica, diastolica: r.diastolica } : null;
      await metaRepo.escribir(db, metaRepo.CLAVES.REFERENCIA_BRAZALETE, JSON.stringify(valor));
    } catch (err) {
      if (err.code === 'SESSION_EXPIRED') throw err;
      logger.warn?.('[sync] no se pudo actualizar la referencia de brazalete:', err.code || err.message);
    }
  }

  async function bajarFeed(db, usuario) {
    const t = ahora();
    const desde = inicioDelDia(t).toISOString();
    const hasta = new Date(t.getTime() + HORIZONTE_H * 3600 * 1000).toISOString();
    const items = await endpoints.feed(usuario.id, { from: desde, to: hasta });
    const marca = t.toISOString();
    const filas = items.map((i) => aFilaLocal(i, usuario.id, marca));
    await feedRepo.guardarVentana(db, usuario.id, filas, {
      desde,
      hasta,
      limpiarAntesDe: new Date(t.getTime() - RETENCION_H * 3600 * 1000).toISOString(),
    });
    await metaRepo.escribir(db, metaRepo.CLAVES.ULTIMA_BAJADA_FEED, marca);
  }

  async function reprogramarAlarmas(db, usuario) {
    const filas = await feedRepo.programables(db, usuario.id, ahora().toISOString());
    return alarmas.reprogramar(filas);
  }

  // Nivel de accesibilidad (Fase 8.1): para cualquier rol. No es crítico: si
  // falla, el teléfono sigue con el nivel que tiene y se reintenta luego.
  async function conciliarPerfil(db) {
    try {
      const antes = (await perfilLocal.leer(db)).nivel;
      const despues = await perfilLocal.conciliar(db, endpoints);
      if (despues.nivel !== antes) avisar();
    } catch (err) {
      if (err.code === 'SESSION_EXPIRED') throw err;
      logger.warn?.('[sync] no se pudo conciliar el perfil de accesibilidad:', err.code || err.message);
    }
  }

  // Confirmación local (sin red): se encola, se marca en "Hoy" y se cancela la
  // alarma. `confirmadoEn` viene de la alarma nativa cuando la persona tocó
  // "Ya la tomé" con la app cerrada y el motor la registra más tarde.
  async function confirmarLocal(db, instanciaId, canal, confirmadoEn) {
    const t = confirmadoEn ?? ahora().toISOString();
    const nueva = await colaRepo.encolar(db, { instancia_id: instanciaId, canal, confirmado_en: t, creado_en: ahora().toISOString() });
    if (nueva) {
      const fila = await feedRepo.obtener(db, instanciaId);
      await feedRepo.marcarConfirmado(db, instanciaId, { canal, confirmado_en: t });
      await telemetria.anotarConfirmacion(db, fila, new Date(t)).catch(() => {}); // nunca frena una confirmación
    }
    await alarmas.cancelar(instanciaId);
    return nueva;
  }

  // "Ya la tomé" desde la alarma nativa que todavía no pasó por el motor
  // (docs/fase-3-alarma-nativa.md): se registra con su hora real y se borra del
  // lado nativo recién después de guardarla.
  async function recogerConfirmacionesDeAlarma(db) {
    if (!alarmas.confirmacionesPendientes) return 0; // sin alarma nativa
    const pendientes = await alarmas.confirmacionesPendientes().catch(() => []);
    for (const c of pendientes) {
      await confirmarLocal(db, c.instanciaId, 'toque', c.confirmadoEn);
      await alarmas.borrarConfirmacion(c.instanciaId).catch(() => {});
    }
    return pendientes.length;
  }

  async function correr() {
    const usuario = await getUsuario();
    if (!usuario) return { omitido: true };
    const db = await getDb();
    if (usuario.rol !== 'adulto_mayor') {
      await conciliarPerfil(db); // el acompañante también usa la app con su propio nivel
      return { omitido: true };
    }
    const res = { caidas: 0, subidas: 0, rechazadas: 0, feedActualizado: false, alarmas: 0, error: null };
    // Antes que nada y sin depender de internet: lo confirmado en la alarma nativa
    // y lo que midió el reloj
    res.confirmadasEnAlarma = await recogerConfirmacionesDeAlarma(db);
    res.pulsosReloj = (await recibirDelReloj(db)).recibidas;
    res.presionSamsung = (await recibirDeSamsung(db)).recibidas;

    try {
      const caidas = await subirCaidas(db);
      res.caidas = caidas.subidas;
      if (caidas.sinRed) throw Object.assign(new Error('sin conexión'), { isNetwork: true });
      const caidasReloj = await subirCaidasDelReloj();
      res.caidasReloj = caidasReloj.subidas;
      if (caidasReloj.sinRed) throw Object.assign(new Error('sin conexión'), { isNetwork: true });
      const cola = await subirCola(db, usuario);
      Object.assign(res, { subidas: cola.subidas, rechazadas: cola.rechazadas });
      if (cola.sinRed) throw Object.assign(new Error('sin conexión'), { isNetwork: true });
      const metricas = await subirMetricasVoz(db);
      res.metricasVoz = metricas.subidas;
      if (metricas.sinRed) throw Object.assign(new Error('sin conexión'), { isNetwork: true });
      const lecturas = await subirLecturas(db);
      res.lecturas = lecturas.enviadas;
      if (lecturas.sinRed) throw Object.assign(new Error('sin conexión'), { isNetwork: true });
      await bajarFeed(db, usuario);
      res.feedActualizado = true;
      await guardarAcompanantes(db);
      res.ubicacion = await actualizarUbicacion(db);
      await actualizarReferenciaBrazalete(db, usuario);
      await renovarTokenCaidas();
      await conciliarPerfil(db);
      await metaRepo.escribir(db, metaRepo.CLAVES.ULTIMA_SYNC_OK, ahora().toISOString());
    } catch (err) {
      res.error = err.isNetwork ? 'sin_conexion' : err.code || 'error';
      if (!err.isNetwork) logger.warn?.('[sync]', err.message);
    }
    // Las alarmas se reprograman siempre con lo que haya en el teléfono
    res.alarmas = await reprogramarAlarmas(db, usuario);
    avisar();
    return res;
  }

  // Mientras se borran los datos (cierre de sesión) no arrancan corridas nuevas
  let bloqueado = false;
  // Hubo trabajo nuevo (confirmación o métrica) mientras corría una sync: esa
  // corrida ya leyó las colas, así que al terminar se hace una más
  let trabajoNuevo = false;

  const motor = {
    // Una sola corrida a la vez; si ya hay una, se espera esa. Si durante la
    // corrida entró trabajo nuevo, se encadena otra antes de resolver.
    sincronizar() {
      if (bloqueado) return Promise.resolve({ omitido: true });
      if (!corriendo) {
        corriendo = (async () => {
          let res;
          do {
            trabajoNuevo = false;
            res = await correr();
          } while (trabajoNuevo && !bloqueado);
          return res;
        })().finally(() => { corriendo = null; });
      }
      return corriendo;
    },

    // Avisa que hay algo nuevo para subir y dispara la sincronización
    avisarTrabajoNuevo() {
      if (corriendo) trabajoNuevo = true;
      motor.sincronizar().catch(() => {});
    },

    // Confirmación local inmediata (funciona sin red); devuelve false si ya
    // estaba confirmada en el teléfono
    async confirmar(instanciaId, canal = 'toque') {
      const nueva = await confirmarLocal(await getDb(), instanciaId, canal);
      avisar();
      motor.avisarTrabajoNuevo();
      return nueva;
    },

    // Botón "Necesito ayuda" (ya confirmado con el segundo toque). Se guarda
    // primero en el teléfono, así nunca se pierde, y se intenta enviar en el
    // momento. Devuelve { enviada }: si es false, queda en la cola y la
    // pantalla ofrece llamar al acompañante.
    async pedirAyuda({ ubicacion } = {}) {
      const db = await getDb();
      const t = ahora().toISOString();
      const id = await caidasRepo.encolar(db, { detectado_en: t, lat: ubicacion?.lat, lon: ubicacion?.lon, creado_en: t });
      avisar();
      const c = await caidasRepo.obtener(db, id);
      let enviada = false;
      let pedidoUbicacionId = null;
      try {
        const r = await enviarCaida(c);
        await caidasRepo.marcarSubida(db, id);
        enviada = true;
        // 6U.4b (U8): sin ubicación, health pidió la del teléfono; con este id
        // la pantalla de ayuda lo responde en primer plano, sin esperar al push
        pedidoUbicacionId = r?.pedido_ubicacion_id ?? null;
      } catch (err) {
        if (err.isPermanent && err.code !== 'SESSION_EXPIRED') {
          await caidasRepo.marcarRechazada(db, id, `${err.status} ${err.code}: ${err.message}`);
          logger.warn?.('[sync] pedido de ayuda rechazado:', err.code);
        } else {
          await caidasRepo.marcarFallo(db, id, err.isNetwork ? 'sin conexión' : `${err.status} ${err.code}`);
        }
      }
      avisar();
      // Si no salió, el resto del sync lo reintenta cuando vuelva la red
      if (!enviada) motor.avisarTrabajoNuevo();
      return pedidoUbicacionId ? { enviada, pedidoUbicacionId } : { enviada };
    },

    // Nivel de accesibilidad del teléfono (Fase 8.1): se aplica al instante,
    // también sin red, y el sync lo concilia con auth
    async perfilAccesibilidad() {
      return perfilLocal.leer(await getDb());
    },

    // Motor de accesibilidad (8.2a): telemetría local y sugerencias
    async registrarToqueAccidental() {
      await telemetria.anotarToqueAccidental(await getDb(), ahora()).catch(() => {});
    },

    async sugerenciaAccesibilidad({ escalaSistema = 1 } = {}) {
      const db = await getDb();
      const perfil = await perfilLocal.leer(db);
      return telemetria.sugerencia(db, { nivel: perfil.nivel, ajusteManual: perfil.ajuste_manual, escalaSistema, ahora: ahora() });
    },

    // Sí: se aplica sin marcar ajuste_manual (el motor puede volver a sugerir
    // subir más adelante). No: se silencia 7 días.
    async responderSugerencia(sugerencia, aceptada) {
      const db = await getDb();
      if (aceptada) {
        await telemetria.aceptar(db);
        return motor.elegirNivel(sugerencia.nivelSugerido, { ajusteManual: false });
      }
      await telemetria.rechazar(db, ahora());
      avisar();
      return null;
    },

    // Aviso de un cambio de nivel que vino de afuera (8.3): "Así está bien"
    async descartarCambioRemoto() {
      await perfilLocal.descartarCambioRemoto(await getDb());
      avisar();
    },

    async elegirNivel(nivel, { ajusteManual = true } = {}) {
      const perfil = await perfilLocal.elegir(await getDb(), nivel, { ajusteManual, ahora: ahora() });
      avisar();
      motor.avisarTrabajoNuevo();
      return perfil;
    },

    // La explicación del botón de ayuda (y el permiso de ubicación) se muestra una sola vez
    async ayudaExplicada() {
      return (await metaRepo.leer(await getDb(), metaRepo.CLAVES.AYUDA_EXPLICADA)) === '1';
    },

    async marcarAyudaExplicada() {
      await metaRepo.escribir(await getDb(), metaRepo.CLAVES.AYUDA_EXPLICADA, '1');
    },

    // Carga manual de presión (6R.1b): se valida con las reglas del servidor,
    // se guarda primero en el teléfono (funciona sin red) con un id_origen
    // generado una sola vez, y se sube en el sync. Devuelve { errores } si el
    // formulario no es válido, o { encolada: true }.
    async cargarPresion(formulario) {
      const errores = validarLecturaManual(formulario);
      if (Object.keys(errores).length) return { errores };
      const db = await getDb();
      const t = ahora().toISOString();
      const lectura = lecturaManualDesdeFormulario(formulario, { idOrigen: generarId(), medidoEn: t });
      await lecturasRepo.encolar(db, { ...lectura, creado_en: t });
      await cumplirControl(db, t); // un control de presión de este momento queda cumplido
      avisar();
      motor.avisarTrabajoNuevo();
      return { encolada: true };
    },

    // "Me medí con otro equipo" (6R.6b, A3): autorreporte SIN registro de presión,
    // canal toque. Solo para controles de presión (los remedios usan confirmar).
    async marcarMedidoSinRegistro(instanciaId) {
      const db = await getDb();
      const fila = await feedRepo.obtener(db, instanciaId);
      if (fila?.tipo_origen !== 'medicion_presion') return false;
      const nueva = await confirmarMedicion(db, instanciaId, 'toque', ahora().toISOString());
      avisar();
      motor.avisarTrabajoNuevo();
      return nueva;
    },

    // Presión automática (6R.5b). 'no_disponible' donde no hay módulo (iOS);
    // el resto de los estados vienen del módulo nativo (Medicion.kt)
    async estadoSamsung() {
      if (!samsung) return 'no_disponible';
      try {
        return await samsung.estado();
      } catch (err) {
        logger.warn?.('[sync] no se pudo consultar Samsung Health:', err.message);
        return 'error';
      }
    },

    // Muestra la pantalla de permiso de Samsung Health (solo lectura de presión).
    // Si queda conectada, sincroniza enseguida para traer lo que ya hay.
    async conectarSamsung() {
      if (!samsung) return 'no_disponible';
      const estado = await samsung.pedirPermiso();
      if (estado === 'listo') motor.avisarTrabajoNuevo();
      return estado;
    },

    // "Ya me medí": trae de Samsung Health lo que haya y lo sube. llego indica
    // si ya está en el teléfono una medición tomada desde `desde` (aunque la
    // haya traído otra sincronización, por ejemplo al desbloquear la pantalla).
    async buscarPresionDelReloj({ desde }) {
      const r = await motor.sincronizar();
      let vistos = {};
      try {
        vistos = JSON.parse((await metaRepo.leer(await getDb(), metaRepo.CLAVES.SAMSUNG_VISTOS)) || '{}') || {};
      } catch {
        vistos = {};
      }
      const llego = Object.values(vistos).some((medido) => Date.parse(medido) >= Date.parse(desde));
      // Aviso de verificación (calidad del dato): si alguna lectura del reloj de
      // ahora lo amerita. Se consume al mostrarlo: no se repite ni queda guardado.
      const paraVerificar = [...lecturasParaVerificar].filter((medido) => Date.parse(medido) >= Date.parse(desde));
      paraVerificar.forEach((m) => lecturasParaVerificar.delete(m));
      return { llego, verificar: paraVerificar.length > 0, sinConexion: r?.error === 'sin_conexion' };
    },

    async acompanantes() {
      const valor = await metaRepo.leer(await getDb(), metaRepo.CLAVES.ACOMPANANTES);
      try {
        return valor ? JSON.parse(valor) : [];
      } catch {
        return [];
      }
    },

    async estado() {
      const db = await getDb();
      return {
        caidasPendientes: await caidasRepo.contarPendientes(db),
        pendientes: await colaRepo.contarPendientes(db),
        lecturasPendientes: await lecturasRepo.contarPendientes(db),
        ultimaSyncOk: await metaRepo.leer(db, metaRepo.CLAVES.ULTIMA_SYNC_OK),
      };
    },

    // Métrica de una conversación de voz: se encola y se sube cuando haya red
    async registrarMetricaVoz(metrica) {
      const db = await getDb();
      await metricasVozRepo.encolar(db, { ...metrica, creado_en: ahora().toISOString() });
      await telemetria.anotarVoz(db, metrica, ahora()).catch(() => {});
      motor.avisarTrabajoNuevo();
    },

    async obtenerFila(instanciaId) {
      return feedRepo.obtener(await getDb(), instanciaId);
    },

    async filasDelRango(userId, desde, hasta) {
      return feedRepo.delRango(await getDb(), userId, desde, hasta);
    },

    // Al cerrar sesión: el teléfono puede pasar a otra persona. Espera la
    // corrida en curso para que no vuelva a escribir después del borrado.
    async borrarTodo() {
      bloqueado = true;
      try {
        if (corriendo) await corriendo.catch(() => {});
        const db = await getDb();
        await alarmas.cancelarTodas();
        await feedRepo.vaciar(db);
        await colaRepo.vaciar(db);
        await metaRepo.vaciar(db);
        await metricasVozRepo.vaciar(db);
        await caidasRepo.vaciar(db);
        await lecturasRepo.vaciar(db);
        lecturasParaVerificar.clear();
        // El token de caídas y los teléfonos, del almacenamiento seguro nativo
        if (reloj) await reloj.borrarCredencial().catch(() => {});
      } finally {
        bloqueado = false;
      }
      avisar();
    },

    suscribir(fn) {
      oyentes.add(fn);
      return () => oyentes.delete(fn);
    },
  };
  return motor;
}
