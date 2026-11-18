// Catálogo de eventos del bus (publicación/suscripción entre servicios)

const EVENTS = Object.freeze({
  TOMA_CONFIRMADA: 'reminders.toma_confirmada',
  TOMA_OMITIDA: 'reminders.toma_omitida',
  CITA_PROXIMA: 'reminders.cita_proxima',
  RIESGO_ADHERENCIA: 'prediction.riesgo_adherencia',
  TENDENCIA_PA_RIESGO: 'health.tendencia_pa_riesgo',
  CAIDA_DETECTADA: 'health.caida_detectada',
  // Fase 6U: solo identificadores, la ubicación nunca viaja por el bus
  UBICACION_SOLICITADA: 'health.ubicacion_solicitada',
  UBICACION_LISTA: 'health.ubicacion_lista',
  NOTIFICACION_ENVIADA: 'notifications.enviada',
});

module.exports = { EVENTS };
