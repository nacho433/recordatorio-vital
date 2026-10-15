const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'secreto-de-test';
const { JWT_ISSUER, AppError } = require('@rv/shared');
const { createApp } = require('../src/app');
const { calcularReporte, porcentaje } = require('../src/services/adherencia');
const { createRemindersClient } = require('../src/services/remindersClient');

const CONTEOS = {
  zona_horaria: 'America/Argentina/Buenos_Aires',
  desde: '2026-10-08',
  hasta: '2026-10-10',
  dias: [
    { fecha: '2026-10-08', confirmadas: 0, confirmadas_por_voz: 0, confirmadas_por_toque: 0, omitidas: 0, pendientes: 0 },
    { fecha: '2026-10-09', confirmadas: 3, confirmadas_por_voz: 2, confirmadas_por_toque: 1, omitidas: 1, pendientes: 0 },
    { fecha: '2026-10-10', confirmadas: 1, confirmadas_por_voz: 0, confirmadas_por_toque: 1, omitidas: 0, pendientes: 1 },
  ],
};

const token = (sub) => jwt.sign({ rol: 'cuidador' }, process.env.JWT_SECRET, { issuer: JWT_ISSUER, subject: sub, expiresIn: '5m' });

test('porcentaje: tomadas sobre resueltas; sin tomas resueltas no hay porcentaje', () => {
  assert.equal(porcentaje(3, 1), 75);
  assert.equal(porcentaje(2, 1), 67);
  assert.equal(porcentaje(0, 0), null);
});

test('calcularReporte: por día, total (sin contar pendientes) y días con tomas sin confirmar', () => {
  const r = calcularReporte(CONTEOS);
  assert.deepEqual(r.dias.map((d) => d.porcentaje), [null, 75, 100]);
  assert.deepEqual(r.total, {
    confirmadas: 4, confirmadas_por_voz: 2, confirmadas_por_toque: 2, omitidas: 1, pendientes: 1, porcentaje: 80,
  });
  assert.equal(r.dias_con_tomas_sin_confirmar, 1);
  assert.equal(r.zona_horaria, 'America/Argentina/Buenos_Aires');
});

test('GET /reports/users/:id/adherencia combina los conteos de reminders', async () => {
  const llamadas = [];
  const remindersClient = { adherencia: async (id, dias) => { llamadas.push([id, dias]); return CONTEOS; } };
  const id = crypto.randomUUID();
  const res = await request(createApp({ remindersClient }))
    .get(`/reports/users/${id}/adherencia?dias=30`).set('Authorization', `Bearer ${token(id)}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.total.porcentaje, 80);
  assert.deepEqual(llamadas, [[id, 30]]);
});

test('valida, exige JWT y propaga errores de reminders con formato uniforme', async () => {
  const id = crypto.randomUUID();
  const caido = { adherencia: async () => { throw new AppError('SERVICE_UNAVAILABLE', 'x', 503); } };
  const app = createApp({ remindersClient: caido });
  assert.equal((await request(app).get(`/reports/users/${id}/adherencia`)).status, 401);
  const auth = { Authorization: `Bearer ${token(id)}` };
  assert.equal((await request(app).get(`/reports/users/no-uuid/adherencia`).set(auth)).status, 400);
  assert.equal((await request(app).get(`/reports/users/${id}/adherencia?dias=200`).set(auth)).status, 400);
  const res = await request(app).get(`/reports/users/${id}/adherencia`).set(auth);
  assert.equal(res.status, 503);
  assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
});

test('cliente de reminders: usa el endpoint interno con su token', async () => {
  const pedidos = [];
  const fetchImpl = async (url, opts) => { pedidos.push({ url: String(url), token: opts.headers['X-Internal-Token'] }); return { ok: true, status: 200, json: async () => CONTEOS }; };
  const client = createRemindersClient({ baseUrl: 'http://reminders:3002', internalToken: 't-int', fetchImpl });
  await client.adherencia('u1', 7);
  assert.deepEqual(pedidos, [{ url: 'http://reminders:3002/internal/users/u1/adherencia?dias=7', token: 't-int' }]);
  const sinRed = createRemindersClient({ baseUrl: 'http://x', internalToken: 't', fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(sinRed.adherencia('u1', 7), { status: 503 });
});
