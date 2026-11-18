// Fase 6U.3: pedido de ubicación del teléfono (docs/fase-6u-ubicacion.md).
// Consume health.ubicacion_solicitada (solo identificadores, nunca coordenadas):
// 1. despierta al teléfono de la persona con un push SOLO DE DATOS de prioridad
//    alta, para que su tarea de fondo obtenga la posición y la informe a health;
// 2. en un pedido manual, le avisa a la persona con una notificación visible:
//    "Juan consultó tu ubicación" (U5). Una caída no avisa: ya es una emergencia.
// Defensa en profundidad: si el acompañante perdió el permiso entre el pedido y
// este evento, no se despierta al teléfono ni se avisa nada.
// No se registra en notification_log: no es un aviso a los acompañantes y la
// persona ve la auditoría de pedidos en health.
const deviceTokens = require('../data/deviceTokens');

const PRIORIDAD_AVISO = 'normal';
const TTL_DEDUP_S = 24 * 3600;

function createUbicacionService({ authClient, pushProvider, redis, logger = console }) {
  const claveHecho = (pedidoId) => `rv:notifications:ubicacion:${pedidoId}`;

  async function despertarTelefono(userId, payload) {
    const tokens = await deviceTokens.activeTokens(userId);
    const { estado_entrega, tokensInvalidos = [] } = await pushProvider.sendData({
      tokens,
      data: { tipo: 'pedir_ubicacion', pedido_id: payload.pedido_id, motivo: payload.motivo },
    });
    if (tokensInvalidos.length) await deviceTokens.deactivateByPushTokens(tokensInvalidos);
    return estado_entrega;
  }

  async function avisarConsulta(userId, payload) {
    const quien = await authClient.getUser(payload.solicitado_por);
    const tokens = await deviceTokens.activeTokens(userId);
    const { tokensInvalidos = [] } = await pushProvider.send({
      tokens,
      titulo: 'Consultaron tu ubicación',
      cuerpo: `${quien.nombre_completo} consultó tu ubicación.`,
      prioridad: PRIORIDAD_AVISO,
      data: { condicion: 'ubicacion_consultada', pedido_id: payload.pedido_id },
    });
    if (tokensInvalidos.length) await deviceTokens.deactivateByPushTokens(tokensInvalidos);
  }

  // Si algo falla, lanza: el bus no hace ack y reintenta. Lo ya hecho no se repite.
  async function handle(payload) {
    if (await redis.exists(claveHecho(payload.pedido_id))) return { omitido: 'ya_procesado' };

    if (payload.motivo === 'pedido') {
      const usuario = await authClient.getUser(payload.user_id);
      const conPermiso = usuario.cuidadores.some((c) => c.id === payload.solicitado_por && c.puede_ver_ubicacion);
      if (!conPermiso) {
        logger.info('[notifications] pedido de ubicación sin permiso vigente, se ignora');
        await redis.set(claveHecho(payload.pedido_id), '1', 'EX', TTL_DEDUP_S);
        return { omitido: 'sin_permiso' };
      }
    }

    const estado = await despertarTelefono(payload.user_id, payload);
    if (payload.motivo === 'pedido') await avisarConsulta(payload.user_id, payload);
    await redis.set(claveHecho(payload.pedido_id), '1', 'EX', TTL_DEDUP_S);
    return { estado_entrega: estado };
  }

  return { handle };
}

module.exports = { createUbicacionService };
