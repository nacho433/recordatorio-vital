// Instrumentación del piloto (Fase 8.2b, sección 5.2 de la tesina): compara
// toques fallidos y tiempos de tarea entre la línea base y el uso del sistema.
//
// - Solo registra con una SESIÓN DE ESTUDIO abierta por quien supervisa
//   (consentimiento informado, sección 9). Fuera de una sesión no guarda nada.
// - Anónima: la sesión se identifica con un código de participante.
// - Nunca frena la app: cualquier error se ignora.
import * as estudioRepo from '../db/estudioRepo';

export const TAREAS = ['confirmar_toma', 'cargar_remedio', 'pedir_ayuda', 'cancelar_ayuda', 'responder_voz', 'cargar_presion'];
export const FASES = ['linea_base', 'sistema'];
// Código anónimo: letras, números y guiones (sin espacios ni nombres completos)
export const CODIGO_VALIDO = /^[A-Za-z0-9-]{2,20}$/;

export function createEstudio({ getDb, nivelActual, ahora = () => new Date(), logger = console }) {
  let sesion; // cache: undefined = sin leer, null = sin sesión abierta
  const tareasEnCurso = new Map(); // tarea -> instante de inicio
  const oyentes = new Set();
  const avisar = () => oyentes.forEach((fn) => fn());

  async function sesionActual() {
    if (sesion === undefined) sesion = (await estudioRepo.sesionAbierta(await getDb())) ?? null;
    return sesion;
  }

  async function registrar(evento) {
    try {
      const s = await sesionActual();
      if (!s) return; // sin sesión de estudio no se registra nada
      const t = ahora().toISOString();
      await estudioRepo.registrarEvento(await getDb(), s.id, { ...evento, nivel_accesibilidad: await nivelActual(), creado_en: t });
      avisar();
    } catch (err) {
      logger.warn?.('[estudio] no se pudo registrar el evento:', err.message);
    }
  }

  return {
    sesionActual,

    async abrir({ codigo, fase }) {
      if (!CODIGO_VALIDO.test(codigo ?? '')) throw new Error('Código de participante inválido');
      if (!FASES.includes(fase)) throw new Error('Fase inválida');
      const db = await getDb();
      const abierta = await estudioRepo.sesionAbierta(db);
      if (abierta) await estudioRepo.cerrarSesion(db, abierta.id, ahora()); // una sola a la vez
      await estudioRepo.abrirSesion(db, { codigo, fase, ahora: ahora() });
      sesion = await estudioRepo.sesionAbierta(db);
      tareasEnCurso.clear();
      avisar();
      return sesion;
    },

    async cerrar() {
      const s = await sesionActual();
      if (!s) return;
      await estudioRepo.cerrarSesion(await getDb(), s.id, ahora());
      sesion = null;
      tareasEnCurso.clear();
      avisar();
    },

    // siNoEnCurso: no reinicia el reloj de una tarea que ya empezó (pantallas que se recargan)
    iniciarTarea(tarea, { siNoEnCurso = false } = {}) {
      if (!TAREAS.includes(tarea) || (siNoEnCurso && tareasEnCurso.has(tarea))) return;
      tareasEnCurso.set(tarea, ahora());
    },

    // Una tarea que empezó pero no corresponde registrar (por ejemplo, se pidió
    // ayuda: la tarea "cancelar_ayuda" que empezó a la vez no se completa ni falla)
    descartarTarea(tarea) {
      tareasEnCurso.delete(tarea);
    },

    // Termina una tarea iniciada (si no se inició, no hace nada). exito: 1 o 0.
    async terminarTarea(tarea, exito) {
      const inicio = tareasEnCurso.get(tarea);
      if (!inicio) return;
      tareasEnCurso.delete(tarea);
      const fin = ahora();
      await registrar({
        tipo_evento: 'tarea', tarea, inicio: inicio.toISOString(), fin: fin.toISOString(),
        duracion_ms: Math.max(0, fin.getTime() - inicio.getTime()), exito: exito ? 1 : 0,
      });
    },

    toqueFallido() {
      return registrar({ tipo_evento: 'toque_fallido', inicio: ahora().toISOString() });
    },

    toqueAccidental() {
      return registrar({ tipo_evento: 'toque_accidental', inicio: ahora().toISOString() });
    },

    suscribir(fn) {
      oyentes.add(fn);
      return () => oyentes.delete(fn);
    },
  };
}
