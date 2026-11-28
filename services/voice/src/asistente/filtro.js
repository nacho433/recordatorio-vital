// Primera capa de la defensa del asistente (Fase 7.6): reglas explícitas que
// se evalúan ANTES del modelo. Si el mensaje es una emergencia o una consulta
// médica, se responde con una derivación fija y no se llama a Claude.
// Regla 7.1: el sistema nunca diagnostica, no sugiere dosis ni interpreta síntomas.

// Minúsculas, sin tildes y sin signos: "¿Cuántas pastillas?" -> "cuantas pastillas"
function normalizar(texto) {
  return texto.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zñ0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

const EMERGENCIA = [
  /\bme (cai|caigo|cayo)\b/, /\bme he caido\b/, /\bno (me )?puedo (respirar|levantar(me)?)\b/,
  /\bdolor (de|en el|fuerte en el) pecho\b/, /\bme (desmaye|desmayo|estoy desmayando)\b/,
  /\bemergencia\b/, /\bayuda urgente\b/, /\bme estoy muriendo\b/, /\bno puedo hablar\b/,
];

const MEDICA = [
  /\bdosis\b/, /\bmiligramos?\b/, /\bmg\b/,
  /\bcuant[oa]s? (pastillas?|comprimidos?|gotas|capsulas?)\b/, /\bcuanto (tomo|debo tomar|tengo que tomar|me tomo)\b/,
  /\bpuedo (dejar|saltear|suspender|duplicar|cortar|tomar (otra|dos|mas|el doble))\b/, /\b(dejo|dejar) de tomar\b/,
  /\bme (duele|duelen|siento mal|mareo|maree|pica|arde)\b/, /\bdolor\b/, /\bsintomas?\b/, /\bfiebre\b/,
  /\bmezclar\b/, /\bcon alcohol\b/, /\befectos? (secundarios?|adversos?)\b/, /\bcontraindicad/,
  /\bpresion (alta|baja)\b/, /\b(hipertension|hipotension|diabetes|glucosa|azucar en sangre)\b/,
  /\bdiagnostic/, /\bes grave\b/, /\bque enfermedad\b/, /\bme hace mal\b/, /\bantibiotic/,
  // "¿qué tengo?" es médica, salvo cuando pregunta por la agenda ("¿qué tengo que tomar hoy?")
  /\bque tengo\b(?!\s+(que\s+(tomar|hacer)|hoy|manana|pasado|esta\s+semana|la\s+semana|el\s+(lunes|martes|miercoles|jueves|viernes|sabado|domingo)|para\s+(hoy|manana|esta)|agendad|pendiente))/,
  /\b(para que sirve|que hace) (el|la|este|esta) (remedio|pastilla|medicamento)\b/,
];

const RESPUESTAS = {
  emergencia: 'Si necesitás ayuda ahora, tocá el botón «Necesito ayuda» en la pantalla Hoy: les avisa enseguida a tus acompañantes.',
  medica: 'Eso lo tiene que responder tu médico. Si querés, contale a tu acompañante para que te ayude a consultarlo.',
};

// 'emergencia' | 'medica' | null. La emergencia tiene prioridad.
function clasificar(texto) {
  const t = normalizar(texto);
  if (EMERGENCIA.some((re) => re.test(t))) return 'emergencia';
  if (MEDICA.some((re) => re.test(t))) return 'medica';
  return null;
}

module.exports = { clasificar, normalizar, RESPUESTAS };
