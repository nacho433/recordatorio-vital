// Suscripción de notifications al bus y job de escalamientos diferidos
const { SUBSCRIBED_EVENTS } = require('../services/escalationService');

const GROUP = 'notifications';

async function startSubscriber({ bus, escalation, checkMs = 30 * 1000, logger = console }) {
  await bus.subscribe(GROUP, SUBSCRIBED_EVENTS, escalation.handleEvent);

  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await escalation.runDue();
    } catch (err) {
      logger.error('[notifications] job de escalamientos falló:', err.message);
    } finally {
      running = false;
    }
  }, checkMs);
  return () => clearInterval(timer);
}

module.exports = { startSubscriber, GROUP };
