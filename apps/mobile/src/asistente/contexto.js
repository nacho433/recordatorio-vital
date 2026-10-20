// Contexto mínimo para el asistente (Fase 7.6): solo las tomas de hoy, con
// título, hora y estado. Sin citas, sin ids y nunca datos de salud.
const fmtHora = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

export function tomasDeHoy(filas) {
  return filas
    .filter((f) => f.tipo_origen === 'medicacion')
    .slice(0, 12)
    .map((f) => ({ titulo: f.titulo.slice(0, 120), hora: fmtHora.format(new Date(f.programado_para)), estado: f.estado }));
}
