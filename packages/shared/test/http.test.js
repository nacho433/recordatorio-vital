const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const {
  AppError, errorHandler, notFoundHandler, validate,
  requireAuth, requireRole, requireInternal, JWT_ISSUER,
} = require('../src');

process.env.JWT_SECRET = 'secreto-de-test';
process.env.INTERNAL_TOKEN = 'token-interno-test';

const silent = { error() {} };

function buildApp() {
  const app = express();
  app.use(express.json());
  app.post(
    '/items/:id',
    validate({ params: z.object({ id: z.uuid() }), body: z.object({ nombre: z.string().min(1) }) }),
    (req, res) => res.json(req.valid),
  );
  app.get('/conflicto', (req, res, next) => next(new AppError('CONFLICT', 'Ya existe', 409)));
  app.get('/explota', () => { throw new Error('SELECT secreto FROM tabla'); });
  app.get('/privado', requireAuth, (req, res) => res.json(req.user));
  app.get('/admin', requireAuth, requireRole('admin'), (req, res) => res.json({ ok: true }));
  app.get('/internal', requireInternal, (req, res) => res.json({ ok: true }));
  app.use(notFoundHandler);
  app.use(errorHandler(silent));
  return app;
}

const app = buildApp();
const sign = (claims, opts = {}) =>
  jwt.sign(claims, process.env.JWT_SECRET, { issuer: JWT_ISSUER, expiresIn: '5m', ...opts });

test('validate: acepta y deja los datos en req.valid', async () => {
  const id = '6f1c2a4e-1b2c-4d3e-8f9a-0b1c2d3e4f5a';
  const res = await request(app).post(`/items/${id}`).send({ nombre: 'Enalapril' });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { params: { id }, body: { nombre: 'Enalapril' } });
});

test('validate: rechaza con 400 VALIDATION_ERROR y detalle por campo', async () => {
  const res = await request(app).post('/items/no-es-uuid').send({ nombre: '' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  const campos = res.body.error.details.map((d) => d.campo);
  assert.ok(campos.includes('params.id'));
});

test('errors: AppError conserva código y status', async () => {
  const res = await request(app).get('/conflicto');
  assert.equal(res.status, 409);
  assert.deepEqual(res.body, { error: { code: 'CONFLICT', message: 'Ya existe' } });
});

test('errors: un error inesperado no expone detalles internos', async () => {
  const res = await request(app).get('/explota');
  assert.equal(res.status, 500);
  assert.deepEqual(res.body, { error: { code: 'INTERNAL_ERROR', message: 'Error interno' } });
});

test('errors: JSON mal formado devuelve 400 y ruta inexistente 404', async () => {
  const bad = await request(app).post('/items/x').set('Content-Type', 'application/json').send('{malo');
  assert.equal(bad.body.error.code, 'INVALID_JSON');
  const nf = await request(app).get('/no-existe');
  assert.equal(nf.status, 404);
});

test('requireAuth: acepta token válido y rechaza ausente, vencido o de otro emisor', async () => {
  const ok = await request(app).get('/privado').set('Authorization', `Bearer ${sign({ sub: 'u1', rol: 'cuidador' })}`);
  assert.deepEqual(ok.body, { id: 'u1', rol: 'cuidador' });

  assert.equal((await request(app).get('/privado')).status, 401);
  const vencido = sign({ sub: 'u1', rol: 'cuidador' }, { expiresIn: -10 });
  assert.equal((await request(app).get('/privado').set('Authorization', `Bearer ${vencido}`)).status, 401);
  const otro = jwt.sign({ sub: 'u1', rol: 'admin' }, process.env.JWT_SECRET, { issuer: 'otro' });
  assert.equal((await request(app).get('/privado').set('Authorization', `Bearer ${otro}`)).status, 401);
});

test('requireRole: 403 si el rol no corresponde', async () => {
  const token = sign({ sub: 'u1', rol: 'cuidador' });
  assert.equal((await request(app).get('/admin').set('Authorization', `Bearer ${token}`)).status, 403);
  const admin = sign({ sub: 'u2', rol: 'admin' });
  assert.equal((await request(app).get('/admin').set('Authorization', `Bearer ${admin}`)).status, 200);
});

test('requireInternal: exige el token interno correcto', async () => {
  assert.equal((await request(app).get('/internal')).status, 403);
  assert.equal((await request(app).get('/internal').set('X-Internal-Token', 'otro')).status, 403);
  assert.equal((await request(app).get('/internal').set('X-Internal-Token', 'token-interno-test')).status, 200);
});
