// Conversión entre el feed del backend y las filas locales (feed_cache).
// Mismos nombres y valores que reminders.reminder_instances.
import { TITULO_MEDICION } from '../salud/controlPresion.js';

const fmtCita = new Intl.DateTimeFormat('es-AR', {
  weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});

export function formatearFechaCita(iso) {
  return fmtCita.format(new Date(iso)).replace(',', '');
}

// Texto a mostrar: "Enalapril 10 mg" para tomas; "Cardiólogo — mar 20/10 15:00"
// para citas; "Tomarte la presión" para los controles de presión (6R.6a)
export function tituloDe(item) {
  const d = item.detalle || {};
  if (item.tipo_origen === 'medicacion') return [d.nombre, d.dosis].filter(Boolean).join(' ');
  if (item.tipo_origen === 'medicion_presion') return TITULO_MEDICION;
  const cuando = d.fecha_hora ? ` — ${formatearFechaCita(d.fecha_hora)}` : '';
  return `${d.titulo ?? 'Cita'}${cuando}`;
}

// Aviso de una cita (notificación local en el teléfono): "Cardiólogo en 30 minutos
// (22:08) — Hospital Italiano." Se calcula al bajar el feed y se guarda, así el
// aviso funciona sin red (regla 7.2). Es el único aviso de cita que recibe la
// persona: el servidor ya no le manda el push (línea base del A52, 2026-11-23).
const fmtHora = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });

export function textoAvisoCita(item) {
  const d = item.detalle || {};
  if (item.tipo_origen !== 'cita' || !d.fecha_hora) return null;
  const minutos = Math.round((new Date(d.fecha_hora) - new Date(item.programado_para)) / 60000);
  const falta = minutos % 60 === 0 ? `${minutos / 60} h` : `${minutos} minutos`;
  return `${d.titulo ?? 'Cita'} en ${falta} (${fmtHora.format(new Date(d.fecha_hora))})${d.lugar ? ` — ${d.lugar}` : ''}.`;
}

// Fechas siempre en UTC (toISOString) para que comparar texto ordene bien en SQLite
const aISO = (v) => (v ? new Date(v).toISOString() : null);

export function aFilaLocal(item, userId, sincronizadoEn) {
  return {
    id: item.id,
    user_id: userId,
    tipo_origen: item.tipo_origen,
    origen_id: item.origen_id,
    titulo: tituloDe(item),
    aviso: textoAvisoCita(item),
    programado_para: aISO(item.programado_para),
    estado: item.estado,
    canal_confirmacion: item.canal_confirmacion ?? null,
    confirmado_en: aISO(item.confirmado_en),
    sincronizado_en: sincronizadoEn,
  };
}

// Rango del día local [00:00, 24:00) como ISO UTC
export function rangoDelDia(ahora = new Date()) {
  const inicio = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
  const fin = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + 1);
  return { desde: inicio.toISOString(), hasta: fin.toISOString() };
}

export const puedeConfirmarse = (fila) =>
  fila.tipo_origen === 'medicacion' && ['pendiente', 'notificado', 'omitido'].includes(fila.estado);
