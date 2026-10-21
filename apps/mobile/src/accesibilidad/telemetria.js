// Telemetría del motor de accesibilidad (Fase 8.2a): SOLO en el teléfono.
// Contadores agregados por día de los últimos 7 días, en sync_meta. Nunca se
// envía al servidor y se borra al cerrar sesión (metaRepo.vaciar).
//
// No es la instrumentación del piloto (8.2b, tablas estudio_*): esto alimenta
// las sugerencias del motor; aquello mide tareas en sesiones supervisadas.
import {
  evaluarAccesibilidad, registrarDemora, registrarToqueAccidental, registrarVoz, silenciarDesde,
} from '@rv/client';
import * as metaRepo from '../db/metaRepo';

const C = metaRepo.CLAVES;

async function leerJSON(db, clave, defecto) {
  const v = await metaRepo.leer(db, clave);
  try {
    return v ? JSON.parse(v) : defecto;
  } catch {
    return defecto;
  }
}

async function actualizar(db, cambio) {
  const t = await leerJSON(db, C.TELEMETRIA_ACCESIBILIDAD, { dias: {} });
  await metaRepo.escribir(db, C.TELEMETRIA_ACCESIBILIDAD, JSON.stringify(cambio(t)));
}

// Demora en confirmar una toma: solo medicación y solo si ya era la hora
export async function anotarConfirmacion(db, fila, ahora) {
  if (!fila || fila.tipo_origen !== 'medicacion') return;
  const minutos = (ahora.getTime() - new Date(fila.programado_para).getTime()) / 60000;
  if (minutos < 0) return; // confirmada antes de hora: no es una demora
  await actualizar(db, (t) => registrarDemora(t, ahora, minutos));
}

export async function anotarToqueAccidental(db, ahora) {
  await actualizar(db, (t) => registrarToqueAccidental(t, ahora));
}

// Una conversación de voz: si terminó sin entender, todos sus intentos fueron
// no entendidos; si entendió, todos menos el último.
export async function anotarVoz(db, { intencion, intentos }, ahora) {
  const noEntendidas = intencion === 'no_entendido' ? intentos : Math.max(0, intentos - 1);
  await actualizar(db, (t) => registrarVoz(t, ahora, { intentos, noEntendidas }));
}

// ¿Corresponde sugerir un nivel? (la persona decide)
export async function sugerencia(db, { nivel, ajusteManual, escalaSistema, ahora }) {
  const resultado = evaluarAccesibilidad({
    telemetria: await leerJSON(db, C.TELEMETRIA_ACCESIBILIDAD, { dias: {} }),
    nivel,
    ajusteManual,
    escalaSistema,
    r1Evaluada: (await metaRepo.leer(db, C.R1_EVALUADA)) === '1',
    silenciadoHasta: await metaRepo.leer(db, C.SUGERENCIA_SILENCIADA_HASTA),
    hoy: ahora,
  });
  // R1 se mira "al primer uso": si no corresponde, ya no se vuelve a evaluar
  if (!resultado || resultado.regla !== 'R1') await metaRepo.escribir(db, C.R1_EVALUADA, '1');
  return resultado;
}

export async function rechazar(db, ahora) {
  await metaRepo.escribir(db, C.SUGERENCIA_SILENCIADA_HASTA, silenciarDesde(ahora));
  await metaRepo.escribir(db, C.R1_EVALUADA, '1');
}

export async function aceptar(db) {
  await metaRepo.escribir(db, C.R1_EVALUADA, '1');
}

export const leerTelemetria = (db) => leerJSON(db, C.TELEMETRIA_ACCESIBILIDAD, { dias: {} });
