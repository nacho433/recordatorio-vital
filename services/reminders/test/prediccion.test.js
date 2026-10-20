// Endpoints internos para el servicio prediction (Fase 7.4): historial de tomas
// resueltas y próximas tomas. prediction no lee el esquema reminders (regla 3).
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { getPool } = require('@rv/shared');
const { createContext, setup, reset, closePool, newUser } = require('./helpers');

let ctx;
let u;
before(setup);
beforeEach(async () => {
  await reset();
  ctx = createContext();
  u = newUser();
  ctx.clock.current = new Date('2026-10-20T12:00:00Z');
});
after(closePool);

const interno = { 'X-Internal-Token': 'token-interno-test' };

async function remedio(nombre = 'Enalapril', userId = u.id) {
  const { rows } = await getPool().query(
    'INSERT INTO reminders.medications (user_id, nombre) VALUES ($1, $2) RETURNING id', [userId, nombre],
  );
  return rows[0].id;
}

async function instancia(medId, programado_para, estado, confirmado_en = null, { userId = u.id, tipo = 'medicacion' } = {}) {
  const { rows } = await getPool().query(
    `INSERT INTO reminders.reminder_instances (user_id, tipo_origen, origen_id, programado_para, estado, confirmado_en)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [userId, tipo, medId, programado_para, estado, confirmado_en],
  );
  return rows[0].id;
}

test('tomas resueltas: solo medicación confirmada u omitida de los últimos N días, en orden, con la zona', async () => {
  const med = await remedio();
  await instancia(med, '2026-10-12T11:00:00Z', 'confirmado', '2026-10-12T11:05:00Z'); // 8 días: fuera
  await instancia(med, '2026-10-15T11:00:00Z', 'omitido');
  await instancia(med, '2026-10-14T11:00:00Z', 'confirmado', '2026-10-14T11:20:00Z');
  await instancia(med, '2026-10-20T11:00:00Z', 'pendiente'); // sin resolver: no cuenta
  await instancia(med, '2026-10-16T11:00:00Z', 'confirmado', null, { tipo: 'cita' }); // citas no

  const res = await request(ctx.app).get(`/internal/users/${u.id}/tomas-resueltas?dias=7`).set(interno);
  assert.equal(res.status, 200);
  assert.equal(res.body.zona_horaria, 'America/Argentina/Buenos_Aires');
  assert.deepEqual(res.body.tomas.map((t) => [t.programado_para, t.estado, t.confirmado_en]), [
    ['2026-10-14T11:00:00.000Z', 'confirmado', '2026-10-14T11:20:00.000Z'],
    ['2026-10-15T11:00:00.000Z', 'omitido', null],
  ]);
});

test('tomas próximas: sin resolver, dentro de la ventana, de todas las personas y con el nombre del remedio', async () => {
  const otra = newUser();
  const med = await remedio('Enalapril');
  const medOtra = await remedio('Metformina', otra.id);
  const dentro = await instancia(med, '2026-10-20T12:45:00Z', 'pendiente'); // +45 min
  const dentroOtra = await instancia(medOtra, '2026-10-20T13:15:00Z', 'notificado', null, { userId: otra.id }); // +75
  await instancia(med, '2026-10-20T12:10:00Z', 'pendiente'); // +10: muy pronto
  await instancia(med, '2026-10-20T14:00:00Z', 'pendiente'); // +120: muy tarde
  await instancia(med, '2026-10-20T12:50:00Z', 'confirmado', '2026-10-20T11:59:00Z'); // ya confirmada

  const res = await request(ctx.app).get('/internal/tomas-proximas?desde_min=30&hasta_min=90').set(interno);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, [
    { instance_id: dentro, user_id: u.id, programado_para: '2026-10-20T12:45:00.000Z', medicamento: 'Enalapril' },
    { instance_id: dentroOtra, user_id: otra.id, programado_para: '2026-10-20T13:15:00.000Z', medicamento: 'Metformina' },
  ]);
});

test('solo con token interno y con parámetros válidos', async () => {
  assert.equal((await request(ctx.app).get('/internal/tomas-proximas')).status, 403);
  assert.equal((await request(ctx.app).get(`/internal/users/${u.id}/tomas-resueltas`)).status, 403);
  assert.equal((await request(ctx.app).get('/internal/tomas-proximas?desde_min=90&hasta_min=30').set(interno)).status, 400);
  assert.equal((await request(ctx.app).get(`/internal/users/${u.id}/tomas-resueltas?dias=31`).set(interno)).status, 400);
  assert.equal((await request(ctx.app).get('/internal/users/no-uuid/tomas-resueltas').set(interno)).status, 400);
  const def = await request(ctx.app).get('/internal/tomas-proximas').set(interno);
  assert.deepEqual(def.body, []); // por defecto 30 a 90 minutos
});
