// Motor de accesibilidad por reglas explícitas (Fase 8.2a, regla 7.6).
// Funciones puras: la app guarda la telemetría en el teléfono y le pregunta al
// motor si corresponde SUGERIR un nivel. La persona decide (Sí / No).
//
// Cada regla tiene una señal, un umbral, una ventana y un motivo en lenguaje
// simple. Son hipótesis que el piloto tiene que ajustar (docs/fase-8-accesibilidad.md):
//
// | Regla | Señal                                  | Umbral (ventana de 7 días)                 |
// |-------|----------------------------------------|--------------------------------------------|
// | R1    | Escala de letra del sistema operativo  | ≥ 1,3 → asistido; ≥ 1,6 → maximo (1.er uso)|
// | R2    | Demora en confirmar las tomas          | mediana > 20 min en ≥ 4 días               |
// | R3    | Toques accidentales                    | ≥ 3                                        |
// | R4    | Voz que no entiende                    | ≥ 50 % de no entendidas, con ≥ 6 intentos  |
//
// Histéresis: R2 a R4 necesitan al menos 4 días con datos; el motor nunca baja
// de nivel; con ajuste_manual no sugiere nada; un "No" silencia 7 días.
import { NIVELES_ORDEN, nivelSiguiente } from './niveles.js';

export const VENTANA_DIAS = 7;
export const DIAS_MINIMOS = 4;
export const SILENCIO_DIAS = 7;
export const UMBRALES = Object.freeze({
  escalaAsistido: 1.3,
  escalaMaximo: 1.6,
  demoraMin: 20,
  diasConDemora: 4,
  toquesAccidentales: 3,
  vozIntentos: 6,
  vozNoEntendidas: 0.5,
});
const MAX_DEMORAS_POR_DIA = 24;
const PREGUNTA = '¿Querés letras y botones más grandes?';

export const MOTIVOS = Object.freeze({
  R1: 'Tu teléfono está configurado con letra grande.',
  R2: 'Notamos que varios días te llevó un rato confirmar las tomas.',
  R3: 'Notamos algunos toques sin querer en los botones.',
  R4: 'La voz no te entendió varias veces.',
});

// --- Telemetría (agregada por día, solo en el teléfono) -----------------------
// { dias: { 'AAAA-MM-DD': { demoras: [min], accidentales, voz_intentos, voz_no_entendidas } } }

export const fechaLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function dia(t, fecha) {
  return t.dias?.[fecha] ?? { demoras: [], accidentales: 0, voz_intentos: 0, voz_no_entendidas: 0 };
}

// Solo los últimos 7 días: la telemetría vieja se descarta (retención mínima)
function recortar(dias, hoy) {
  const limite = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - (VENTANA_DIAS - 1));
  return Object.fromEntries(Object.entries(dias).filter(([f]) => f >= fechaLocal(limite)));
}

function actualizar(t, hoy, cambio) {
  const f = fechaLocal(hoy);
  return { dias: recortar({ ...(t.dias ?? {}), [f]: cambio(dia(t, f)) }, hoy) };
}

export function registrarDemora(t, hoy, minutos) {
  const m = Math.max(0, Math.round(minutos));
  return actualizar(t, hoy, (d) => ({ ...d, demoras: [...d.demoras, m].slice(-MAX_DEMORAS_POR_DIA) }));
}

export function registrarToqueAccidental(t, hoy) {
  return actualizar(t, hoy, (d) => ({ ...d, accidentales: d.accidentales + 1 }));
}

export function registrarVoz(t, hoy, { intentos, noEntendidas }) {
  return actualizar(t, hoy, (d) => ({
    ...d, voz_intentos: d.voz_intentos + intentos, voz_no_entendidas: d.voz_no_entendidas + noEntendidas,
  }));
}

// --- Evaluación ----------------------------------------------------------------

const mediana = (xs) => {
  const v = [...xs].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

const tieneDatos = (d) => d.demoras.length > 0 || d.accidentales > 0 || d.voz_intentos > 0;
const mayor = (a, b) => NIVELES_ORDEN.indexOf(a) > NIVELES_ORDEN.indexOf(b);

// Devuelve { regla, nivelSugerido, motivo, pregunta } o null.
export function evaluar({ telemetria = { dias: {} }, nivel, ajusteManual, escalaSistema = 1, r1Evaluada = false, silenciadoHasta = null, hoy }) {
  if (ajusteManual) return null; // la persona eligió: el motor no insiste
  if (silenciadoHasta && fechaLocal(hoy) < silenciadoHasta) return null;
  const sugerir = (regla, nivelSugerido) => ({ regla, nivelSugerido, motivo: MOTIVOS[regla], pregunta: PREGUNTA });

  // R1: al primer uso, según la letra del sistema (puede saltar directo a máximo)
  if (!r1Evaluada) {
    const objetivo = escalaSistema >= UMBRALES.escalaMaximo ? 'maximo'
      : escalaSistema >= UMBRALES.escalaAsistido ? 'asistido' : null;
    if (objetivo && mayor(objetivo, nivel)) return sugerir('R1', objetivo);
  }

  const siguiente = nivelSiguiente(nivel);
  if (!siguiente) return null; // ya está en el máximo: nunca baja
  const dias = Object.values(recortar(telemetria.dias ?? {}, hoy));
  if (dias.filter(tieneDatos).length < DIAS_MINIMOS) return null; // histéresis

  const diasLentos = dias.filter((d) => d.demoras.length && mediana(d.demoras) > UMBRALES.demoraMin).length;
  if (diasLentos >= UMBRALES.diasConDemora) return sugerir('R2', siguiente);

  const accidentales = dias.reduce((s, d) => s + d.accidentales, 0);
  if (accidentales >= UMBRALES.toquesAccidentales) return sugerir('R3', siguiente);

  const intentos = dias.reduce((s, d) => s + d.voz_intentos, 0);
  const noEntendidas = dias.reduce((s, d) => s + d.voz_no_entendidas, 0);
  if (intentos >= UMBRALES.vozIntentos && noEntendidas / intentos >= UMBRALES.vozNoEntendidas) return sugerir('R4', siguiente);

  return null;
}

// Hasta qué fecha (exclusiva) se silencia el motor después de un "No"
export function silenciarDesde(hoy) {
  return fechaLocal(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + SILENCIO_DIAS));
}
