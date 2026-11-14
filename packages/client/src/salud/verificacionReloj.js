// Presión del reloj: avisos de CALIDAD DEL DATO (6R.6b, docs/decision-fase6.md
// §13.8, decisión C2). El Consenso Argentino de HTA 2025 indica que la medición
// sin brazalete no debe usarse para evaluar ni manejar la hipertensión: el reloj
// se registra y se muestra ("registro sí, evaluación no"), con un aviso
// permanente, y la referencia es el tensiómetro DE BRAZO (nunca de muñeca).
//
// verificarLecturaReloj NO evalúa la salud (regla 7.1): no compara contra
// umbrales clínicos. Señala que conviene confirmar una lectura del reloj con un
// tensiómetro de brazo cuando (a) se aleja de la propia referencia de brazalete
// de la persona, o (b) su forma sugiere un error de medición. El aviso no
// muestra el número, no se guarda, no se envía y no escala.

// Aviso permanente junto a cada lectura del reloj (app, dirigido a la persona)
export const AVISO_RELOJ = 'Medición aproximada del reloj; para mayor precisión usá un tensiómetro de brazo.';
// La misma idea en el panel, que lee un acompañante (tercera persona)
export const AVISO_RELOJ_PANEL = 'Medición aproximada del reloj; para mayor precisión, se recomienda un tensiómetro de brazo.';
// Aviso de verificación, en el momento en que llega la lectura (nunca "alta" ni "peligrosa")
export const AVISO_VERIFICACION = 'Este valor es llamativo y el reloj es aproximado. Confirmalo con un tensiómetro de brazo.';

// Parámetros de CALIDAD DEL DATO, no de salud. Ajustables y documentados.
// - lejania*: distancia (mmHg) a la mediana de 30 días de sus lecturas de brazo (criterio a);
// - diferencial*: presión diferencial (máxima − mínima) fuera de [min, max] = forma de
//   medición dudosa (criterio b). Ojo: en adultos mayores una diferencial ancha (> 100)
//   puede ser frecuente; por eso es un parámetro a calibrar en el piloto.
export const PARAMETROS_VERIFICACION = Object.freeze({
  lejaniaSistolica: 25,
  lejaniaDiastolica: 15,
  diferencialMin: 20,
  diferencialMax: 100,
});

const numero = (v) => typeof v === 'number' && Number.isFinite(v);

// lectura: { sistolica, diastolica } del reloj.
// referencia: { sistolica, diastolica } = medianas de 30 días de sus lecturas de
// brazo (las calcula health), o null si no hay (menos de 3 lecturas, o todavía no
// se sincronizó). Sin referencia se aplica solo el criterio (b) (criterio c).
// Devuelve true si conviene mostrar AVISO_VERIFICACION.
export function verificarLecturaReloj(lectura, referencia, parametros = PARAMETROS_VERIFICACION) {
  if (!lectura || !numero(lectura.sistolica) || !numero(lectura.diastolica)) return false;
  const diferencial = lectura.sistolica - lectura.diastolica;
  // (b) forma de medición dudosa: no depende de ningún valor absoluto de presión
  if (diferencial < parametros.diferencialMin || diferencial > parametros.diferencialMax) return true;
  // (c) sin referencia de brazo no hay con qué comparar: no se usa ningún umbral fijo
  if (!referencia || !numero(referencia.sistolica) || !numero(referencia.diastolica)) return false;
  // (a) lejos de su propia referencia de brazalete
  return Math.abs(lectura.sistolica - referencia.sistolica) >= parametros.lejaniaSistolica
    || Math.abs(lectura.diastolica - referencia.diastolica) >= parametros.lejaniaDiastolica;
}
