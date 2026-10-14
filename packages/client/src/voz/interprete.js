// Intérprete de respuestas habladas a "¿Ya tomaste tu remedio?".
// Por reglas explícitas (determinista, offline y testeable), en español
// rioplatense. Devuelve { intencion, frase, motivo }:
//   intencion ∈ 'confirmar' | 'negar' | 'no_entendido'
//   frase: la expresión que disparó la decisión (o el texto normalizado)
//   motivo (solo si no_entendido): 'pregunta' | 'duda' | 'conflicto' | 'sin_coincidencia' | 'vacio'
//
// Criterio de seguridad: ante la duda NO se confirma. Registrar como tomada
// una toma que no se hizo es peor que volver a preguntar (el cuidador y los
// reportes confían en ese dato).
// Regla 7.1: las preguntas (dosis, efectos) no se responden; se derivan al médico.

export const INTENCIONES = { CONFIRMAR: 'confirmar', NEGAR: 'negar', NO_ENTENDIDO: 'no_entendido' };

// Muletillas que no aportan significado
const MULETILLAS = /\b(eh+|em+|mm+|hm+|ah+|este|che|bueno|mira|o sea|viste|digamos|nada mas)\b/g;

export function normalizar(texto) {
  return String(texto ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // sin tildes
    .replace(/[¿?¡!.,;:"'()]/g, ' ')
    .replace(MULETILLAS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Preguntas: no se responden (regla 7.1)
const PREGUNTA = /^(cuanto|cuanta|cuantas|cuantos|cuando|como|que|por que|porque|para que|puedo|debo|tengo que|hay que|me hace|hace mal|es malo|es bueno|sirve|con que)\b/;

// Dudas: no alcanzan para confirmar ni para negar
const DUDA = /\b(creo|capaz|puede ser|tal vez|quizas|no se|no me acuerdo|no recuerdo|no estoy seguro|no estoy segura|me parece)\b/;

// Negaciones fuertes: niegan el verbo "tomar" (prioridad sobre "tome")
const NEGACION_FUERTE = /\b(todavia no|aun no|ya no)?\s*no\s+(me\s+)?(la|lo|las|los)?\s*(tome|tomo|tomamos|he tomado)\b|\bme (la |lo )?olvide\b|\bme olvide de tomar(la|lo)?\b|\bni la tome\b/;

// Incluye el futuro ('ahora la tomo', 'la voy a tomar'): todavía no la tomó
const NEGACIONES = /\b(no|todavia no|aun no|despues|mas tarde|luego|en un rato|ahora no|nunca|todavia nada|ahora la tomo|ahora lo tomo|ya la tomo|ya lo tomo|la voy a tomar|lo voy a tomar|voy a tomarla|voy a tomarlo)\b/;

const CONFIRMACIONES = /\b(si|tome|ya la tome|la tome|lo tome|ya lo tome|me la tome|me lo tome|tome la pastilla|tome el remedio|tome la medicacion|ya me la tome|listo|ya esta|hecho|tomada|tomado|claro|obvio|por supuesto|afirmativo|correcto|exacto)\b|^ya$|^ya si$/;

function interpretarUno(texto) {
  const original = String(texto ?? '');
  const t = normalizar(original);
  if (!t) return { intencion: INTENCIONES.NO_ENTENDIDO, frase: '', motivo: 'vacio' };

  if (/[¿?]/.test(original) || PREGUNTA.test(t)) {
    return { intencion: INTENCIONES.NO_ENTENDIDO, frase: t, motivo: 'pregunta' };
  }
  // 'no me olvidé' contiene 'me olvidé' pero dice lo contrario: ambiguo
  if (/\bno me (la |lo )?olvide\b/.test(t)) return { intencion: INTENCIONES.NO_ENTENDIDO, frase: t, motivo: 'duda' };
  const duda = t.match(DUDA);
  if (duda) return { intencion: INTENCIONES.NO_ENTENDIDO, frase: duda[0], motivo: 'duda' };

  // "no la tomé": se descarta ese tramo y se mira si queda una confirmación aparte
  const fuerte = t.match(NEGACION_FUERTE);
  if (fuerte) {
    const resto = t.replace(fuerte[0], ' ');
    if (CONFIRMACIONES.test(resto) && !/^\s*(no\s*)*$/.test(resto)) {
      return { intencion: INTENCIONES.NO_ENTENDIDO, frase: t, motivo: 'conflicto' };
    }
    return { intencion: INTENCIONES.NEGAR, frase: fuerte[0].trim() };
  }

  const neg = t.match(NEGACIONES);
  const conf = t.match(CONFIRMACIONES);
  if (neg && conf) return { intencion: INTENCIONES.NO_ENTENDIDO, frase: t, motivo: 'conflicto' };
  if (neg) return { intencion: INTENCIONES.NEGAR, frase: neg[0] };
  if (conf) return { intencion: INTENCIONES.CONFIRMAR, frase: conf[0] };
  return { intencion: INTENCIONES.NO_ENTENDIDO, frase: t, motivo: 'sin_coincidencia' };
}

// El reconocedor puede devolver varias alternativas (de más a menos probable).
// Se acepta una intención solo si las alternativas que se entienden coinciden;
// si se contradicen (una "sí", otra "no"), no se adivina.
export function interpretarRespuesta(alternativas) {
  const lista = (Array.isArray(alternativas) ? alternativas : [alternativas]).filter((a) => a != null);
  if (!lista.length) return { intencion: INTENCIONES.NO_ENTENDIDO, frase: '', motivo: 'vacio' };

  const resultados = lista.map(interpretarUno);
  // Una pregunta en la alternativa principal se trata como pregunta
  if (resultados[0].motivo === 'pregunta') return resultados[0];

  const entendidas = resultados.filter((r) => r.intencion !== INTENCIONES.NO_ENTENDIDO);
  if (!entendidas.length) return resultados[0];
  const intenciones = new Set(entendidas.map((r) => r.intencion));
  if (intenciones.size > 1) return { intencion: INTENCIONES.NO_ENTENDIDO, frase: normalizar(lista[0]), motivo: 'conflicto' };
  return entendidas[0];
}
