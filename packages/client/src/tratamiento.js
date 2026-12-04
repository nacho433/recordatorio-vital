// Tratamientos temporales (Fase 5c, docs/fase-5c-tratamientos-temporales.md).
//
// Un remedio "por un tiempo" se guarda con fecha_inicio y fecha_fin, columnas que
// medications ya tenía. Reglas:
// - D1: la duración cuenta el día de inicio ("por 2 semanas" desde el viernes 4
//   termina el jueves 17).
// - D2: siempre se muestra o se lee la fecha final, no la cuenta.
// - D3: no hay duración por defecto (regla 7.1): la app no sugiere cuánto dura.
// Fechas locales 'AAAA-MM-DD', sin zona horaria: son días del calendario de la persona.

export const UNIDADES_DURACION = { dias: 'días', semanas: 'semanas' };
const DIAS_POR_UNIDAD = { dias: 1, semanas: 7 };
// Tope de cordura (no clínico): un tratamiento más largo se carga sin fecha de fin
export const MAX_DURACION_DIAS = 365;

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const FECHA_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const dosCifras = (n) => String(n).padStart(2, '0');
export const fechaISOLocal = (d) => `${d.getFullYear()}-${dosCifras(d.getMonth() + 1)}-${dosCifras(d.getDate())}`;

function aFecha(iso) {
  const c = FECHA_RE.exec(String(iso ?? ''));
  if (!c) return null;
  const d = new Date(Number(c[1]), Number(c[2]) - 1, Number(c[3]));
  return fechaISOLocal(d) === iso ? d : null;
}

// Días que dura: entero de 1 a MAX_DURACION_DIAS, o null si no es válido
export function diasDeDuracion(cantidad, unidad) {
  const n = typeof cantidad === 'number' ? cantidad : /^\s*\d{1,3}\s*$/.test(String(cantidad ?? '')) ? Number(cantidad) : NaN;
  if (!Number.isInteger(n) || n < 1 || !DIAS_POR_UNIDAD[unidad]) return null;
  const dias = n * DIAS_POR_UNIDAD[unidad];
  return dias <= MAX_DURACION_DIAS ? dias : null;
}

// Error para mostrar, o null. Nunca juzga si la duración es "mucha" o "poca".
export function validarDuracion({ cantidad, unidad }) {
  if (!String(cantidad ?? '').trim()) return '¿Por cuántos días o semanas?';
  if (!DIAS_POR_UNIDAD[unidad]) return 'Elegí días o semanas.';
  if (!diasDeDuracion(cantidad, unidad)) return `Revisá el número: puede ser de 1 a ${MAX_DURACION_DIAS} días.`;
  return null;
}

// Último día del tratamiento (D1: cuenta el de inicio). null si algo no es válido.
export function fechaFinDeDuracion(inicio, cantidad, unidad) {
  const d = aFecha(inicio);
  const dias = diasDeDuracion(cantidad, unidad);
  if (!d || !dias) return null;
  return fechaISOLocal(new Date(d.getFullYear(), d.getMonth(), d.getDate() + dias - 1));
}

// '2026-12-17' → 'jueves 17 de diciembre' (con el año si no es el de `ahora`)
export function fechaLarga(iso, ahora = new Date()) {
  const d = aFecha(iso);
  if (!d) return '';
  const anio = d.getFullYear() !== ahora.getFullYear() ? ` de ${d.getFullYear()}` : '';
  return `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}${anio}`;
}

// Fechas del cuerpo para el servidor: {} si es "sin fecha de fin"
export function fechasDeTratamiento({ temporal, cantidad, unidad }, ahora = new Date()) {
  if (!temporal) return {};
  const fecha_inicio = fechaISOLocal(ahora);
  const fecha_fin = fechaFinDeDuracion(fecha_inicio, cantidad, unidad);
  return fecha_fin ? { fecha_inicio, fecha_fin } : {};
}

// Período de un remedio para mostrar en una lista (panel y app):
// { texto: 'Del 4/12 al 17/12' | 'Hasta el 17/12' | 'Desde el 4/12' | '', terminado, porEmpezar }
const corta = (iso) => { const [, m, d] = iso.split('-'); return `${Number(d)}/${Number(m)}`; };

export function periodoDeTratamiento({ fecha_inicio, fecha_fin } = {}, ahora = new Date()) {
  const hoy = fechaISOLocal(ahora);
  const inicio = aFecha(fecha_inicio) ? fecha_inicio : null;
  const fin = aFecha(fecha_fin) ? fecha_fin : null;
  const texto = inicio && fin ? `Del ${corta(inicio)} al ${corta(fin)}`
    : fin ? `Hasta el ${corta(fin)}`
      : inicio ? `Desde el ${corta(inicio)}` : '';
  return { texto, terminado: Boolean(fin && fin < hoy), porEmpezar: Boolean(inicio && inicio > hoy) };
}
