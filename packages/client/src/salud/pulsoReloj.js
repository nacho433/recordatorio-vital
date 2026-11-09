// Pulso del reloj (Fase 6R.2b): decodifica el contenido de un DataItem de la
// Wearable Data Layer (/rv/pulso/<id_origen>) en una lectura para la cola
// local. El formato es el de CodecPulso en el reloj, fijado en
// contratos/datalayer/pulso-v1.json, que verifican los tests de los dos lados.
//
// Estricto: un ítem que no es exactamente una lectura válida de esta versión
// devuelve null (no se adivina). Los rangos son los técnicos del servidor.
import { RANGOS_LECTURA } from './lecturaManual.js';

export const VERSION_PULSO_RELOJ = 1;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function decodificarPulsoReloj(datos) {
  if (!datos || typeof datos !== 'object') return null;
  const { id_origen, frecuencia_cardiaca: fc, medido_en, v } = datos;
  if (v !== VERSION_PULSO_RELOJ) return null;
  if (typeof id_origen !== 'string' || !UUID_RE.test(id_origen)) return null;
  const { min, max } = RANGOS_LECTURA.frecuencia_cardiaca;
  if (!Number.isInteger(fc) || fc < min || fc > max) return null;
  if (typeof medido_en !== 'string' || !Number.isFinite(Date.parse(medido_en))) return null;
  return { id_origen, fuente: 'reloj_wear_os', frecuencia_cardiaca: fc, medido_en };
}
