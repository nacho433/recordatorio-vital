const express = require('express');
const { errorHandler, notFoundHandler } = require('@rv/shared');

const SERVICE = 'gateway';

function createApp() {
  const app = express();
  app.use(express.json());

  app.get('/health', (req, res) => res.json({ service: SERVICE, status: 'ok' }));

  // TODO: rutas del servicio "gateway"

  app.use(notFoundHandler);
  app.use(errorHandler());
  return app;
}

module.exports = { createApp, SERVICE };
