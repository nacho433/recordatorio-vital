const { createBus } = require('@rv/shared');
const { createApp, createServices, SERVICE } = require('./app');
const { createAuthClient } = require('./services/authClient');
const { createJobs } = require('./jobs');

const PORT = process.env.PORT || 3002;

const bus = createBus({ source: SERVICE });
const authClient = createAuthClient({
  baseUrl: process.env.AUTH_URL || 'http://auth:3001',
  internalToken: process.env.INTERNAL_TOKEN,
});
const services = createServices({ bus, authClient });

createJobs({
  generation: services.generation,
  publisher: services.publisher,
  now: () => new Date(),
  omissionMinutes: Number(process.env.OMISSION_MINUTES || 60),
}).start();

createApp(services).listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
