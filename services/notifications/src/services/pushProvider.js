// Interfaz de proveedor push: send({ tokens, titulo, cuerpo, prioridad }) → { estado_entrega }.
// En Fase 2 se usa un stub que no envía nada real; FCM (firebase-admin) se
// enchufa en Fase 3 implementando la misma interfaz.

function createStubPushProvider({ logger = console } = {}) {
  return {
    name: 'stub',
    async send({ tokens, prioridad }) {
      if (!tokens.length) return { estado_entrega: 'fallido', motivo: 'sin_dispositivos' };
      // No se registra el contenido: puede incluir datos sensibles
      logger.info(`[push-stub] ${tokens.length} dispositivo(s), prioridad ${prioridad}`);
      return { estado_entrega: 'enviado' };
    },
  };
}

module.exports = { createStubPushProvider };
