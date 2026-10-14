const express = require('express');
const { errorHandler, notFoundHandler } = require('@rv/shared');
const routes = require('./routes');

const SERVICE = 'notifications';

// rules: servicio de reglas de escalamiento (requiere authClient para validar el rol)
function createApp({ rules } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.locals.rules = rules;

  app.get('/health', (req, res) => res.json({ service: SERVICE, status: 'ok' }));
  app.use(routes);

  app.use(notFoundHandler);
  app.use(errorHandler());
  return app;
}

module.exports = { createApp, SERVICE };
