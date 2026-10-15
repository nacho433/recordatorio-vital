// Motor de sincronización offline-first.
// Cada corrida: 1) sube la cola de confirmaciones, 2) baja el feed de la
// ventana (hoy + 48 h) y 3) reprograma las alarmas locales con lo que haya en
// el teléfono. El paso 3 se hace siempre, aun sin conexión.
//
// Confirmar es local primero: se encola, se marca en feed_cache y se cancela
// la alarma al instante; la subida ocurre cuando haya red.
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
    const res = { subidas: 0, rechazadas: 0, feedActualizado: false, alarmas: 0, error: null };

    try {
      const cola = await subirCola(db, usuario);
      Object.assign(res, { subidas: cola.subidas, rechazadas: cola.rechazadas });
      if (cola.sinRed) throw Object.assign(new Error('sin conexión'), { isNetwork: true });
      const metricas = await subirMetricasVoz(db);
      res.metricasVoz = metricas.subidas;
      if (metricas.sinRed) throw Object.assign(new Error('sin conexión'), { isNetwork: true });
      await bajarFeed(db, usuario);
      res.feedActualizado = true;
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

    async estado() {
      const db = await getDb();
      return {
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
