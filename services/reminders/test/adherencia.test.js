const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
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
});
after(closePool);

const interno = { 'X-Internal-Token': 'token-interno-test' };

async function instancia(programado_para, estado, tipo_origen = 'medicacion', canal = null) {
  await getPool().query(
    `INSERT INTO reminders.reminder_instances (user_id, tipo_origen, origen_id, programado_para, estado, canal_confirmacion)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [u.id, tipo_origen, crypto.randomUUID(), programado_para, estado, canal],
  );
}

test('cuenta por día local de la persona, solo tomas ya vencidas y sin citas, y por canal', async () => {
  // Buenos Aires = UTC-3
  await instancia('2026-10-09T11:00:00Z', 'confirmado', 'medicacion', 'voz'); // 9/10 08:00
  await instancia('2026-10-09T23:00:00Z', 'omitido'); // 9/10 20:00
  await instancia('2026-10-10T02:30:00Z', 'confirmado', 'medicacion', 'toque'); // 9/10 23:30 local (¡día 9!)
  await instancia('2026-10-10T11:00:00Z', 'pendiente'); // 10/10 08:00, ya pasó → pendiente
  await instancia('2026-10-10T23:00:00Z', 'pendiente'); // 10/10 20:00, futura → no cuenta
  await instancia('2026-10-09T16:00:00Z', 'notificado', 'cita'); // las citas no cuentan
  ctx.clock.current = new Date('2026-10-10T12:00:00Z');

  const res = await request(ctx.app).get(`/internal/users/${u.id}/adherencia?dias=3`).set(interno);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, {
    zona_horaria: 'America/Argentina/Buenos_Aires',
    desde: '2026-10-08',
    hasta: '2026-10-10',
    dias: [
      { fecha: '2026-10-08', confirmadas: 0, confirmadas_por_voz: 0, confirmadas_por_toque: 0, omitidas: 0, pendientes: 0 },
      { fecha: '2026-10-09', confirmadas: 2, confirmadas_por_voz: 1, confirmadas_por_toque: 1, omitidas: 1, pendientes: 0 },
      { fecha: '2026-10-10', confirmadas: 0, confirmadas_por_voz: 0, confirmadas_por_toque: 0, omitidas: 0, pendientes: 1 },
    ],
  });
});

test('solo con token interno y con un rango válido', async () => {
  assert.equal((await request(ctx.app).get(`/internal/users/${u.id}/adherencia`)).status, 403);
  assert.equal((await request(ctx.app).get(`/internal/users/${u.id}/adherencia?dias=0`).set(interno)).status, 400);
  assert.equal((await request(ctx.app).get(`/internal/users/${u.id}/adherencia?dias=91`).set(interno)).status, 400);
  const def = await request(ctx.app).get(`/internal/users/${u.id}/adherencia`).set(interno);
  assert.equal(def.body.dias.length, 7);
});
