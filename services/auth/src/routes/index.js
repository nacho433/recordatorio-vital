// Rutas del servicio auth.
// Públicas: /auth/register, /auth/login, /auth/refresh, /auth/logout
// Autenticadas: /auth/token-caidas (solo adulto mayor), /users/me, /accessibility-profile, /relationships
// Internas (X-Internal-Token, bloqueadas en el gateway): /internal/*
const express = require('express');
const { validate, requireAuth, requireRole, requireInternal, ROLES } = require('@rv/shared');
const s = require('./schemas');
const auth = require('../controllers/authController');
const user = require('../controllers/userController');
const rel = require('../controllers/relationshipController');

const router = express.Router();

router.post('/auth/register', validate({ body: s.register }), auth.register);
router.post('/auth/login', validate({ body: s.login }), auth.login);
router.post('/auth/refresh', validate({ body: s.refresh }), auth.refresh);
router.post('/auth/logout', validate({ body: s.refresh }), auth.logout);
router.post('/auth/token-caidas', requireAuth, requireRole(ROLES.ADULTO_MAYOR), auth.tokenCaidas);

router.get('/users/me', requireAuth, user.getMe);
router.patch('/users/me', requireAuth, validate({ body: s.updateMe }), user.updateMe);

router.get('/accessibility-profile', requireAuth, user.getProfile);
router.put('/accessibility-profile', requireAuth, validate({ body: s.accessibilityProfile }), user.putProfile);
// Fase 8.3: perfil de la persona acompañada. Ver: vínculo de lectura; cambiar: gestion_completa
router.get('/accessibility-profile/users/:userId', requireAuth, validate({ params: s.userParam }), user.getProfileDe);
router.put('/accessibility-profile/users/:userId', requireAuth,
  validate({ params: s.userParam, body: s.accessibilityProfile }), user.putProfileDe);

router.get('/relationships', requireAuth, rel.list);
router.post('/relationships', requireAuth, requireRole(ROLES.CUIDADOR), validate({ body: s.invite }), rel.invite);
router.post('/relationships/:id/accept', requireAuth, requireRole(ROLES.ADULTO_MAYOR),
  validate({ params: s.idParam, body: s.accept }), rel.accept);
router.patch('/relationships/:id', requireAuth, requireRole(ROLES.ADULTO_MAYOR),
  validate({ params: s.idParam, body: s.changePermission }), rel.changePermission);
// Fase 6U.1: la persona o un acompañante con gestion_completa (lo decide el servicio)
router.put('/relationships/:id/ubicacion', requireAuth, validate({ params: s.idParam, body: s.changeUbicacion }), rel.changeUbicacion);
router.post('/relationships/:id/revoke', requireAuth, validate({ params: s.idParam }), rel.revoke);

router.get('/internal/access', requireInternal, validate({ query: s.accessQuery }), rel.checkAccess);
router.get('/internal/users/:id', requireInternal, validate({ params: s.idParam }), rel.internalUser);

module.exports = router;
