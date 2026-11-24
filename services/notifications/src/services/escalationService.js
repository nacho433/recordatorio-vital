// Reacción a eventos del bus según las reglas de escalamiento.
// Cada regla aplicable es un nivel (ordenadas por demora). Las de demora 0 se
// ejecutan al recibir el evento; las demás se agendan en la cola diferida.
// Antes de avisar por una toma omitida se verifica que no se haya confirmado
// mientras tanto (confirmación tardía, p. ej. sincronización offline).
const crypto = require('node:crypto');
const { EVENTS } = require('@rv/shared');
const rules = require('../data/escalationRules');
const deviceTokens = require('../data/deviceTokens');
const notificationLog = require('../data/notificationLog');
const messages = require('./messages');

const CONDICION_POR_EVENTO = {
  [EVENTS.TOMA_OMITIDA]: 'toma_omitida',
  [EVENTS.CITA_PROXIMA]: 'cita_proxima',
  [EVENTS.CAIDA_DETECTADA]: 'caida_detectada',
  // Fase 7.4: alerta proactiva (prediction), un recordatorio amable antes de la hora
  [EVENTS.RIESGO_ADHERENCIA]: 'riesgo_adherencia',
  // Fase 7.5: tendencia sostenida de presión (health), persona y acompañantes
  [EVENTS.TENDENCIA_PA_RIESGO]: 'tendencia_pa_riesgo',
};
// Condiciones que no avisan si la toma ya se confirmó (confirmación tardía o anticipada)
const SE_CANCELA_SI_CONFIRMADA = ['toma_omitida', 'riesgo_adherencia'];
// Avisos que la persona ya recibe como notificación LOCAL en su teléfono (sin red,
// regla 7.2): el push a ella sería un aviso doble (línea base del A52, 2026-11-23).
// A los acompañantes, si una regla lo pide, se les sigue mandando.
const SOLO_LOCAL_PARA_LA_PERSONA = ['cita_proxima'];
// La alerta proactiva es un aviso PREVIO a cualquier escalamiento: nivel 0. Así no
// choca, en la deduplicación del log, con el aviso de toma omitida de nivel 1.
const NIVEL_INICIAL = { riesgo_adherencia: 0 };
const ACCIONES = ['notificar_usuario', 'notificar_cuidadores'];
const RETRY_DELAY_MS = 60 * 1000;

function createEscalationService({ authClient, pushProvider, bus, delayQueue, confirmed, now, ubicacion, logger = console }) {
  async function recipientsFor(accion, usuario) {
    if (accion === 'notificar_usuario') return [usuario.id];
    return usuario.cuidadores.map((c) => c.id);
  }

  // Ejecuta un nivel de escalada: arma el aviso y lo envía a cada destinatario
  async function execute({ condicion, nivel, accion, payload }) {
    const instanceId = payload.instance_id ?? null;
    if (SE_CANCELA_SI_CONFIRMADA.includes(condicion) && instanceId && (await confirmed.has(instanceId))) return [];
    if (!ACCIONES.includes(accion)) {
      logger.error(`[notifications] acción desconocida "${accion}", se ignora`);
      return [];
    }

    if (accion === 'notificar_usuario' && SOLO_LOCAL_PARA_LA_PERSONA.includes(condicion)) return [];
    const usuario = await authClient.getUser(payload.user_id);
    const destinatarios = await recipientsFor(accion, usuario);
    if (!destinatarios.length) {
      logger.error(`[notifications] ${condicion} sin destinatarios para ${usuario.id}`);
      return [];
    }
    const { titulo, cuerpo } = messages.build(condicion, payload, usuario);
    const prioridad = messages.PRIORIDAD[condicion];

    const sent = [];
    for (const destinatario_id of destinatarios) {
      const key = { reminder_instance_id: instanceId, destinatario_id, nivel_escalamiento: nivel };
      if (await notificationLog.exists(key)) continue; // ya enviado (evento reprocesado)

      // El id del aviso viaja en el push para que la app confirme la recepción
      const id = crypto.randomUUID();
      const tokens = await deviceTokens.activeTokens(destinatario_id);
      const { estado_entrega, tokensInvalidos = [] } = await pushProvider.send({
        tokens, titulo, cuerpo, prioridad,
        // titulo y cuerpo también en los datos: al abrir la app desde el push con la
        // app cerrada, Android solo le entrega los datos (línea base, 2026-11-23)
        data: { notification_id: id, condicion, adulto_id: payload.user_id, instance_id: instanceId, titulo, cuerpo },
      });
      if (tokensInvalidos.length) await deviceTokens.deactivateByPushTokens(tokensInvalidos);
      const entry = await notificationLog.insert({ id, ...key, canal: 'push', estado_entrega, enviado_en: now() });
      sent.push(entry);
      try {
        await bus.publish(EVENTS.NOTIFICACION_ENVIADA, { ...entry, condicion, prioridad });
      } catch (err) {
        logger.error('[notifications] no se pudo publicar notifications.enviada:', err.message);
      }
    }
    return sent;
  }

  // Handler del bus. Si algo falla, lanza: el bus no hace ack y reintenta.
  async function handleEvent(envelope) {
    const { type, payload, occurredAt } = envelope;
    if (type === EVENTS.TOMA_CONFIRMADA) {
      await confirmed.mark(payload.instance_id);
      return;
    }
    // Fase 6U.3: no es un aviso por reglas de escalamiento, sino el pedido de ubicación
    if (type === EVENTS.UBICACION_SOLICITADA) {
      if (ubicacion) await ubicacion.handle(payload);
      return;
    }
    const condicion = CONDICION_POR_EVENTO[type];
    if (!condicion) return;

    const aplicables = await rules.forUser(payload.user_id, condicion);
    for (const [i, rule] of aplicables.entries()) {
      const step = { condicion, nivel: (NIVEL_INICIAL[condicion] ?? 1) + i, accion: rule.accion, payload };
      if (rule.demora_minutos === 0) {
        await execute(step);
      } else {
        const dueAt = new Date(new Date(occurredAt).getTime() + rule.demora_minutos * 60 * 1000);
        await delayQueue.add(step, dueAt);
      }
    }
  }

  // Procesa los escalamientos diferidos vencidos; si uno falla, se reagenda
  async function runDue() {
    const due = await delayQueue.takeDue(now());
    for (const step of due) {
      try {
        await execute(step);
      } catch (err) {
        logger.error('[notifications] escalamiento diferido falló, se reintenta:', err.message);
        await delayQueue.add(step, new Date(now().getTime() + RETRY_DELAY_MS));
      }
    }
    return due.length;
  }

  return { handleEvent, execute, runDue };
}

const SUBSCRIBED_EVENTS = [
  EVENTS.TOMA_OMITIDA, EVENTS.TOMA_CONFIRMADA, EVENTS.CITA_PROXIMA, EVENTS.CAIDA_DETECTADA, EVENTS.RIESGO_ADHERENCIA,
  EVENTS.TENDENCIA_PA_RIESGO, EVENTS.UBICACION_SOLICITADA,
];

module.exports = { createEscalationService, SUBSCRIBED_EVENTS };
