// Motor de sincronización offline-first.
// Cada corrida, en este orden de prioridad:
//   1) sube los pedidos de ayuda (caidas_pendientes),
//   2) sube la cola de confirmaciones,
//   3) sube las métricas de voz,
//   4) baja el feed de la ventana (hoy + 48 h) y los teléfonos de los acompañantes,
//   5) reprograma las alarmas locales con lo que haya en el teléfono.
// El paso 5 se hace siempre, aun sin conexión.
//
// Confirmar es local primero: se encola, se marca en feed_cache y se cancela
// la alarma al instante; la subida ocurre cuando haya red. Pedir ayuda también
// se encola primero, pero se intenta enviar en el momento, sin esperar al sync.
import * as caidasRepo from '../db/caidasRepo';
import * as feedRepo from '../db/feedRepo';
import * as colaRepo from '../db/colaRepo';
import * as metaRepo from '../db/metaRepo';
import * as metricasVozRepo from '../db/metricasVozRepo';
import { aFilaLocal } from '@rv/client';

const HORIZONTE_H = 48;
const RETENCION_H = 48; // lo anterior a esto se borra del teléfono

function inicioDelDia(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function createMotor({ getDb, endpoints, alarmas, getUsuario, ahora = () => new Date(), logger = console }) {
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

  async function correr() {
    const usuario = await getUsuario();
    if (!usuario || usuario.rol !== 'adulto_mayor') return { omitido: true };
    const db = await getDb();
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
      await bajarFeed(db, usuario);
      res.feedActualizado = true;
      await guardarAcompanantes(db);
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
      if (nueva) await feedRepo.marcarConfirmado(db, instanciaId, { canal, confirmado_en: t });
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

    // La explicación del botón de ayuda (y el permiso de ubicación) se muestra una sola vez
    async ayudaExplicada() {
      return (await metaRepo.leer(await getDb(), metaRepo.CLAVES.AYUDA_EXPLICADA)) === '1';
    },

    async marcarAyudaExplicada() {
      await metaRepo.escribir(await getDb(), metaRepo.CLAVES.AYUDA_EXPLICADA, '1');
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
