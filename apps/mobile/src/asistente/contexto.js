// Contexto mínimo para el asistente (Fase 7.6, ampliado el 2026-11-28): la fecha
// de hoy, las tomas de hoy y de mañana (título, hora y estado) y las citas de los
// próximos 7 días (título, fecha y hora). Sin notas, lugar, ids ni datos de salud.
const fmtHora = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

const MAX_TOMAS = 12;
const MAX_CITAS = 10;
export const DIAS_CITAS = 7;

const dosCifras = (n) => String(n).padStart(2, '0');
// Fecha local "AAAA-MM-DD" (no toISOString: correría el día por la zona horaria)
export const fechaLocal = (d) => `${d.getFullYear()}-${dosCifras(d.getMonth() + 1)}-${dosCifras(d.getDate())}`;

export function tomasDeHoy(filas) {
  return filas
    .filter((f) => f.tipo_origen === 'medicacion')
    .slice(0, MAX_TOMAS)
    .map((f) => ({ titulo: f.titulo.slice(0, 120), hora: fmtHora.format(new Date(f.programado_para)), estado: f.estado }));
}

// Citas del servidor -> lo mínimo. Las canceladas no van.
export function citasProximas(citas) {
  return citas
    .filter((c) => c.estado !== 'cancelada')
    .sort((a, b) => Date.parse(a.fecha_hora) - Date.parse(b.fecha_hora))
    .slice(0, MAX_CITAS)
    .map((c) => {
      const d = new Date(c.fecha_hora);
      return { titulo: c.titulo.slice(0, 120), fecha: fechaLocal(d), hora: fmtHora.format(d) };
    });
}

// Rangos locales: hoy, mañana y los próximos 7 días desde el inicio de hoy
export function rangosAsistente(ahora = new Date()) {
  const dia = (n) => new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + n);
  return {
    hoy: fechaLocal(ahora),
    hoyDesde: dia(0).toISOString(), hoyHasta: dia(1).toISOString(),
    mananaDesde: dia(1).toISOString(), mananaHasta: dia(2).toISOString(),
    citasDesde: dia(0).toISOString(), citasHasta: dia(DIAS_CITAS + 1).toISOString(),
  };
}
