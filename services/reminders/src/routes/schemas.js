// Esquemas de validación de entrada del servicio reminders
const { z, APPOINTMENT_CATEGORY, CONFIRM_CHANNEL } = require('@rv/shared');

const fecha = z.iso.date();
const instante = z.iso.datetime({ offset: true }).transform((s) => new Date(s));
const texto = (max) => z.string().trim().min(1).max(max);

const horario = z.strictObject({
  hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Formato HH:MM'),
  // 0 = domingo … 6 = sábado
  dias_semana: z.array(z.number().int().min(0).max(6)).min(1).max(7)
    .transform((d) => [...new Set(d)].sort())
    .default([0, 1, 2, 3, 4, 5, 6]),
});

const fechasCoherentes = (m) => !m.fecha_inicio || !m.fecha_fin || m.fecha_fin >= m.fecha_inicio;
const msgFechas = { message: 'fecha_fin debe ser igual o posterior a fecha_inicio', path: ['fecha_fin'] };

const medicationBase = {
  nombre: texto(200),
  dosis: texto(100).optional(),
  instrucciones: z.string().trim().max(1000).optional(),
  fecha_inicio: fecha.optional(),
  fecha_fin: fecha.optional(),
};

const appointmentBase = {
  categoria: z.enum(Object.values(APPOINTMENT_CATEGORY)),
  titulo: texto(200),
  profesional_especialidad: texto(200).optional(),
  lugar: texto(255).optional(),
  fecha_hora: instante,
  notas: z.string().trim().max(2000).optional(),
};

module.exports = {
  userParam: z.object({ userId: z.uuid() }),
  userAndId: z.object({ userId: z.uuid(), id: z.uuid() }),

  createMedication: z.strictObject({
    ...medicationBase,
    horarios: z.array(horario).min(1).max(12),
  }).refine(fechasCoherentes, msgFechas),
  updateMedication: z.strictObject({
    ...Object.fromEntries(Object.entries(medicationBase).map(([k, v]) => [k, v.optional()])),
    horarios: z.array(horario).min(1).max(12).optional(),
  }).refine(fechasCoherentes, msgFechas),
  listMedications: z.object({ incluirInactivos: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }),

  createAppointment: z.strictObject(appointmentBase),
  updateAppointment: z.strictObject({
    ...Object.fromEntries(Object.entries(appointmentBase).map(([k, v]) => [k, v.optional()])),
    estado: z.enum(['agendada', 'confirmada', 'realizada']).optional(),
  }),

  range: z.object({ from: instante.optional(), to: instante.optional() }),

  // días hacia atrás, incluido hoy (máximo 90)
  adherencia: z.object({ dias: z.coerce.number().int().min(1).max(90).default(7) }),
  tomasResueltas: z.object({ dias: z.coerce.number().int().min(1).max(30).default(7) }),
  tomasProximas: z.object({
    desde_min: z.coerce.number().int().min(0).max(1440).default(30),
    hasta_min: z.coerce.number().int().min(1).max(1440).default(90),
  }).refine((q) => q.hasta_min > q.desde_min, { message: 'hasta_min debe ser mayor que desde_min' }),

  confirm: z.strictObject({
    canal: z.enum(Object.values(CONFIRM_CHANNEL)),
    confirmado_en: instante.optional(),
  }),
};
