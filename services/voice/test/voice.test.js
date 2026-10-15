const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'secreto-de-test';
const { setupTestDb, truncate } = require('@rv/shared/testing/db');
const { getPool, closePool, JWT_ISSUER } = require('@rv/shared');
const { createApp } = require('../src/app');

const AHORA = new Date('2026-10-15T12:00:00Z');
const app = createApp({ ahora: () => AHORA });

before(() => setupTestDb([{ schema: 'voice', dir: path.join(__dirname, '..', 'migrations') }]));
beforeEach(() => truncate(getPool(), ['voice.voice_interactions']));
after(closePool);

function usuario(rol = 'adulto_mayor') {
  const id = crypto.randomUUID();
  const token = jwt.sign({ rol }, process.env.JWT_SECRET, { issuer: JWT_ISSUER, subject: id, expiresIn: '5m' });
  return { id, h: { Authorization: `Bearer ${token}` } };
}

const interaccion = (extra = {}) => ({
  intencion: 'confirmar', exito: true, intentos: 1, duracion_ms: 6200, reconocido_en: '2026-10-15T11:30:00.000Z', ...extra,
});

test('health', async () => {
  assert.deepEqual((await request(app).get('/health')).body, { service: 'voice', status: 'ok' });
});

test('registra una interacción con exactamente las columnas de la tabla, user_id del JWT', async () => {
  const u = usuario();
  const res = await request(app).post('/voice/interactions').set(u.h).send(interaccion());
  assert.equal(res.status, 201);
  assert.deepEqual(Object.keys(res.body).sort(), ['duracion_ms', 'exito', 'id', 'intencion', 'intentos', 'reconocido_en', 'user_id']);
  assert.equal(res.body.user_id, u.id);
});

test('no acepta audio, texto ni campos extra, y valida los valores', async () => {
  const u = usuario();
  const enviar = (b) => request(app).post('/voice/interactions').set(u.h).send(b);
  assert.equal((await enviar(interaccion({ texto: 'sí ya la tomé' }))).status, 400);
  assert.equal((await enviar(interaccion({ user_id: crypto.randomUUID() }))).status, 400);
  assert.equal((await enviar(interaccion({ intencion: 'tal_vez' }))).status, 400);
  assert.equal((await enviar(interaccion({ intentos: 0 }))).status, 400);
  assert.equal((await enviar(interaccion({ intencion: 'negar', exito: true }))).status, 400);
  assert.equal((await enviar(interaccion({ reconocido_en: '2026-10-15T13:00:00Z' }))).status, 400); // futuro
  assert.equal((await enviar(interaccion({ duracion_ms: null }))).status, 201); // opcional
});

test('solo un adulto mayor registra interacciones; requiere JWT', async () => {
  assert.equal((await request(app).post('/voice/interactions').send(interaccion())).status, 401);
  const c = usuario('cuidador');
  assert.equal((await request(app).post('/voice/interactions').set(c.h).send(interaccion())).status, 403);
});

test('resumen: métricas propias de voice, aisladas por usuario', async () => {
  const u = usuario();
  const otro = usuario();
  const enviar = (who, b) => request(app).post('/voice/interactions').set(who.h).send(b);
  await enviar(u, interaccion({ duracion_ms: 4000 }));
  await enviar(u, interaccion({ intentos: 2, duracion_ms: 9000 }));
  await enviar(u, interaccion({ intencion: 'negar', exito: false, duracion_ms: 5000 }));
  await enviar(u, interaccion({ intencion: 'no_entendido', exito: false, intentos: 2, duracion_ms: 14000 }));
  await enviar(otro, interaccion());
  // fuera del período (40 días antes)
  await enviar(u, interaccion({ reconocido_en: '2026-09-05T11:00:00Z' }));

  const res = await request(app).get(`/voice/users/${u.id}/resumen?dias=30`).set(u.h);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    dias: 30,
    interacciones: 4,
    reconocidas: 3,
    tasa_reconocimiento: 75,
    exitosas: 2,
    tasa_exito: 50,
    negadas: 1,
    intentos_promedio: 1.5,
    duracion_promedio_ms: 8000,
  });
});

test('resumen sin interacciones: sin porcentajes engañosos', async () => {
  const u = usuario();
  const res = await request(app).get(`/voice/users/${u.id}/resumen`).set(u.h);
  assert.deepEqual(res.body, {
    dias: 30, interacciones: 0, reconocidas: 0, tasa_reconocimiento: null, exitosas: 0, tasa_exito: null,
    negadas: 0, intentos_promedio: null, duracion_promedio_ms: null,
  });
});
