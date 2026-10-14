const { asyncHandler, notFound, AppError } = require('@rv/shared');
const deviceTokens = require('../data/deviceTokens');
const notificationLog = require('../data/notificationLog');

const MAX_RANGE_MS = 31 * 24 * 3600 * 1000;

module.exports = {
  listTokens: asyncHandler(async (req, res) => {
    res.json(await deviceTokens.listByUser(req.user.id));
  }),
  registerToken: asyncHandler(async (req, res) => {
    res.status(201).json(await deviceTokens.upsert(req.user.id, req.valid.body));
  }),
  deactivateToken: asyncHandler(async (req, res) => {
    if (!(await deviceTokens.deactivate(req.user.id, req.valid.params.id))) throw notFound('Dispositivo no encontrado');
    res.status(204).end();
  }),
  // Avisos recibidos por un usuario (por defecto, últimos 7 días)
  log: asyncHandler(async (req, res) => {
    const now = Date.now();
    const to = req.valid.query.to ?? new Date(now);
    const from = req.valid.query.from ?? new Date(now - 7 * 24 * 3600 * 1000);
    if (to < from || to - from > MAX_RANGE_MS) {
      throw new AppError('VALIDATION_ERROR', 'Rango inválido (máximo 31 días)', 400);
    }
    res.json(await notificationLog.listByRecipient(req.valid.params.userId, from, to));
  }),
  ack: asyncHandler(async (req, res) => {
    const entry = await notificationLog.markDelivered(req.valid.params.id, req.user.id);
    if (!entry) throw notFound('Aviso no encontrado');
    res.json(entry);
  }),
  // Reglas de escalamiento
  listRules: asyncHandler(async (req, res) => {
    res.json(await req.app.locals.rules.listar(req.valid.params.userId));
  }),
  createRule: asyncHandler(async (req, res) => {
    res.status(201).json(await req.app.locals.rules.crear(req.valid.params.userId, req.valid.body));
  }),
  updateRule: asyncHandler(async (req, res) => {
    res.json(await req.app.locals.rules.actualizar(req.valid.params.userId, req.valid.params.id, req.valid.body));
  }),
  deleteRule: asyncHandler(async (req, res) => {
    await req.app.locals.rules.eliminar(req.valid.params.userId, req.valid.params.id);
    res.status(204).end();
  }),
};
