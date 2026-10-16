// Conversión y validación de lecturas de presión de Health Connect (pura, sin
// módulos nativos). Las reglas son las mismas que valida el servicio health
// (services/health/app/models/esquemas.py): si una lectura no las cumple se
// descarta acá, así una sola lectura rara no hace rechazar el lote entero cada
// vez y la cola no se traba. Son reglas TÉCNICAS, nunca clínicas (regla 7.1).

// Solo lecturas de Samsung Health (regla 7.5): así `fuente =
// 'health_connect_samsung'` en el servidor es fiel al origen real.
export const ORIGEN_SAMSUNG = 'com.sec.android.app.shealth';

export const MAX_LOTE = 500;
const MARGEN_RELOJ_MS = 5 * 60 * 1000;
// Particiones de health.vital_readings (docs/fase-6-salud.md)
const PARTICION_DESDE = Date.parse('2026-01-01T00:00:00.000Z');
const PARTICION_HASTA = Date.parse('2028-01-01T00:00:00.000Z');

const entero = (v) => (Number.isFinite(v) ? Math.round(v) : NaN);
const enRango = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

// Registro BloodPressure de Health Connect → cuerpo de POST /salud/lecturas,
// o null si no se puede enviar. Nunca incluye frecuencia cardíaca (no se pide
// READ_HEART_RATE: decisión de privacidad de la Fase 6).
export function aLectura(registro, ahora = new Date()) {
  if (registro?.metadata?.dataOrigin !== ORIGEN_SAMSUNG) return null;
  const id = registro.metadata.id;
  if (typeof id !== 'string' || id.length < 1 || id.length > 128) return null;

  const sistolica = entero(registro.systolic?.inMillimetersOfMercury);
  const diastolica = entero(registro.diastolic?.inMillimetersOfMercury);
  if (!enRango(sistolica, 40, 300) || !enRango(diastolica, 20, 200) || sistolica <= diastolica) return null;

  const t = Date.parse(registro.time);
  if (!Number.isFinite(t)) return null;
  if (t > ahora.getTime() + MARGEN_RELOJ_MS) return null;
  if (t < PARTICION_DESDE || t >= PARTICION_HASTA) return null;

  return { hc_record_id: id, sistolica, diastolica, medido_en: new Date(t).toISOString() };
}

export function enLotes(lista, tamano = MAX_LOTE) {
  const lotes = [];
  for (let i = 0; i < lista.length; i += tamano) lotes.push(lista.slice(i, i + tamano));
  return lotes;
}
