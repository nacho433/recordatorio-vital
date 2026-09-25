// Constantes compartidas entre servicios

const ROLES = Object.freeze({
  ADULTO_MAYOR: 'adulto_mayor',
  CUIDADOR: 'cuidador',
  ADMIN: 'admin',
});

const REMINDER_STATUS = Object.freeze({
  PENDIENTE: 'pendiente',
  NOTIFICADO: 'notificado',
  CONFIRMADO: 'confirmado',
  OMITIDO: 'omitido',
});

const CONFIRM_CHANNEL = Object.freeze({ TOQUE: 'toque', VOZ: 'voz' });

const APPOINTMENT_CATEGORY = Object.freeze({
  CONSULTA: 'consulta',
  ESTUDIO: 'estudio',
  ANALISIS: 'analisis',
});

const SUPPORT_LEVEL = Object.freeze({
  ESTANDAR: 'estandar',
  ASISTIDO: 'asistido',
  MAXIMO: 'maximo',
});

module.exports = { ROLES, REMINDER_STATUS, CONFIRM_CHANNEL, APPOINTMENT_CATEGORY, SUPPORT_LEVEL };
