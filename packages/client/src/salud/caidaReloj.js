// Caída detectada por el reloj (Fase 6R.3b): decodifica el contenido de un
// DataItem de la Wearable Data Layer (/rv/caida/<id_origen>). El formato es el
// de CodecCaida en el reloj, fijado en contratos/datalayer/caida-v1.json, que
// verifican los tests de los dos lados. Solo el evento: nunca el acelerómetro.
// La integración con la cola de caídas del teléfono es de la 6R.4.
//
// Estricto: si no es exactamente una caída válida de esta versión, null.
export const VERSION_CAIDA_RELOJ = 1;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function decodificarCaidaReloj(datos) {
  if (!datos || typeof datos !== 'object') return null;
  const { id_origen, detectado_en, v } = datos;
  if (v !== VERSION_CAIDA_RELOJ) return null;
  if (typeof id_origen !== 'string' || !UUID_RE.test(id_origen)) return null;
  if (typeof detectado_en !== 'string' || !Number.isFinite(Date.parse(detectado_en))) return null;
  return { id_origen, origen: 'automatico', detectado_en };
}
