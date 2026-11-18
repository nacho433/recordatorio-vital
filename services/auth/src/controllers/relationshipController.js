const { asyncHandler } = require('@rv/shared');
const relationshipService = require('../services/relationshipService');

module.exports = {
  list: asyncHandler(async (req, res) => {
    res.json(await relationshipService.list(req.user));
  }),
  invite: asyncHandler(async (req, res) => {
    res.status(201).json(await relationshipService.invite(req.user, req.valid.body));
  }),
  accept: asyncHandler(async (req, res) => {
    res.json(await relationshipService.accept(req.user, req.valid.params.id, req.valid.body));
  }),
  changePermission: asyncHandler(async (req, res) => {
    res.json(await relationshipService.changePermission(req.user, req.valid.params.id, req.valid.body));
  }),
  changeUbicacion: asyncHandler(async (req, res) => {
    res.json(await relationshipService.changeUbicacion(req.user, req.valid.params.id, req.valid.body));
  }),
  revoke: asyncHandler(async (req, res) => {
    res.json(await relationshipService.revoke(req.user, req.valid.params.id));
  }),
  // Internos (servicio a servicio)
  checkAccess: asyncHandler(async (req, res) => {
    res.json(await relationshipService.checkAccess(req.valid.query));
  }),
  internalUser: asyncHandler(async (req, res) => {
    res.json(await relationshipService.getInternalUser(req.valid.params.id));
  }),
};
