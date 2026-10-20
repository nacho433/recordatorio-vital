// Controladores: traducen HTTP ↔ servicios. Los servicios llegan por app.locals.
const { asyncHandler } = require('@rv/shared');

const svc = (req) => req.app.locals.services;
const p = (req) => req.valid.params;

module.exports = {
  listMedications: asyncHandler(async (req, res) => {
    res.json(await svc(req).medications.list(p(req).userId, req.valid.query));
  }),
  createMedication: asyncHandler(async (req, res) => {
    res.status(201).json(await svc(req).medications.create(p(req).userId, req.valid.body));
  }),
  getMedication: asyncHandler(async (req, res) => {
    res.json(await svc(req).medications.get(p(req).userId, p(req).id));
  }),
  updateMedication: asyncHandler(async (req, res) => {
    res.json(await svc(req).medications.update(p(req).userId, p(req).id, req.valid.body));
  }),
  deactivateMedication: asyncHandler(async (req, res) => {
    await svc(req).medications.deactivate(p(req).userId, p(req).id);
    res.status(204).end();
  }),

  listAppointments: asyncHandler(async (req, res) => {
    res.json(await svc(req).appointments.list(p(req).userId, req.valid.query));
  }),
  createAppointment: asyncHandler(async (req, res) => {
    res.status(201).json(await svc(req).appointments.create(p(req).userId, req.valid.body));
  }),
  getAppointment: asyncHandler(async (req, res) => {
    res.json(await svc(req).appointments.get(p(req).userId, p(req).id));
  }),
  updateAppointment: asyncHandler(async (req, res) => {
    res.json(await svc(req).appointments.update(p(req).userId, p(req).id, req.valid.body));
  }),
  cancelAppointment: asyncHandler(async (req, res) => {
    res.json(await svc(req).appointments.cancel(p(req).userId, p(req).id));
  }),

  feed: asyncHandler(async (req, res) => {
    res.json(await svc(req).instances.feed(p(req).userId, req.valid.query));
  }),
  confirm: asyncHandler(async (req, res) => {
    res.json(await svc(req).instances.confirm(p(req).userId, p(req).id, req.valid.body));
  }),
  adherencia: asyncHandler(async (req, res) => {
    res.json(await svc(req).adherence.porDia(p(req).userId, req.valid.query.dias));
  }),
  tomasResueltas: asyncHandler(async (req, res) => {
    res.json(await svc(req).adherence.tomasResueltas(p(req).userId, req.valid.query.dias));
  }),
  tomasProximas: asyncHandler(async (req, res) => {
    const { desde_min: desde, hasta_min: hasta } = req.valid.query;
    res.json(await svc(req).adherence.tomasProximas(desde, hasta));
  }),
};
