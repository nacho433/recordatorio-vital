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

// AUTOMATICO (6R.6a): un control de presión cumplido por una lectura registrada.
// Solo vale para medicion_presion: un remedio nunca se da por tomado solo
// (lo valida el servicio reminders, por tipo de instancia).
const CONFIRM_CHANNEL = Object.freeze({ TOQUE: 'toque', VOZ: 'voz', AUTOMATICO: 'automatico' });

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

// Fase 8 (docs/fase-8-accesibilidad.md): vocabulario cerrado de las columnas
// auth.accessibility_profiles.nivel_contraste y densidad (VARCHAR desde la
// Fase 1; se acota en la validación, sin migración)
const CONTRAST_LEVEL = Object.freeze({
  NORMAL: 'normal',
  ALTO: 'alto',
});

const DENSITY = Object.freeze({
  NORMAL: 'normal',
  AMPLIA: 'amplia',
});

module.exports = { ROLES, REMINDER_STATUS, CONFIRM_CHANNEL, APPOINTMENT_CATEGORY, SUPPORT_LEVEL, CONTRAST_LEVEL, DENSITY };
