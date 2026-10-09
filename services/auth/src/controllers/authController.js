const { asyncHandler } = require('@rv/shared');
const authService = require('../services/authService');

module.exports = {
  register: asyncHandler(async (req, res) => {
    res.status(201).json(await authService.register(req.valid.body));
  }),
  login: asyncHandler(async (req, res) => {
    res.json(await authService.login(req.valid.body));
  }),
  refresh: asyncHandler(async (req, res) => {
    res.json(await authService.refresh(req.valid.body.refreshToken));
  }),
  logout: asyncHandler(async (req, res) => {
    await authService.logout(req.valid.body.refreshToken);
    res.status(204).end();
  }),
};
