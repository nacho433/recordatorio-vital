// Rutas de notifications.
// /notifications/device-tokens: siempre del usuario autenticado.
// /notifications/users/:userId/log: el gateway controla el acceso a otro usuario.
const express = require('express');
const { z, validate, requireAuth } = require('@rv/shared');
const c = require('../controllers');

const instante = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

const schemas = {
  registerToken: z.strictObject({
    plataforma: z.enum(['android', 'ios', 'web']),
    push_token: z.string().trim().min(10).max(512),
  }),
  idParam: z.object({ id: z.uuid() }),
  userParam: z.object({ userId: z.uuid() }),
  range: z.object({ from: instante.optional(), to: instante.optional() }),
};

const router = express.Router();
router.use('/notifications', requireAuth);

router.get('/notifications/device-tokens', c.listTokens);
router.post('/notifications/device-tokens', validate({ body: schemas.registerToken }), c.registerToken);
router.delete('/notifications/device-tokens/:id', validate({ params: schemas.idParam }), c.deactivateToken);

router.get('/notifications/users/:userId/log', validate({ params: schemas.userParam, query: schemas.range }), c.log);
// Acuse de recibo del push (lo envía la app del destinatario)
router.post('/notifications/log/:id/ack', validate({ params: schemas.idParam }), c.ack);

module.exports = router;
