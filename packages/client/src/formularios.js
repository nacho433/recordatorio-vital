// Formularios de gestión (panel y, más adelante, la app): validan los datos y
// arman exactamente el cuerpo que espera el backend.
// Devuelven { errores, datos }: si hay errores, datos es null.
import { fechaHoraLocalAISO, normalizarHora } from './validaciones.js';

const limpio = (v) => (typeof v === 'string' ? v.trim() : v);
const conValor = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== '' && v != null));

// --- Medicamentos ---------------------------------------------------------
// horarios: [{ hora: 'HH:MM', dias_semana: [0..6] }] (0 = domingo)
// La app registra lo que indicó el médico: no sugiere ni valida dosis (regla 7.1).
export function medicamentoDesdeFormulario(form) {
  const errores = {};
  if (!limpio(form.nombre)) errores.nombre = 'Escribí el nombre del medicamento.';
  const horarios = (form.horarios || []).map((h) => ({ hora: normalizarHora(h.hora || ''), dias_semana: h.dias_semana }));
  if (!horarios.length) errores.horarios = 'Agregá al menos un horario.';
  else if (horarios.some((h) => !h.hora)) errores.horarios = 'Revisá los horarios (formato 08:00).';
  else if (horarios.some((h) => !h.dias_semana?.length)) errores.horarios = 'Cada horario necesita al menos un día.';
  if (form.fecha_inicio && form.fecha_fin && form.fecha_fin < form.fecha_inicio) {
    errores.fecha_fin = 'La fecha de fin no puede ser anterior a la de inicio.';
  }
  if (Object.keys(errores).length) return { errores, datos: null };
  return {
    errores,
    datos: {
      ...conValor({
        nombre: limpio(form.nombre),
        dosis: limpio(form.dosis),
        instrucciones: limpio(form.instrucciones),
        fecha_inicio: form.fecha_inicio,
        fecha_fin: form.fecha_fin,
      }),
      horarios: horarios.map((h) => ({ hora: h.hora, dias_semana: [...new Set(h.dias_semana)].sort() })),
    },
  };
}

// Medicamento del backend → valores del formulario
export function formularioDeMedicamento(m) {
  return {
    nombre: m?.nombre ?? '',
    dosis: m?.dosis ?? '',
    instrucciones: m?.instrucciones ?? '',
    fecha_inicio: m?.fecha_inicio ?? '',
    fecha_fin: m?.fecha_fin ?? '',
    horarios: m?.horarios?.length
      ? m.horarios.map((h) => ({ hora: h.hora, dias_semana: h.dias_semana }))
      : [{ hora: '08:00', dias_semana: [0, 1, 2, 3, 4, 5, 6] }],
  };
}

// --- Citas ----------------------------------------------------------------
export const CATEGORIAS_CITA = { consulta: 'Consulta', estudio: 'Estudio', analisis: 'Análisis' };

export function citaDesdeFormulario(form) {
  const errores = {};
  if (!Object.hasOwn(CATEGORIAS_CITA, form.categoria)) errores.categoria = 'Elegí el tipo.';
  if (!limpio(form.titulo)) errores.titulo = 'Escribí de qué es la cita.';
  const fecha_hora = fechaHoraLocalAISO(form.fecha || '', form.hora || '');
  if (!fecha_hora) errores.fecha = 'Revisá la fecha y la hora.';
  if (Object.keys(errores).length) return { errores, datos: null };
  return {
    errores,
    datos: {
      categoria: form.categoria,
      titulo: limpio(form.titulo),
      fecha_hora,
      ...conValor({
        profesional_especialidad: limpio(form.profesional_especialidad),
        lugar: limpio(form.lugar),
        notas: limpio(form.notas),
      }),
    },
  };
}

// ISO → { fecha: 'AAAA-MM-DD', hora: 'HH:MM' } en hora local
export function isoAFechaYHoraLocal(iso) {
  const d = new Date(iso);
  const dos = (n) => String(n).padStart(2, '0');
  return { fecha: `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`, hora: `${dos(d.getHours())}:${dos(d.getMinutes())}` };
}

export function formularioDeCita(c) {
  const { fecha, hora } = c?.fecha_hora ? isoAFechaYHoraLocal(c.fecha_hora) : { fecha: '', hora: '' };
  return {
    categoria: c?.categoria ?? 'consulta',
    titulo: c?.titulo ?? '',
    profesional_especialidad: c?.profesional_especialidad ?? '',
    lugar: c?.lugar ?? '',
    notas: c?.notas ?? '',
    fecha,
    hora,
  };
}

// --- Reglas de escalamiento -----------------------------------------------
// Tabla notifications.escalation_rules (Fase 2.5): id, user_id, condicion,
// demora_minutos, accion. id y user_id los fija el servidor: el formulario
// edita exactamente los otros tres campos.
// Las caídas no se personalizan (siempre aviso inmediato a los cuidadores).
export const CONDICIONES_REGLA = {
  toma_omitida: 'Una toma quedó sin confirmar',
  cita_proxima: 'Se acerca una cita',
};
export const ACCIONES_REGLA = {
  notificar_usuario: 'Avisarle a la persona',
  notificar_cuidadores: 'Avisarles a quienes la acompañan',
};
export const MAX_DEMORA_MINUTOS = 1440;

export function reglaDesdeFormulario(form) {
  const errores = {};
  if (!Object.hasOwn(CONDICIONES_REGLA, form.condicion)) errores.condicion = 'Elegí cuándo se avisa.';
  if (!Object.hasOwn(ACCIONES_REGLA, form.accion)) errores.accion = 'Elegí a quién se avisa.';
  const demora = Number(form.demora_minutos);
  if (String(form.demora_minutos).trim() === '' || !Number.isInteger(demora) || demora < 0 || demora > MAX_DEMORA_MINUTOS) {
    errores.demora_minutos = `La espera tiene que ser un número entero de minutos entre 0 y ${MAX_DEMORA_MINUTOS}.`;
  }
  if (Object.keys(errores).length) return { errores, datos: null };
  return { errores, datos: { condicion: form.condicion, demora_minutos: demora, accion: form.accion } };
}
