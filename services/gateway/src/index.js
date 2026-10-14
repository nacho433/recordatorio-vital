const http = require('node:http');
const { Redis } = require('ioredis');
const { Server } = require('socket.io');
const { createBus } = require('@rv/shared');
const { createApp, SERVICE } = require('./app');
const { loadConfig } = require('./config');
const { createRealtime } = require('./realtime');

const PORT = process.env.PORT || 3000;
const config = loadConfig();
const redis = new Redis(config.redisUrl);

const app = createApp({ redis, config });
const server = http.createServer(app);

// Tiempo real para el panel: mismo puerto que la API
const io = new Server(server, { cors: { origin: config.corsOrigins } });
createRealtime({ io, bus: createBus({ source: SERVICE }), accessService: app.locals.accessService })
  .iniciar()
  .catch((err) => {
    console.error(`[${SERVICE}] no se pudo iniciar el tiempo real:`, err.message);
    process.exit(1);
  });

server.listen(PORT, () => console.log(`[${SERVICE}] escuchando en :${PORT}`));
