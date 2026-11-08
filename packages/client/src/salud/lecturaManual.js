// Carga manual de presión (Fase 6R.1, docs/decision-fase6.md): la persona se
// mide con un tensiómetro de brazalete y carga los números en el teléfono.
//
// Los rangos son TÉCNICOS (que el número sea medible), los mismos que valida el
// servicio health; nunca clínicos: no se dice si un valor es alto o bajo
// (regla 7.1). Los mensajes piden revisar el número, nunca juzgan el valor.
// El contrato (apps/mobile/src/contrato) verifica que coincidan con el servidor.

export const RANGOS_LECTURA = Object.freeze({
  sistolica: Object.freeze({ min: 40, max: 300 }),
  diastolica: Object.freeze({ min: 20, max: 200 }),
  frecuencia_cardiaca: Object.freeze({ min: 20, max: 250 }),
});

const MENSAJES = {
  sistolica: 'Revisá el número de la máxima.',
  diastolica: 'Revisá el número de la mínima.',
  frecuencia_cardiaca: 'Revisá el número del pulso.',
};

// Texto del formulario → entero, o null si está vacío; NaN si no es un número entero
function aEntero(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return null;
  return /^\d{1,3}$/.test(t) ? Number(t) : Number.NaN;
}

const enRango = (valor, { min, max }) => Number.isInteger(valor) && valor >= min && valor <= max;

// Formulario { sistolica, diastolica, frecuencia_cardiaca? } (textos) → errores por campo
export function validarLecturaManual({ sistolica, diastolica, frecuencia_cardiaca }) {
  const errores = {};
  const sis = aEntero(sistolica);
  const dia = aEntero(diastolica);
  const fc = aEntero(frecuencia_cardiaca);
  if (!enRango(sis, RANGOS_LECTURA.sistolica)) errores.sistolica = MENSAJES.sistolica;
  if (!enRango(dia, RANGOS_LECTURA.diastolica)) errores.diastolica = MENSAJES.diastolica;
  if (fc !== null && !enRango(fc, RANGOS_LECTURA.frecuencia_cardiaca)) errores.frecuencia_cardiaca = MENSAJES.frecuencia_cardiaca;
  // Coherencia técnica (la máxima siempre es mayor que la mínima), como el servidor
  if (!errores.sistolica && !errores.diastolica && sis <= dia) {
    errores.diastolica = 'Revisá los números: la máxima tiene que ser mayor que la mínima.';
  }
  return errores;
}

// Formulario válido → cuerpo de una lectura para POST /salud/lecturas.
// idOrigen se genera UNA vez, al crear la lectura, y se reenvía igual en cada
// reintento de la cola offline (idempotencia).
export function lecturaManualDesdeFormulario({ sistolica, diastolica, frecuencia_cardiaca }, { idOrigen, medidoEn }) {
  const fc = aEntero(frecuencia_cardiaca);
  return {
    id_origen: idOrigen,
    fuente: 'carga_manual',
    sistolica: aEntero(sistolica),
    diastolica: aEntero(diastolica),
    frecuencia_cardiaca: fc,
    medido_en: medidoEn,
  };
}
