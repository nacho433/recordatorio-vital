// API Gateway: entrada única de los clientes.
// Orden: bloqueo de rutas internas → rate limit de login → JWT → control de
// acceso sobre datos de otro usuario → proxy al servicio dueño de la ruta.
// No parsea el body: lo reenvía tal cual al servicio destino.
const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const { errorHandler, notFoundHandler } = require('@rv/shared');
const { blockInternal, authUnlessPublic, accessControl, rateLimit } = require('./middleware/security');
const { createAccessService } = require('./services/accessService');
const { cors } = require('./middleware/cors');

const SERVICE = 'gateway';

// Prefijo de ruta → servicio destino
const ROUTES = [
  { prefixes: ['/auth', '/users', '/relationships', '/accessibility-profile'], target: 'auth' },
  { prefixes: ['/reminders'], target: 'reminders' },
  { prefixes: ['/notifications'], target: 'notifications' },
  { prefixes: ['/reports'], target: 'reports' },
  { prefixes: ['/voice'], target: 'voice' },
  // /salud y no /health: /health es el chequeo de vida de cada servicio
  { prefixes: ['/salud'], target: 'health' },
];

const matchesPrefix = (prefixes) => (pathname) =>
  prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));

function createApp({ redis, config }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(cors(config.corsOrigins));
  app.get('/health', (req, res) => res.json({ service: SERVICE, status: 'ok' }));

  const accessService = createAccessService({
    redis,
    authUrl: config.targets.auth,
    internalToken: config.internalToken,
    ttlS: config.accessCacheTtlS,
  });
  // El tiempo real (Socket.IO) usa la misma decisión de acceso y el mismo cache
  app.locals.accessService = accessService;

  app.use(blockInternal);
  app.post('/auth/login', rateLimit({ redis, name: 'login', ...config.loginRateLimit }));
  app.use(authUnlessPublic);
  app.use(accessControl(accessService));

  for (const { prefixes, target } of ROUTES) {
    app.use(createProxyMiddleware({
      target: config.targets[target],
      changeOrigin: true,
      pathFilter: matchesPrefix(prefixes),
      on: {
        error: (err, req, res) => {
          if (res.headersSent || typeof res.status !== 'function') return res.end?.();
          res.status(502).json({ error: { code: 'BAD_GATEWAY', message: 'Servicio no disponible' } });
        },
      },
    }));
  }

  app.use(notFoundHandler);
  app.use(errorHandler());
  return app;
}

module.exports = { createApp, SERVICE, ROUTES };
