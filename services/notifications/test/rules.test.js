// Reglas de escalamiento administradas desde el panel: tabla de la Fase 2.5
// (id, user_id, condicion, demora_minutos, accion), sin columnas nuevas.
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const { EVENTS } = require('@rv/shared');
const { setup, reset, teardown, newUser, createContext, addAdult, logOf, envelope, getPool } = require('./helpers');

before(setup);
beforeEach(reset);
after(teardown);

const ruta = (u) => `/notifications/users/${u.id}/escalation-rules`;

test('listar: reglas propias (vacías al inicio) y las globales del sistema', async () => {
  const ctx = createContext();
  const adulto = addAdult(ctx);
  const res = await request(ctx.app).get(ruta(adulto)).set(adulto.headers);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.propias, []);
  assert.deepEqual(res.body.globales.map((r) => r.condicion).sort(), ['caida_detectada', 'cita_proxima', 'riesgo_adherencia', 'tendencia_pa_riesgo', 'tendencia_pa_riesgo', 'toma_omitida']);
  assert.deepEqual(Object.keys(res.body.globales[0]).sort(), ['accion', 'condicion', 'demora_minutos', 'id', 'user_id']);
});

test('crear, editar y borrar una regla propia, con exactamente las columnas de la tabla', async () => {
  const ctx = createContext();
  const adulto = addAdult(ctx);
  const c = await request(ctx.app).post(ruta(adulto)).set(adulto.headers)
    .send({ condicion: 'toma_omitida', demora_minutos: 30, accion: 'notificar_cuidadores' });
  assert.equal(c.status, 201);
  assert.deepEqual(Object.keys(c.body).sort(), ['accion', 'condicion', 'demora_minutos', 'id', 'user_id']);
  assert.equal(c.body.user_id, adulto.id);

  const e = await request(ctx.app).put(`${ruta(adulto)}/${c.body.id}`).set(adulto.headers)
    .send({ condicion: 'toma_omitida', demora_minutos: 45, accion: 'notificar_usuario' });
  assert.equal(e.status, 200);
  assert.equal(e.body.demora_minutos, 45);

  assert.equal((await request(ctx.app).delete(`${ruta(adulto)}/${c.body.id}`).set(adulto.headers)).status, 204);
  assert.equal((await request(ctx.app).get(ruta(adulto)).set(adulto.headers)).body.propias.length, 0);
});

test('validación: campos extra, demoras fuera de rango y caídas no se aceptan', async () => {
  const ctx = createContext();
  const adulto = addAdult(ctx);
  const enviar = (body) => request(ctx.app).post(ruta(adulto)).set(adulto.headers).send(body);
  assert.equal((await enviar({ condicion: 'toma_omitida', demora_minutos: 10, accion: 'notificar_usuario', prioridad: 'alta' })).status, 400);
  assert.equal((await enviar({ condicion: 'toma_omitida', demora_minutos: -1, accion: 'notificar_usuario' })).status, 400);
  assert.equal((await enviar({ condicion: 'toma_omitida', demora_minutos: 2000, accion: 'notificar_usuario' })).status, 400);
  assert.equal((await enviar({ condicion: 'toma_omitida', demora_minutos: 10, accion: 'llamar_bomberos' })).status, 400);
  // las caídas siempre usan la regla global: aviso inmediato a los cuidadores
  const caida = await enviar({ condicion: 'caida_detectada', demora_minutos: 60, accion: 'notificar_usuario' });
  assert.equal(caida.status, 400);
});

test('las reglas globales no se pueden editar ni borrar por esta vía', async () => {
  const ctx = createContext();
  const adulto = addAdult(ctx);
  const { rows: [global] } = await getPool().query("SELECT id FROM notifications.escalation_rules WHERE user_id IS NULL AND condicion = 'toma_omitida'");
  const e = await request(ctx.app).put(`${ruta(adulto)}/${global.id}`).set(adulto.headers)
    .send({ condicion: 'toma_omitida', demora_minutos: 999, accion: 'notificar_usuario' });
  assert.equal(e.status, 404);
  assert.equal((await request(ctx.app).delete(`${ruta(adulto)}/${global.id}`).set(adulto.headers)).status, 404);
  const { rows: [sigue] } = await getPool().query('SELECT demora_minutos FROM notifications.escalation_rules WHERE id = $1', [global.id]);
  assert.equal(sigue.demora_minutos, 0);
});

test('una regla de otra persona no se modifica desde la ruta de alguien más', async () => {
  const ctx = createContext();
  const a1 = addAdult(ctx);
  const a2 = addAdult(ctx);
  const c = await request(ctx.app).post(ruta(a1)).set(a1.headers).send({ condicion: 'cita_proxima', demora_minutos: 0, accion: 'notificar_cuidadores' });
  const res = await request(ctx.app).delete(`${ruta(a2)}/${c.body.id}`).set(a2.headers);
  assert.equal(res.status, 404);
});

test('solo se configuran reglas para adultos mayores', async () => {
  const ctx = createContext();
  const cuidador = newUser('cuidador');
  ctx.users.set(cuidador.id, { id: cuidador.id, rol: 'cuidador', nombre_completo: 'Juan', zona_horaria: 'UTC', cuidadores: [] });
  const res = await request(ctx.app).post(ruta(cuidador)).set(cuidador.headers)
    .send({ condicion: 'toma_omitida', demora_minutos: 0, accion: 'notificar_usuario' });
  assert.equal(res.status, 400);
});

test('una regla creada desde el panel cambia el escalamiento real', async () => {
  const ctx = createContext();
  const c = newUser('cuidador');
  const adulto = addAdult(ctx, { cuidadores: [c] });
  // primero avisar al propio adulto; a los cuidadores, 30 min después
  await request(ctx.app).post(ruta(adulto)).set(adulto.headers).send({ condicion: 'toma_omitida', demora_minutos: 0, accion: 'notificar_usuario' });
  await request(ctx.app).post(ruta(adulto)).set(adulto.headers).send({ condicion: 'toma_omitida', demora_minutos: 30, accion: 'notificar_cuidadores' });

  await ctx.escalation.handleEvent(envelope(EVENTS.TOMA_OMITIDA, {
    instance_id: crypto.randomUUID(), user_id: adulto.id, programado_para: '2026-10-10T11:00:00Z',
  }));
  assert.equal((await logOf(adulto.id)).length, 1);
  assert.equal((await logOf(c.id)).length, 0);
  ctx.clock.current = new Date('2026-10-10T12:31:00Z');
  await ctx.escalation.runDue();
  assert.equal((await logOf(c.id))[0].nivel_escalamiento, 2);
});
