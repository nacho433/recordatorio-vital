const { asyncHandler } = require('@rv/shared');
const userService = require('../services/userService');
const profileService = require('../services/profileService');

module.exports = {
  getMe: asyncHandler(async (req, res) => {
    res.json(await userService.getMe(req.user.id));
  }),
  updateMe: asyncHandler(async (req, res) => {
    res.json(await userService.updateMe(req.user.id, req.valid.body));
  }),
  getProfile: asyncHandler(async (req, res) => {
    res.json(await profileService.get(req.user.id));
  }),
  putProfile: asyncHandler(async (req, res) => {
    res.json(await profileService.put(req.user.id, req.valid.body));
  }),
  // Fase 8.3: perfil de la persona acompañada (panel del cuidador)
  getProfileDe: asyncHandler(async (req, res) => {
    res.json(await profileService.getDe(req.user.id, req.valid.params.userId));
  }),
  putProfileDe: asyncHandler(async (req, res) => {
    res.json(await profileService.putDe(req.user.id, req.valid.params.userId, req.valid.body));
  }),
};
