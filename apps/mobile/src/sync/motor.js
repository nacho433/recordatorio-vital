// Motor de sincronización offline-first.
// Cada corrida, en este orden de prioridad:
//   1) sube los pedidos de ayuda (caidas_pendientes),
//   2) sube la cola de confirmaciones,
//   3) sube las métricas de voz,
//   4) sube las lecturas de presión nuevas de Health Connect (solo Android),
//   5) baja el feed de la ventana (hoy + 48 h) y los teléfonos de los acompañantes,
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
import { aFilaLocal } from '@rv/client';
import { aLectura, enLotes } from '../salud/lecturas';

const HORIZONTE_H = 48;
const DIA_MS = 24 * 3600 * 1000;
// Lecturas de Health Connect: la primera vez se traen los últimos 30 días (lo
// que Health Connect permite sin el permiso de historial). Después se relee
// una ventana de 7 días hacia atrás desde la última marca, porque el reloj
// puede pasar a Health Connect una medición horas después de tomarla. De esa
// ventana se envían solo los registros agregados o cambiados después de la
// marca (metadata.lastModifiedTime), con 10 min de margen; el servidor es
// idempotente por hc_record_id, así que un reenvío no duplica.
const PRIMERA_LECTURA_MS = 30 * DIA_MS;
const RELECTURA_MS = 7 * DIA_MS;
const MARGEN_MARCA_MS = 10 * 60 * 1000;
const RETENCION_H = 48; // lo anterior a esto se borra del teléfono

function inicioDelDia(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// fuenteLecturas: adaptador de Health Connect (src/salud/healthConnect.js), o
// null donde no hay salud (iOS) y en los tests que no lo usan.
// enPrimerPlano: Health Connect solo se lee con la app abierta (no se pide el
// permiso de lectura en segundo plano), así que la tarea de fondo lo saltea.
export function createMotor({ getDb, endpoints, alarmas, getUsuario, fuenteLecturas = null, enPrimerPlano = () => true, ahora = () => new Date(), logger = console }) {
  let corriendo = null;
  const oyentes = new Set();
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
      const lista = vinculos
        .filter((v) => v.estado === 'activo' && v.cuidador_telefono)
        .map((v) => ({ nombre: v.cuidador_nombre, telefono: v.cuidador_telefono }));
      await metaRepo.escribir(db, metaRepo.CLAVES.ACOMPANANTES, JSON.stringify(lista));
    } catch (err) {
      if (err.code === 'SESSION_EXPIRED') throw err;
      logger.warn?.('[sync] no se pudieron actualizar los acompañantes:', err.code || err.message);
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

  // Lecturas de presión: después de las otras colas (son las menos urgentes;
  // Health Connect las conserva, así que esperar no pierde nada). Si Health
  // Connect no está listo o falla, no bloquea el resto del sync.
  async function subirLecturas(db) {
    const resultado = { enviadas: 0, descartadas: 0, sinRed: false };
    if (!fuenteLecturas || !enPrimerPlano()) return resultado;
    if ((await fuenteLecturas.disponibilidad()) !== 'listo') return resultado;

    const t = ahora();
    const hasta = t.toISOString();
    const marca = await metaRepo.leer(db, metaRepo.CLAVES.HC_ULTIMA_LECTURA);
    const desde = new Date(marca ? Date.parse(marca) - RELECTURA_MS : t.getTime() - PRIMERA_LECTURA_MS).toISOString();
    const cambiadoDesde = marca ? Date.parse(marca) - MARGEN_MARCA_MS : -Infinity;

    let pageToken = null;
    do {
      let pagina;
      try {
        pagina = await fuenteLecturas.leerPresion({ desde, hasta, pageToken });
      } catch (err) {
        logger.warn?.('[sync] no se pudo leer Health Connect:', err.message);
        return resultado; // la marca no avanza: se reintenta en la próxima corrida
      }
      const validas = [];
      for (const r of pagina.registros) {
        const modificado = Date.parse(r.metadata?.lastModifiedTime);
        if (Number.isFinite(modificado) && modificado < cambiadoDesde) continue; // ya enviado antes
        const lectura = aLectura(r, t);
        if (lectura) validas.push(lectura);
        else resultado.descartadas += 1;
      }
      for (const lote of enLotes(validas)) {
        try {
          await endpoints.registrarLecturas(lote);
          resultado.enviadas += lote.length;
        } catch (err) {
          if (err.code === 'SESSION_EXPIRED') throw err;
          if (err.isNetwork) {
            resultado.sinRed = true;
            return resultado;
          }
          if (!err.isPermanent) return resultado; // servidor caído: se reintenta sin avanzar la marca
          // Ya se validó con las reglas del servidor: un rechazo permanente es
          // un error de la app. Se descarta el lote para no trabar la subida.
          logger.warn?.('[sync] lote de lecturas rechazado:', err.code);
          resultado.descartadas += lote.length;
        }
      }
      pageToken = pagina.pageToken;
    } while (pageToken);

    if (resultado.descartadas) logger.warn?.(`[sync] ${resultado.descartadas} lecturas descartadas por inválidas`);
    await metaRepo.escribir(db, metaRepo.CLAVES.HC_ULTIMA_LECTURA, hasta);
    return resultado;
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

  async function correr() {
    const usuario = await getUsuario();
    if (!usuario) return { omitido: true };
    const db = await getDb();
    if (usuario.rol !== 'adulto_mayor') {
      await conciliarPerfil(db); // el acompañante también usa la app con su propio nivel
      return { omitido: true };
    }
    const res = { caidas: 0, subidas: 0, rechazadas: 0, feedActualizado: false, alarmas: 0, error: null };

    try {
      const caidas = await subirCaidas(db);
      res.caidas = caidas.subidas;
      if (caidas.sinRed) throw Object.assign(new Error('sin conexión'), { isNetwork: true });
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
      const db = await getDb();
      const t = ahora().toISOString();
      const nueva = await colaRepo.encolar(db, { instancia_id: instanciaId, canal, confirmado_en: t, creado_en: t });
      if (nueva) {
        const fila = await feedRepo.obtener(db, instanciaId);
        await feedRepo.marcarConfirmado(db, instanciaId, { canal, confirmado_en: t });
        await telemetria.anotarConfirmacion(db, fila, ahora()).catch(() => {}); // nunca frena una confirmación
      }
      await alarmas.cancelar(instanciaId);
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
      try {
        await enviarCaida(c);
        await caidasRepo.marcarSubida(db, id);
        enviada = true;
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
      return { enviada };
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

    // "Ahora no" al ofrecer conectar la presión del reloj (se puede conectar después)
    async presionPospuesta() {
      return (await metaRepo.leer(await getDb(), metaRepo.CLAVES.PRESION_POSPUESTA)) === '1';
    },

    async posponerPresion() {
      await metaRepo.escribir(await getDb(), metaRepo.CLAVES.PRESION_POSPUESTA, '1');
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
