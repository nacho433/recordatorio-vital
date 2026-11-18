const { createBus, createAuthClient } = require('@rv/shared');
const { createApp, SERVICE } = require('./app');
const { createEscalationService } = require('./services/escalationService');
const { createPushProviderFromEnv } = require('./services/pushProvider');
const { createDelayQueue, createConfirmedStore } = require('./services/delayQueue');
const { startSubscriber } = require('./events/subscriber');
const { createRulesService } = require('./services/rulesService');
const { createUbicacionService } = require('./services/ubicacionService');

const PORT = process.env.PORT || 3003;

const bus = createBus({ source: SERVICE });
const authClient = createAuthClient({
  baseUrl: process.env.AUTH_URL || 'http://auth:3001',
  internalToken: process.env.INTERNAL_TOKEN,
});
const pushProvider = createPushProviderFromEnv();
const escalation = createEscalationService({
  bus,
  authClient,
  pushProvider,
  ubicacion: createUbicacionService({ authClient, pushProvider, redis: bus.redis }),
  delayQueue: createDelayQueue(bus.redis),
  confirmed: createConfirmedStore(bus.redis),
  now: () => new Date(),
});

startSubscriber({ bus, escalation }).catch((err) => {
  console.error(`[${SERVICE}] no se pudo suscribir al bus:`, err.message);
  process.exit(1);
});

createApp({ rules: createRulesService({ authClient }) })
  .listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
