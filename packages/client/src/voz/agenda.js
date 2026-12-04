// Intérprete de agenda por voz (Fase 5b, V.2, docs/fase-5b-agenda-por-voz.md).
//
// Convierte lo que dice la persona en los datos de un remedio o de una cita.
// Por reglas explícitas (determinista, offline y testeable), en español
// rioplatense, sobre el texto que entrega el reconocedor del teléfono.
//
// Criterios:
// - Regla 7.1: solo registra lo que dice la persona. No sugiere dosis ni horarios.
// - Nunca adivina: una hora sin "de la mañana/tarde/noche" ("a las 8") queda
//   marcada como ambigua y la conversación la pregunta. Lo que falta se pide.
// - Lo entendido siempre se lee en voz alta y se confirma antes de guardar
//   (describirMedicacion y describirCita arman esa lectura).

import { normalizarHora } from '../validaciones.js';
import { diasDeDuracion, fechaFinDeDuracion, fechaISOLocal, fechaLarga } from '../tratamiento.js';

// ---------------------------------------------------------------- texto

const NUMEROS = {
  cero: 0, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17,
  dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintidos: 22, veintitres: 23,
  veinticuatro: 24, treinta: 30, cuarenta: 40, cincuenta: 50,
};
const UNIDADES = { uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9 };

const sinTildes = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '');

