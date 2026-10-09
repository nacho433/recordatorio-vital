const express = require('express');
const { errorHandler, notFoundHandler } = require('@rv/shared');
const routes = require('./routes');

const SERVICE = 'notifications';

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (req, res) => res.json({ service: SERVICE, status: 'ok' }));
  app.use(routes);

  app.use(notFoundHandler);
  app.use(errorHandler());
  return app;
}

module.exports = { createApp, SERVICE };
