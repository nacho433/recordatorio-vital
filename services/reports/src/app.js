// Servicio reports: agrega métricas para el panel, sin tablas propias.
// GET /reports/users/:userId/adherencia?dias=7 — el gateway exige permiso de
// lectura sobre esa persona; acá se reverifica el JWT.
const express = require('express');
const { asyncHandler, errorHandler, notFoundHandler, requireAuth, validate, z } = require('@rv/shared');
const { calcularReporte } = require('./services/adherencia');

const SERVICE = 'reports';

const esquemas = {
  params: z.object({ userId: z.uuid() }),
  query: z.object({ dias: z.coerce.number().int().min(1).max(90).default(7) }),
};

function createApp({ remindersClient } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (req, res) => res.json({ service: SERVICE, status: 'ok' }));

  app.get('/reports/users/:userId/adherencia', requireAuth, validate(esquemas), asyncHandler(async (req, res) => {
    const conteos = await remindersClient.adherencia(req.valid.params.userId, req.valid.query.dias);
    res.json(calcularReporte(conteos));
  }));

  app.use(notFoundHandler);
  app.use(errorHandler());
  return app;
}

module.exports = { createApp, SERVICE };