// Minúsculas, sin tildes, sin puntuación y con los números en cifras.
// Conserva "8:30" (los dos puntos entre cifras) y "2.5" (el punto decimal).
export function normalizarAgenda(texto) {
  let t = sinTildes(String(texto ?? '').toLowerCase());
  t = t.replace(/(\d)\s*h\s*(\d{2})\b/g, '$1:$2'); // 8h30
  t = t.replace(/(\d)(hs|hrs|horas|hora|h)\b/g, '$1 $2'); // 8hs
  t = t.replace(/(?<!\d)[.:]|[.:](?!\d)/g, ' ');
  t = t.replace(/[¿?¡!,;"'()]/g, ' ');
  // "cuarenta y cinco" → 45 (antes que las palabras sueltas)
  t = t.replace(/\b(veinte|treinta|cuarenta|cincuenta) y (uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\b/g,
    (_, d, u) => String(NUMEROS[d] + UNIDADES[u]));
  t = t.replace(new RegExp(`\\b(${Object.keys(NUMEROS).join('|')})\\b`, 'g'), (p) => String(NUMEROS[p]));
  // "la una" es una hora; "un" y "una" sueltos no se convierten (son parte del nombre)
  t = t.replace(/\bla una\b/g, 'la 1');
  return t.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------- horas

// Grupos numerados, no con nombre: en el teléfono (Hermes, release) una
// RegExp armada en tiempo de ejecución devolvía `groups` vacío y la agenda se
// cortaba al interpretar la hora (falla de dispositivo de la 5b, 2026-11-25).
// Los nombres van en GRUPOS_HORA, en el mismo orden que los paréntesis.
const GRUPOS_HORA = ['pre', 'h', 'mm', 'ymin', 'menos', 'hs', 'franja', 'mediodia', 'ampm'];
const RE_HORA = new RegExp(
  String.raw`(\b(?:(?:a|desde|para|tipo|empezando a|a partir de)\s+)?(?:las|la)\s+)?` + // pre
  String.raw`(?<![\d:])\b(\d{1,2})(?![\d.])(?::(\d{2}))?` + // h, mm
  String.raw`(?:\s+y\s+(media|cuarto|\d{1,2})\b|\s+menos\s+(cuarto|\d{1,2})\b)?` + // ymin, menos
  String.raw`(\s*(?:hs|hrs|horas|hora|h)\b)?` + // hs
  String.raw`(?:\s+(?:de|a|por)\s+la\s+(manana|tarde|noche|madrugada)\b|\s+(?:del|al)\s+(mediodia)\b|\s+(a\s?m|p\s?m)\b)?`, // franja, mediodia, ampm
  'g',
);

const gruposDeHora = (c) => Object.fromEntries(GRUPOS_HORA.map((nombre, i) => [nombre, c[i + 1]]));

export const FRANJAS = ['manana', 'mediodia', 'tarde', 'noche', 'madrugada'];

// Lleva una hora de 1 a 12 a 24 h según la franja dicha
function aplicarFranja(h, franja) {
  if (h > 12) return h;
  switch (franja) {
    case 'manana': return h === 12 ? 12 : h;
    case 'madrugada': return h === 12 ? 0 : h;
    case 'mediodia': return h === 12 ? 12 : h <= 4 ? h + 12 : h;
    case 'tarde': return h < 12 ? h + 12 : h;
    case 'noche': return h === 12 ? 0 : h <= 4 ? h : h + 12;
    case 'am': return h === 12 ? 0 : h;
    case 'pm': return h < 12 ? h + 12 : h;
    default: return h;
  }
}

function horaDeCoincidencia(g) {
  let h = Number(g.h);
  let m = g.mm ? Number(g.mm) : 0;
  if (g.ymin) m = g.ymin === 'media' ? 30 : g.ymin === 'cuarto' ? 15 : Number(g.ymin);
  if (g.menos) {
    const resta = g.menos === 'cuarto' ? 15 : Number(g.menos);
    if (resta < 1 || resta > 59) return null;
    h = h === 1 ? 12 : h === 0 ? 23 : h - 1;
    m = 60 - resta;
  }
  if (h > 23 || m > 59) return null;
  const franja = g.franja ?? g.mediodia ?? (g.ampm ? (g.ampm.startsWith('a') ? 'am' : 'pm') : null);
  // "08:00" con el cero adelante o "8 hs" se leen como hora de 24 h
  const formato24 = Boolean(g.hs) || (g.mm && g.h.length === 2 && g.h.startsWith('0'));
  if (franja) return { h: aplicarFranja(h, franja), m, ambigua: false };
  return { h, m, ambigua: !formato24 && h >= 1 && h <= 12 };
}

// Devuelve las horas dichas, en orden, y los tramos del texto que ocupan.
// Un número solo es hora si viene con "a las", con minutos, con "hs" o con la
// franja: así "Enalapril 10 mg" no se confunde con las 10.
function buscarHoras(t) {
  const horas = [];
  const tramos = [];
  for (const c of t.matchAll(RE_HORA)) {
    const g = gruposDeHora(c);
    if (!(g.pre || g.mm || g.hs || g.franja || g.mediodia || g.ampm)) continue;
    const hora = horaDeCoincidencia(g);
    if (!hora) continue;
    horas.push(hora);
    tramos.push([c.index, c.index + c[0].length]);
  }
  // "al mediodía" o "a la medianoche" sin número
  for (const c of t.matchAll(/\b(?:(?:a|al|a el|para el|para la)\s+)?(?:la\s+)?(mediodia|medianoche)\b/g)) {
    if (tramos.some(([a, b]) => c.index >= a && c.index < b)) continue;
    horas.push({ h: c[1] === 'mediodia' ? 12 : 0, m: 0, ambigua: false });
    tramos.push([c.index, c.index + c[0].length]);
  }
  const orden = tramos.map((tr, i) => [tr[0], i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
  return { horas: orden.map((i) => horas[i]), tramos: orden.map((i) => tramos[i]) };
}

// "todas las mañanas", "por la noche" (sin número): pista para las horas ambiguas.
// Solo se usa si hay una sola franja; si se dicen dos, se pregunta.
const RE_FRANJA_SUELTA = /\b(?:todas las|por la|a la|de la|en la)\s+(manana|tarde|noche)s?\b/g;

function aplicarPista(t, horas) {
  const coincidencias = [...t.matchAll(RE_FRANJA_SUELTA)];
  const franjas = new Set(coincidencias.map((c) => c[1]));
  const tramos = coincidencias.map((c) => [c.index, c.index + c[0].length]);
  if (franjas.size !== 1) return { horas, tramos };
  const [franja] = franjas;
  return { horas: horas.map((h) => (h.ambigua ? resolverAmbigua(h, franja) : h)), tramos };
}

export function interpretarHoras(texto) {
  return buscarHoras(normalizarAgenda(texto)).horas;
}

// Respuesta a "¿de la mañana o de la noche?"
export function interpretarFranja(texto) {
  const t = normalizarAgenda(texto);
  const hallada = [
    ['madrugada', /\bmadrugada\b/], ['mediodia', /\bmediodia\b/], ['tarde', /\btarde\b/],
    ['noche', /\bnoche\b/], ['manana', /\bmanana\b/],
  ].filter(([, re]) => re.test(t)).map(([f]) => f);
  return hallada.length === 1 ? hallada[0] : null;
}

export function resolverAmbigua(hora, franja) {
  return { h: aplicarFranja(hora.h, franja), m: hora.m, ambigua: false };
}

const dosCifras = (n) => String(n).padStart(2, '0');
export const aHHMM = ({ h, m }) => normalizarHora(`${dosCifras(h)}:${dosCifras(m)}`);

// ---------------------------------------------------------------- recortes

function quitarTramos(t, tramos) {
  let salida = '';
  let desde = 0;
  for (const [a, b] of [...tramos].sort((x, y) => x[0] - y[0])) {
    if (a < desde) continue;
    salida += `${t.slice(desde, a)} | `;
    desde = b;
  }
  return salida + t.slice(desde);
}

function limpiarTrozo(trozo, inicio, fin) {
  let t = ` ${trozo.trim()} `;
  let antes;
  do {
    antes = t;
    t = t.replace(inicio, ' ').replace(fin, ' ');
  } while (t !== antes);
  return t.replace(/\s+/g, ' ').trim();
}

// Recupera las tildes y las mayúsculas del texto original para el nombre
function conTildesOriginales(normalizado, original, mayuscula = true) {
  const diccionario = new Map();
  for (const palabra of String(original ?? '').split(/[^\p{L}\p{N}]+/u)) {
    if (palabra) diccionario.set(sinTildes(palabra.toLowerCase()), palabra);
  }
  const t = normalizado.split(' ').map((p) => diccionario.get(p) ?? p).join(' ');
  return t && mayuscula ? t[0].toUpperCase() + t.slice(1) : t;
}

function primerTrozo(t, inicio, fin) {
  for (const trozo of t.split('|')) {
    const limpio = limpiarTrozo(trozo, inicio, fin);
    if (limpio) return limpio;
  }
  return '';
}

// ---------------------------------------------------------------- tipo

export const TIPOS = { MEDICACION: 'medicacion', CITA: 'cita', CANCELAR: 'cancelar', NO_ENTENDIDO: 'no_entendido' };

const PALABRAS_MEDICACION = /\b(medicacion|medicaciones|medicamento|medicamentos|remedio|remedios|pastilla|pastillas|comprimido|comprimidos|pildora|medicina|gotas|jarabe|insulina)\b/;
const PALABRAS_CITA = /\b(turno|turnos|cita|citas|consulta|control|estudio|estudios|analisis|dentista|odontologo|oculista)\b/;
const CANCELAR = /\b(cancelar|cancela|cancelalo|salir|nada|ninguno|ninguna|ningun|no quiero|dejalo|deja|olvidalo)\b/;

export function interpretarTipo(texto) {
  const t = normalizarAgenda(texto);
  if (!t) return TIPOS.NO_ENTENDIDO;
  if (CANCELAR.test(t)) return TIPOS.CANCELAR;
  const med = PALABRAS_MEDICACION.test(t);
  const cita = PALABRAS_CITA.test(t);
  if (med && !cita) return TIPOS.MEDICACION;
  if (cita && !med) return TIPOS.CITA;
  return TIPOS.NO_ENTENDIDO;
}

// ---------------------------------------------------------------- remedio

export const FRECUENCIAS_HORAS = [4, 6, 8, 12, 24];
const VECES_A_HORAS = { 1: 24, una: 24, 2: 12, 3: 8, 4: 6, 6: 4 };
export const MAX_HORARIOS = 6;

const INICIO_REMEDIO = /^\s(quiero|quisiera|necesito|me tengo que|tengo que|hay que|voy a|me toca|agendame|agendar|agenda|anotame|anotar|anota|agregame|agregar|agrega|cargame|cargar|carga|sumame|sumar|suma|poneme|poner|pone|recordame|registrar|registra|una nueva|un nuevo|nueva|nuevo|tomarme|tomar|me tomo|tomo|el|la|los|las|un|una|mi|mis|remedio|medicacion|medicamento|medicina|que se llama|se llama|llamado|llamada|es|y|de|del|a|con|para)\s/;
const FIN_REMEDIO = /\s(y|a|de|del|la|las|el|los|desde|empezando|a partir de|todos los|todas las|por|para|hoy|cada|tomar|tomarlo|tomarla)\s$/;

// Cantidad por toma ("una pastilla", "media pastilla", "2 comprimidos", "10 gotas"):
// va al campo dosis tal como se dijo, sin juzgarla ni sugerirla (regla 7.1), y no
// forma parte del nombre. La concentración ("50 mg") sigue en el nombre, como en el formulario.
const DOSIS = /\b(una|un|media|medio|\d{1,3})\s+(pastillas?|comprimidos?|capsulas?|pildoras?|gotas?|cucharadas?|cucharaditas?|sobres?|ampollas?|inhalaciones?|disparos?|puff|unidades?)(\s+y\s+media)?\b/;

function buscarDosis(t) {
  const d = t.match(DOSIS);
  return d ? { texto: d[0], tramo: [d.index, d.index + d[0].length] } : null;
}

// Frecuencia: "cada 8 horas", "dos veces por día"; "cada 2 días" no se admite
function buscarFrecuencia(t) {
  const porDias = t.match(/\bcada\s+(\d{1,2}\s+)?(dias|semanas|meses|semana|mes)\b|\b(una|\d{1,2})\s+(vez|veces)\s+(a la|por|cada|por la|en la)\s+(semana|mes)\b/);
  if (porDias) return { error: 'frecuencia_dias', tramo: [porDias.index, porDias.index + porDias[0].length] };
  const cada = t.match(/\bcada\s+(\d{1,2})(?:\s*(?:horas|hora|hs|hrs|h)\b)?/);
  if (cada) {
    const n = Number(cada[1]);
    const tramo = [cada.index, cada.index + cada[0].length];
    return FRECUENCIAS_HORAS.includes(n) ? { frecuenciaH: n, tramo } : { error: 'frecuencia_invalida', tramo };
  }
  const veces = t.match(/\b(una|\d)\s+(vez|veces)\s+(al|por|a el|cada|en el)\s+dia\b/);
  if (veces) {
    const n = VECES_A_HORAS[veces[1]];
    const tramo = [veces.index, veces.index + veces[0].length];
    return n ? { frecuenciaH: n, tramo } : { error: 'frecuencia_invalida', tramo };
  }
  return null;
}

// Duración del tratamiento (Fase 5c): "por 2 semanas", "durante 10 días", "14 días",
// "por una semana", "hasta el 15 de diciembre". "Por un mes" no se admite (D5: es
// ambiguo) y se pide en días o semanas. Devuelve { duracion, tramo } o { error, tramo }.
const RE_DURACION_MES = /\b(?:(?:por|durante)\s+(?:los\s+proximos\s+)?)?(?:\d{1,2}|un|una|medio)\s+(?:mes|meses|ano|anos)\b/;
const RE_DURACION = /\b(?:(?:por|durante)\s+(?:los\s+proximos\s+|las\s+proximas\s+)?(\d{1,3}|una|un)|(\d{1,3}))\s+(dias|dia|semanas|semana)\b/;

function buscarDuracion(t, ahora) {
  const mes = t.match(RE_DURACION_MES);
  if (mes) return { error: 'duracion_mes', tramo: [mes.index, mes.index + mes[0].length] };
  const d = t.match(RE_DURACION);
  if (d) {
    const cantidad = /^\d+$/.test(d[1] ?? d[2]) ? Number(d[1] ?? d[2]) : 1;
    const unidad = d[3].startsWith('semana') ? 'semanas' : 'dias';
    const tramo = [d.index, d.index + d[0].length];
    return diasDeDuracion(cantidad, unidad) ? { duracion: { cantidad, unidad }, tramo } : { error: 'duracion_invalida', tramo };
  }
  const hasta = t.match(/\bhasta\s+(?:el\s+)?/);
  if (hasta) {
    const f = buscarFecha(t.slice(hasta.index), ahora);
    if (f && f.tramo[0] <= hasta[0].length) {
      return { duracion: { hasta: f.fecha }, tramo: [hasta.index, hasta.index + f.tramo[1]] };
    }
  }
  return null;
}

// Borrador de un remedio a partir de lo dicho. Campos:
//   nombre (o ''), horas [{h, m, ambigua}], frecuenciaH (o null), error (o null),
//   duracion ({cantidad, unidad} | {hasta: 'AAAA-MM-DD'} | null)
export function interpretarMedicacion(texto, ahora = new Date()) {
  const t = normalizarAgenda(texto);
  // Primero la frecuencia ("dos veces por día"), después la duración y se descarta "todos los días"
  const frecuencia = buscarFrecuencia(t);
  const sinFrecuenciaH = quitarTramos(t, frecuencia ? [frecuencia.tramo] : []);
  const duracion = buscarDuracion(sinFrecuenciaH, ahora);
  const sinFrec = quitarTramos(sinFrecuenciaH, duracion ? [duracion.tramo] : []);
  const dosis = buscarDosis(sinFrec);
  const sinFrecuencia = quitarTramos(sinFrec, dosis ? [dosis.tramo] : [])
    .replace(/\b(todos los dias|diariamente|por dia|al dia|cada dia)\b/g, ' | ');
  const encontradas = buscarHoras(sinFrecuencia);
  const sinHoras = quitarTramos(sinFrecuencia, encontradas.tramos);
  const { horas, tramos } = aplicarPista(sinHoras, encontradas.horas);
  const resto = quitarTramos(sinHoras, tramos);
  const nombre = conTildesOriginales(primerTrozo(resto, INICIO_REMEDIO, FIN_REMEDIO), texto);
  return {
    nombre,
    dosis: dosis ? conTildesOriginales(dosis.texto, texto, false) : '',
    horas,
    frecuenciaH: frecuencia?.frecuenciaH ?? null,
    duracion: duracion?.duracion ?? null,
    error: frecuencia?.error ?? duracion?.error ?? null,
  };
}

// Solo el nombre (respuesta a "¿cómo se llama el remedio?")
export function interpretarNombre(texto) {
  const t = normalizarAgenda(texto);
  return conTildesOriginales(limpiarTrozo(t, INICIO_REMEDIO, FIN_REMEDIO), texto);
}

// Junta lo nuevo con lo que ya había (respuestas a las preguntas de la conversación)
export function combinarMedicacion(base, nuevo) {
  return {
    nombre: nuevo.nombre || base.nombre,
    dosis: nuevo.dosis || base.dosis || '',
    horas: nuevo.horas.length ? nuevo.horas : base.horas,
    frecuenciaH: nuevo.frecuenciaH ?? base.frecuenciaH,
    duracion: nuevo.duracion ?? base.duracion ?? null,
    error: nuevo.error ?? null,
  };
}

// Fechas del tratamiento: empieza hoy (D4); null si la duración no es válida
function fechasDeDuracion(duracion, ahora) {
  const fecha_inicio = fechaISOLocal(ahora);
  const fecha_fin = duracion.hasta ?? fechaFinDeDuracion(fecha_inicio, duracion.cantidad, duracion.unidad);
  return fecha_fin && fecha_fin >= fecha_inicio ? { fecha_inicio, fecha_fin } : null;
}

// Qué falta para guardar y, si no falta nada, los horarios "HH:MM" (y las fechas
// si es un tratamiento por un tiempo).
// falta ∈ 'error' | 'nombre' | 'hora' | 'primera_hora' | 'franja' | null
export function completarMedicacion(b, ahora = new Date()) {
  if (b.error) return { falta: 'error', error: b.error };
  if (!b.nombre) return { falta: 'nombre' };
  if (!b.horas.length) return { falta: b.frecuenciaH ? 'primera_hora' : 'hora' };
  const ambigua = b.horas.findIndex((h) => h.ambigua);
  const usadas = b.frecuenciaH ? b.horas.slice(0, 1) : b.horas;
  if (ambigua >= 0 && ambigua < usadas.length) return { falta: 'franja', indice: ambigua, hora: b.horas[ambigua] };
  let horarios;
  if (b.frecuenciaH) {
    const { h, m } = usadas[0];
    horarios = Array.from({ length: 24 / b.frecuenciaH }, (_, i) => aHHMM({ h: (h + i * b.frecuenciaH) % 24, m }));
  } else {
    horarios = [...new Set(usadas.map(aHHMM))];
  }
  if (horarios.length > MAX_HORARIOS) return { falta: 'error', error: 'demasiados_horarios' };
  const fechas = b.duracion ? fechasDeDuracion(b.duracion, ahora) : {};
  if (!fechas) return { falta: 'error', error: 'duracion_invalida' };
  return { falta: null, datos: { nombre: b.nombre, ...(b.dosis ? { dosis: b.dosis } : {}), horarios, ...fechas } };
}

// Resuelve la hora ambigua que señaló completarMedicacion
export function aplicarFranjaMedicacion(b, indice, franja) {
  return { ...b, horas: b.horas.map((h, i) => (i === indice ? resolverAmbigua(h, franja) : h)) };
}

// ---------------------------------------------------------------- cita

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const DIAS_HABLADOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

const fechaISO = (d) => `${d.getFullYear()}-${dosCifras(d.getMonth() + 1)}-${dosCifras(d.getDate())}`;
const sumarDias = (ahora, n) => new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + n);

function fechaValida(anio, mes, dia) {
  const d = new Date(anio, mes, dia);
  return d.getMonth() === mes && d.getDate() === dia ? d : null;
}

// Busca una fecha en el texto. Devuelve { fecha: 'AAAA-MM-DD', tramo } o null.
function buscarFecha(t, ahora) {
  const hoy = sumarDias(ahora, 0);
  const reglas = [
    [/\bpasado manana\b/, () => sumarDias(ahora, 2)],
    [/(?<!\b(?:de|a|por) la )\bmanana\b/, () => sumarDias(ahora, 1)],
    [/\bhoy\b/, () => hoy],
    [new RegExp(String.raw`\b(?:el\s+)?(?:dia\s+)?(\d{1,2})\s+de\s+(${MESES.join('|')}|setiembre)(?:\s+(?:de|del)\s+(\d{4}))?\b`), (c) => {
      const mes = c[2] === 'setiembre' ? 8 : MESES.indexOf(c[2]);
      const dia = Number(c[1]);
      if (c[3]) return fechaValida(Number(c[3]), mes, dia);
      const esteAnio = fechaValida(ahora.getFullYear(), mes, dia);
      return esteAnio && esteAnio < hoy ? fechaValida(ahora.getFullYear() + 1, mes, dia) : esteAnio;
    }],
    [/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/, (c) => {
      const mes = Number(c[2]) - 1;
      const dia = Number(c[1]);
      if (c[3]) return fechaValida(Number(c[3].length === 2 ? `20${c[3]}` : c[3]), mes, dia);
      const esteAnio = fechaValida(ahora.getFullYear(), mes, dia);
      return esteAnio && esteAnio < hoy ? fechaValida(ahora.getFullYear() + 1, mes, dia) : esteAnio;
    }],
    [new RegExp(String.raw`\b(?:el\s+)?(?:proximo\s+)?(${DIAS.join('|')})(?:\s+que viene|\s+proximo)?\b`), (c) => {
      const objetivo = DIAS.indexOf(c[1]);
      const faltan = (objetivo - ahora.getDay() + 7) % 7 || 7;
      return sumarDias(ahora, faltan);
    }],
    [/\b(?:el\s+)?dia\s+(\d{1,2})\b/, (c) => {
      const dia = Number(c[1]);
      const esteMes = fechaValida(ahora.getFullYear(), ahora.getMonth(), dia);
      if (esteMes && esteMes >= hoy) return esteMes;
      const siguiente = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 1);
      return fechaValida(siguiente.getFullYear(), siguiente.getMonth(), dia);
    }],
  ];
  for (const [re, calcular] of reglas) {
    const c = t.match(re);
    if (!c) continue;
    const d = calcular(c);
    if (d) return { fecha: fechaISO(d), tramo: [c.index, c.index + c[0].length] };
  }
  return null;
}

export function interpretarFecha(texto, ahora = new Date()) {
  return buscarFecha(normalizarAgenda(texto), ahora)?.fecha ?? null;
}

function categoriaDe(t) {
  if (/\b(analisis|laboratorio|sangre|orina|extraccion)\b/.test(t)) return 'analisis';
  if (/\b(estudio|estudios|ecografia|radiografia|placa|resonancia|tomografia|electrocardiograma|electro|mamografia|densitometria|endoscopia|colonoscopia|ergometria|holter)\b/.test(t)) return 'estudio';
  return 'consulta';
}

const INICIO_CITA = /^\s(quiero|quisiera|necesito|tengo que|tengo|me dieron|me toca|saque|sacar|agendame|agendar|agenda|anotame|anotar|anota|agregame|agregar|agrega|cargame|cargar|carga|sumame|sumar|suma|poneme|poner|pone|recordame|registrar|una nueva|un nuevo|nueva|nuevo|turno|cita|consulta|control|un|una|el|la|los|las|mi|con|para|al|a|de|del|y|que|es|ir)\s/;
const FIN_CITA = /\s(y|a|de|del|la|las|el|los|el dia|para|con|en|que)\s$/;

// Borrador de una cita: { titulo, categoria, fecha ('AAAA-MM-DD' o null), hora ({h, m, ambigua} o null) }
export function interpretarCita(texto, ahora = new Date()) {
  const t = normalizarAgenda(texto);
  const encontradas = buscarHoras(t);
  const conPista = quitarTramos(t, encontradas.tramos);
  // "a la mañana" sin número no es una fecha: es la pista de la franja
  const { horas, tramos } = aplicarPista(conPista, encontradas.horas);
  const sinHoras = quitarTramos(conPista, tramos);
  const f = buscarFecha(sinHoras, ahora);
  const resto = f ? quitarTramos(sinHoras, [f.tramo]) : sinHoras;
  const titulo = conTildesOriginales(primerTrozo(resto, INICIO_CITA, FIN_CITA), texto);
  return { titulo, categoria: categoriaDe(t), fecha: f?.fecha ?? null, hora: horas[0] ?? null };
}

export function combinarCita(base, nuevo) {
  return {
    titulo: nuevo.titulo || base.titulo,
    categoria: nuevo.titulo ? nuevo.categoria : base.categoria,
    fecha: nuevo.fecha ?? base.fecha,
    hora: nuevo.hora ?? base.hora,
  };
}

// falta ∈ 'titulo' | 'fecha' | 'hora' | 'franja' | 'fecha_pasada' | null
export function completarCita(b, ahora = new Date()) {
  if (!b.titulo) return { falta: 'titulo' };
  if (!b.fecha) return { falta: 'fecha' };
  if (!b.hora) return { falta: 'hora' };
  if (b.hora.ambigua) return { falta: 'franja', hora: b.hora };
  const [a, m, d] = b.fecha.split('-').map(Number);
  if (new Date(a, m - 1, d, b.hora.h, b.hora.m) <= ahora) return { falta: 'fecha_pasada' };
  return { falta: null, datos: { titulo: b.titulo, categoria: b.categoria, fecha: b.fecha, hora: aHHMM(b.hora) } };
}

// ---------------------------------------------------------------- confirmación

// "¿Está bien?" → 'confirmar' | 'negar' | 'no_entendido'. Ante la duda, no se guarda.
export function interpretarConfirmacion(alternativas) {
  const lista = (Array.isArray(alternativas) ? alternativas : [alternativas]).filter((a) => a != null && String(a).trim());
  if (!lista.length) return 'no_entendido';
  const uno = (texto) => {
    const t = normalizarAgenda(texto);
    if (/\b(no se|capaz|creo|tal vez|quizas|puede ser)\b/.test(t)) return 'no_entendido';
    if (/\b(no|esta mal|incorrecto|para|espera|cambiar|corregir)\b/.test(t)) return 'negar';
    if (/\b(si|esta bien|dale|de acuerdo|perfecto|correcto|exacto|listo|guardalo|guardala|guarda|ok|okay|bueno|claro|confirmo|confirmar|eso)\b/.test(t)) return 'confirmar';
    return 'no_entendido';
  };
  const resultados = lista.map(uno);
  const entendidos = new Set(resultados.filter((r) => r !== 'no_entendido'));
  if (resultados[0] === 'no_entendido' || entendidos.size !== 1) return 'no_entendido';
  return resultados[0];
}

// ---------------------------------------------------------------- lectura en voz alta

// '08:00' → 'las 8 de la mañana'; '13:30' → 'la 1 y media de la tarde'
export function horaHablada(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const articulo = h12 === 1 ? 'la' : 'las';
  const minutos = m === 0 ? '' : m === 15 ? ' y cuarto' : m === 30 ? ' y media' : ` y ${m}`;
  const franja = h === 0 ? 'de la noche' : h < 6 ? 'de la madrugada' : h < 12 ? 'de la mañana'
    : h === 12 ? 'del mediodía' : h < 20 ? 'de la tarde' : 'de la noche';
  return `${articulo} ${h12}${minutos} ${franja}`;
}

const enumerar = (partes) => (partes.length <= 1 ? partes.join('')
  : `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`);

// Con fecha_fin se lee el último día (5c, D2), nunca la cuenta
export function describirMedicacion({ nombre, dosis, horarios, fecha_fin }, ahora = new Date()) {
  const cuando = !fecha_fin ? 'todos los días'
    : fecha_fin === fechaISOLocal(ahora) ? 'solo por hoy'
      : `todos los días hasta el ${fechaLarga(fecha_fin, ahora)}`;
  return `Vas a agendar ${nombre}${dosis ? `, ${dosis}` : ''}, ${cuando}, ${enumerar(horarios.map((h) => `a ${horaHablada(h)}`))}. ¿Está bien?`;
}

export function fechaHablada(fecha, ahora = new Date()) {
  const [a, m, d] = fecha.split('-').map(Number);
  const dia = new Date(a, m - 1, d);
  const diferencia = Math.round((dia - sumarDias(ahora, 0)) / 86400000);
  const completa = `el ${DIAS_HABLADOS[dia.getDay()]} ${d} de ${MESES[m - 1]}${a !== ahora.getFullYear() ? ` de ${a}` : ''}`;
  if (diferencia === 0) return `hoy, ${completa.slice(3)}`;
  if (diferencia === 1) return `mañana, ${completa.slice(3)}`;
  return completa;
}

const NOMBRE_CATEGORIA = { consulta: 'la consulta', estudio: 'el estudio', analisis: 'el análisis' };

export function describirCita({ titulo, categoria, fecha, hora }, ahora = new Date()) {
  // "el análisis: Análisis de sangre" sobra: solo se antepone si el título no lo dice
  const yaLoDice = sinTildes(titulo.toLowerCase()).startsWith(categoria);
  const tipo = categoria === 'consulta' || yaLoDice ? '' : `${NOMBRE_CATEGORIA[categoria]}: `;
  return `Vas a agendar ${tipo}${titulo}, ${fechaHablada(fecha, ahora)}, a ${horaHablada(hora)}. ¿Está bien?`;
}

// Pregunta por la franja de una hora ambigua
export function preguntaFranja({ h, m }) {
  const dicha = `${h === 1 ? 'La' : 'Las'} ${h}${m === 0 ? '' : m === 15 ? ' y cuarto' : m === 30 ? ' y media' : ` y ${m}`}`;
  return h === 12 ? `${dicha}, ¿del mediodía o de la noche?` : `${dicha}, ¿son de la mañana, de la tarde o de la noche?`;
}
