// Presión automática (Fase 6R.5, docs/decision-fase6.md §13): la medición del
// Galaxy Watch con Samsung Health Monitor llega a Samsung Health, y el módulo
// nativo rv-samsung-salud la lee con el Samsung Health Data SDK. Esta función
// convierte cada medición en el cuerpo de POST /salud/lecturas.
//
// Estricta, como la del pulso del reloj: una medición que no se puede enviar
// tal cual devuelve null y se descarta (no se adivina). El servidor rechaza el
// lote ENTERO si una lectura es inválida, así que nunca se le manda una dudosa.
// Los rangos son los técnicos del servidor; nunca clínicos (regla 7.1).
import { RANGOS_LECTURA } from './lecturaManual.js';

export const FUENTE_SAMSUNG = 'samsung_health_monitor';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Samsung entrega la presión como Float (121.0): se redondea al entero en mmHg
function entero(valor, { min, max }) {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return null;
  const n = Math.round(valor);
  return n >= min && n <= max ? n : null;
}

// { uid, sistolica, diastolica, pulso?, medido_en } → lectura, o null.
// id_origen es el uid ESTABLE de Samsung Health: la ventana de 7 días que se
// relee trae la misma medición con el mismo uid y el servidor no la duplica.
export function lecturaDesdeSamsung(punto) {
  if (!punto || typeof punto !== 'object') return null;
  const { uid, medido_en } = punto;
  if (typeof uid !== 'string' || !UUID_RE.test(uid)) return null;
  if (typeof medido_en !== 'string' || !Number.isFinite(Date.parse(medido_en))) return null;
  const sistolica = entero(punto.sistolica, RANGOS_LECTURA.sistolica);
  const diastolica = entero(punto.diastolica, RANGOS_LECTURA.diastolica);
  if (sistolica === null || diastolica === null || sistolica <= diastolica) return null;
  // El pulso es opcional: si falta o no es medible, la presión igual se envía
  const frecuencia_cardiaca = punto.pulso == null ? null : entero(punto.pulso, RANGOS_LECTURA.frecuencia_cardiaca);
  return { id_origen: uid.toLowerCase(), fuente: FUENTE_SAMSUNG, sistolica, diastolica, frecuencia_cardiaca, medido_en };
}
