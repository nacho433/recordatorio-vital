// Rutas de reminders. Todas cuelgan de /reminders/users/:userId: el gateway
// decide si quien llama puede leer (GET) o gestionar (resto) los datos de ese
// usuario; el servicio reverifica el JWT y filtra cada consulta por userId.
const express = require('express');
const { validate, requireAuth, requireInternal } = require('@rv/shared');
const s = require('./schemas');
const c = require('../controllers');

const router = express.Router();
const base = '/reminders/users/:userId';

// Interno (X-Internal-Token; el gateway bloquea /internal): conteos para reports
router.get('/internal/users/:userId/adherencia', requireInternal,
  validate({ params: s.userParam, query: s.adherencia }), c.adherencia);

// Interno, Fase 7.4 (servicio prediction): historial y próximas tomas para la
// alerta proactiva. prediction no lee el esquema reminders (regla 3).
router.get('/internal/users/:userId/tomas-resueltas', requireInternal,
  validate({ params: s.userParam, query: s.tomasResueltas }), c.tomasResueltas);
router.get('/internal/tomas-proximas', requireInternal, validate({ query: s.tomasProximas }), c.tomasProximas);

router.use('/reminders', requireAuth);

router.get(`${base}/medications`, validate({ params: s.userParam, query: s.listMedications }), c.listMedications);
router.post(`${base}/medications`, validate({ params: s.userParam, body: s.createMedication }), c.createMedication);
router.get(`${base}/medications/:id`, validate({ params: s.userAndId }), c.getMedication);
router.patch(`${base}/medications/:id`, validate({ params: s.userAndId, body: s.updateMedication }), c.updateMedication);
router.delete(`${base}/medications/:id`, validate({ params: s.userAndId }), c.deactivateMedication);

router.get(`${base}/appointments`, validate({ params: s.userParam, query: s.range }), c.listAppointments);
router.post(`${base}/appointments`, validate({ params: s.userParam, body: s.createAppointment }), c.createAppointment);
router.get(`${base}/appointments/:id`, validate({ params: s.userAndId }), c.getAppointment);
router.patch(`${base}/appointments/:id`, validate({ params: s.userAndId, body: s.updateAppointment }), c.updateAppointment);
router.delete(`${base}/appointments/:id`, validate({ params: s.userAndId }), c.cancelAppointment);

// Controles de presión (6R.6a). El gateway exige 'lectura' para GET y
// 'gestion_completa' para el resto, como en los remedios.
router.get(`${base}/controles-presion`, validate({ params: s.userParam, query: s.listMedications }), c.listControles);
router.post(`${base}/controles-presion`, validate({ params: s.userParam, body: s.createControl }), c.createControl);
router.get(`${base}/controles-presion/:id`, validate({ params: s.userAndId }), c.getControl);
router.patch(`${base}/controles-presion/:id`, validate({ params: s.userAndId, body: s.updateControl }), c.updateControl);
router.delete(`${base}/controles-presion/:id`, validate({ params: s.userAndId }), c.deactivateControl);

router.get(`${base}/feed`, validate({ params: s.userParam, query: s.range }), c.feed);
router.post(`${base}/instances/:id/confirm`, validate({ params: s.userAndId, body: s.confirm }), c.confirm);

module.exports = router;
