// Rutas de notifications.
// /notifications/device-tokens: siempre del usuario autenticado.
// /notifications/users/:userId/log: el gateway controla el acceso a otro usuario.
const express = require('express');
const { z, validate, requireAuth } = require('@rv/shared');
const c = require('../controllers');
const { CONDICIONES_EDITABLES, ACCIONES } = require('../services/rulesService');

const instante = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

const schemas = {
  registerToken: z.strictObject({
    plataforma: z.enum(['android', 'ios', 'web']),
    push_token: z.string().trim().min(10).max(512),
  }),
  idParam: z.object({ id: z.uuid() }),
  userParam: z.object({ userId: z.uuid() }),
  range: z.object({ from: instante.optional(), to: instante.optional() }),
  userAndId: z.object({ userId: z.uuid(), id: z.uuid() }),
  // Columnas de escalation_rules (Fase 2.5): id y user_id los fija el servidor
  regla: z.strictObject({
    condicion: z.enum(CONDICIONES_EDITABLES),
    demora_minutos: z.number().int().min(0).max(1440),
    accion: z.enum(ACCIONES),
  }),
};

const router = express.Router();
router.use('/notifications', requireAuth);

router.get('/notifications/device-tokens', c.listTokens);
router.post('/notifications/device-tokens', validate({ body: schemas.registerToken }), c.registerToken);
router.delete('/notifications/device-tokens/:id', validate({ params: schemas.idParam }), c.deactivateToken);

router.get('/notifications/users/:userId/log', validate({ params: schemas.userParam, query: schemas.range }), c.log);
// Reglas de escalamiento propias de un adulto mayor (el gateway exige lectura
// para GET y gestion_completa para escribir)
const reglas = '/notifications/users/:userId/escalation-rules';
router.get(reglas, validate({ params: schemas.userParam }), c.listRules);
router.post(reglas, validate({ params: schemas.userParam, body: schemas.regla }), c.createRule);
router.put(`${reglas}/:id`, validate({ params: schemas.userAndId, body: schemas.regla }), c.updateRule);
router.delete(`${reglas}/:id`, validate({ params: schemas.userAndId }), c.deleteRule);

// Acuse de recibo del push (lo envía la app del destinatario)
router.post('/notifications/log/:id/ack', validate({ params: schemas.idParam }), c.ack);

module.exports = router;
