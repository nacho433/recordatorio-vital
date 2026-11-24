const { test, before, beforeEach, after } = require('node:test');
const messages = require('../src/services/messages');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const { EVENTS, createBus } = require('@rv/shared');
const {
  setup, reset, teardown, newUser, createContext, addAdult, addToken, logOf, envelope, getPool, TEST_REDIS_URL, silent,
} = require('./helpers');
const { startSubscriber } = require('../src/events/subscriber');

let ctx;
before(setup);
beforeEach(async () => {
  await reset();
  ctx = createContext();
});
after(teardown);

const omitida = (adulto, instance_id = crypto.randomUUID()) => envelope(EVENTS.TOMA_OMITIDA, {
  instance_id, user_id: adulto.id, medication_id: crypto.randomUUID(), programado_para: '2026-10-10T11:00:00Z',
});

// --- API de dispositivos ---

test('device-tokens: registra, lista sin exponer el token, reasigna y desactiva', async () => {
  const u = newUser();
  assert.equal((await request(ctx.app).get('/notifications/device-tokens')).status, 401);

  const reg = await request(ctx.app).post('/notifications/device-tokens').set(u.headers)
    .send({ plataforma: 'android', push_token: 'token-del-telefono-123' });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.push_token, undefined);

  // el mismo teléfono pasa a otra persona: se reasigna, no se duplica
  const otro = newUser();
  await request(ctx.app).post('/notifications/device-tokens').set(otro.headers)
    .send({ plataforma: 'android', push_token: 'token-del-telefono-123' });
  assert.equal((await request(ctx.app).get('/notifications/device-tokens').set(u.headers)).body.length, 0);
  const mios = await request(ctx.app).get('/notifications/device-tokens').set(otro.headers);
  assert.equal(mios.body.length, 1);

  // solo el dueño puede desactivarlo
  assert.equal((await request(ctx.app).delete(`/notifications/device-tokens/${mios.body[0].id}`).set(u.headers)).status, 404);
  assert.equal((await request(ctx.app).delete(`/notifications/device-tokens/${mios.body[0].id}`).set(otro.headers)).status, 204);
});

test('device-tokens: valida la entrada', async () => {
  const u = newUser();
  const res = await request(ctx.app).post('/notifications/device-tokens').set(u.headers)
    .send({ plataforma: 'symbian', push_token: 'x' });
  assert.equal(res.status, 400);
});

// --- Reacción a eventos ---

test('toma omitida: avisa a cada cuidador, registra el envío y publica notifications.enviada', async () => {
  const c1 = newUser('cuidador');
  const c2 = newUser('cuidador'); // sin dispositivos registrados
  const adulto = addAdult(ctx, { cuidadores: [c1, c2] });
  await addToken(c1.id);
  const ev = omitida(adulto);

  await ctx.escalation.handleEvent(ev);

  const l1 = await logOf(c1.id);
  assert.deepEqual(l1, [{
    reminder_instance_id: ev.payload.instance_id, destinatario_id: c1.id, canal: 'push',
    nivel_escalamiento: 1, estado_entrega: 'enviado',
  }]);
  assert.equal((await logOf(c2.id))[0].estado_entrega, 'fallido');
  assert.equal((await logOf(adulto.id)).length, 0);

  assert.equal(ctx.sends[0].prioridad, 'alta');
  assert.equal(ctx.sends[0].cuerpo, 'Rosa Pérez no confirmó la toma de las 08:00.');
  // el título y el texto también viajan en los datos (app cerrada: Android solo entrega los datos)
  assert.equal(ctx.sends[0].data.titulo, ctx.sends[0].titulo);
  assert.equal(ctx.sends[0].data.cuerpo, ctx.sends[0].cuerpo);
  const enviados = ctx.published.filter((p) => p.type === EVENTS.NOTIFICACION_ENVIADA);
  assert.equal(enviados.length, 2);
  assert.equal(enviados[0].payload.condicion, 'toma_omitida');
});

test('reproceso del mismo evento: no duplica avisos', async () => {
  const c = newUser('cuidador');
  const adulto = addAdult(ctx, { cuidadores: [c] });
  const ev = omitida(adulto);
  await ctx.escalation.handleEvent(ev);
  await ctx.escalation.handleEvent(ev);
  assert.equal((await logOf(c.id)).length, 1);
});

test('escalamiento con demora: primero el adulto; los cuidadores solo si sigue sin confirmar', async () => {
  const c = newUser('cuidador');
  const adulto = addAdult(ctx, { cuidadores: [c] });
  await getPool().query(
    `INSERT INTO notifications.escalation_rules (user_id, condicion, demora_minutos, accion) VALUES
       ($1, 'toma_omitida', 0, 'notificar_usuario'), ($1, 'toma_omitida', 30, 'notificar_cuidadores')`,
    [adulto.id],
  );
  await ctx.escalation.handleEvent(omitida(adulto));

  // nivel 1 inmediato: al propio adulto (las reglas propias reemplazan a la global)
  assert.equal((await logOf(adulto.id))[0].nivel_escalamiento, 1);
  assert.equal((await logOf(c.id)).length, 0);

  ctx.clock.current = new Date('2026-10-10T12:10:00Z');
  assert.equal(await ctx.escalation.runDue(), 0);

  ctx.clock.current = new Date('2026-10-10T12:31:00Z');
  assert.equal(await ctx.escalation.runDue(), 1);
  const lc = await logOf(c.id);
  assert.equal(lc.length, 1);
  assert.equal(lc[0].nivel_escalamiento, 2);
});

test('escalamiento con demora: una confirmación tardía lo cancela', async () => {
  const c = newUser('cuidador');
  const adulto = addAdult(ctx, { cuidadores: [c] });
  await getPool().query(
    `INSERT INTO notifications.escalation_rules (user_id, condicion, demora_minutos, accion)
     VALUES ($1, 'toma_omitida', 30, 'notificar_cuidadores')`,
    [adulto.id],
  );
  const ev = omitida(adulto);
  await ctx.escalation.handleEvent(ev);
  await ctx.escalation.handleEvent(envelope(EVENTS.TOMA_CONFIRMADA, { instance_id: ev.payload.instance_id, user_id: adulto.id }));

  ctx.clock.current = new Date('2026-10-10T12:31:00Z');
  await ctx.escalation.runDue();
  assert.equal((await logOf(c.id)).length, 0);
});

test('cita próxima: a la persona no le llega push (ya tiene el aviso local en el teléfono)', async () => {
  const adulto = addAdult(ctx);
  await addToken(adulto.id);
  await ctx.escalation.handleEvent(envelope(EVENTS.CITA_PROXIMA, {
    instance_id: crypto.randomUUID(), user_id: adulto.id, appointment_id: crypto.randomUUID(),
    titulo: 'Cardiólogo', categoria: 'consulta', lugar: 'Hospital Italiano',
    fecha_hora: '2026-10-11T15:00:00Z', anticipacion_horas: 24, anticipacion_minutos: 1440,
  }));
  assert.equal((await logOf(adulto.id)).length, 0);
  assert.equal(ctx.sends.length, 0);
});

test('cita próxima: el texto dice minutos para el aviso de 30, no "1 h"', () => {
  const usuario = { id: 'u', nombre_completo: 'Rosa', zona_horaria: 'America/Argentina/Buenos_Aires' };
  const base = { titulo: 'Cardiólogo', lugar: null, fecha_hora: '2026-10-11T15:00:00Z' };
  assert.equal(messages.build('cita_proxima', { ...base, anticipacion_horas: 1, anticipacion_minutos: 30 }, usuario).cuerpo, 'Cardiólogo en 30 minutos (12:00).');
  assert.equal(messages.build('cita_proxima', { ...base, anticipacion_horas: 24 }, usuario).cuerpo, 'Cardiólogo en 24 h (12:00).');
});

test('caída: máxima prioridad a todos los cuidadores, sin instancia de recordatorio', async () => {
  const c1 = newUser('cuidador');
  const c2 = newUser('cuidador');
  const adulto = addAdult(ctx, { cuidadores: [c1, c2] });
  await ctx.escalation.handleEvent(envelope(EVENTS.CAIDA_DETECTADA, { user_id: adulto.id, detectado_en: '2026-10-10T12:00:00Z' }));

  for (const c of [c1, c2]) {
    const [entry] = await logOf(c.id);
    assert.equal(entry.reminder_instance_id, null);
  }
  assert.ok(ctx.sends.every((s) => s.prioridad === 'maxima'));
  assert.match(ctx.sends[0].cuerpo, /posible caída de Rosa Pérez/);
});

test('si auth no responde, el handler falla para que el bus reintente', async () => {
  const adulto = addAdult(ctx, { cuidadores: [newUser('cuidador')] });
  ctx.auth.down = true;
  await assert.rejects(() => ctx.escalation.handleEvent(omitida(adulto)));
});

test('log: lista los avisos recibidos por un usuario', async () => {
  const c = newUser('cuidador');
  const adulto = addAdult(ctx, { cuidadores: [c] });
  await ctx.escalation.handleEvent(omitida(adulto));
  const res = await request(ctx.app).get(`/notifications/users/${c.id}/log`).set(c.headers)
    .query({ from: '2026-10-01T00:00:00Z', to: '2026-10-31T00:00:00Z' });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
});

// --- Integración con el bus real ---

test('integración: un evento publicado en el bus termina como fila en notification_log', async () => {
  const c = newUser('cuidador');
  const adulto = addAdult(ctx, { cuidadores: [c] });
  const bus = createBus({ redisUrl: TEST_REDIS_URL, source: 'test', logger: silent });
  const stop = await startSubscriber({ bus, escalation: ctx.escalation, logger: silent });
  try {
    await bus.publish(EVENTS.TOMA_OMITIDA, omitida(adulto).payload);
    const deadline = Date.now() + 5000;
    let rows = [];
    while (!rows.length && Date.now() < deadline) {
      rows = await logOf(c.id);
      if (!rows.length) await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(rows.length, 1);
  } finally {
    stop();
    await bus.close();
  }
});

// --- Fase 7.4: alerta proactiva (prediction.riesgo_adherencia) ---

const riesgo = (adulto, instance_id = crypto.randomUUID()) => envelope(EVENTS.RIESGO_ADHERENCIA, {
  instance_id, user_id: adulto.id, objetivo_en: '2026-10-10T13:00:00Z', medicamento: 'Enalapril',
});

test('alerta proactiva: recordatorio amable solo a la persona, con nivel 0 (aviso previo)', async () => {
  const c1 = newUser('cuidador');
  const adulto = addAdult(ctx, { cuidadores: [c1] });
  await addToken(adulto.id);
  await ctx.escalation.handleEvent(riesgo(adulto));

  const [entry] = await logOf(adulto.id);
  assert.equal(entry.nivel_escalamiento, 0);
  assert.deepEqual(await logOf(c1.id), []); // los acompañantes no reciben la alerta proactiva
  assert.equal(ctx.sends[0].titulo, 'En un rato te toca');
  assert.equal(ctx.sends[0].cuerpo, 'En un rato te toca tu Enalapril (a las 10:00).');
  assert.equal(ctx.sends[0].prioridad, 'normal');
  // nunca habla de riesgo ni de probabilidad (regla 7.1)
  assert.doesNotMatch(`${ctx.sends[0].titulo} ${ctx.sends[0].cuerpo}`, /riesgo|probab|olvid/i);
});

test('alerta proactiva: si la toma ya se confirmó, no se avisa', async () => {
  const adulto = addAdult(ctx);
  const instance_id = crypto.randomUUID();
  await ctx.escalation.handleEvent(envelope(EVENTS.TOMA_CONFIRMADA, { instance_id, user_id: adulto.id }));
  await ctx.escalation.handleEvent(riesgo(adulto, instance_id));
  assert.deepEqual(await logOf(adulto.id), []);
});

test('alerta proactiva: no silencia un aviso posterior de toma omitida para la misma persona', async () => {
  const adulto = addAdult(ctx);
  // regla propia: la toma omitida también le avisa a la persona (nivel 1)
  await getPool().query(
    `INSERT INTO notifications.escalation_rules (user_id, condicion, demora_minutos, accion)
     VALUES ($1, 'toma_omitida', 0, 'notificar_usuario')`, [adulto.id],
  );
  const instance_id = crypto.randomUUID();
  await ctx.escalation.handleEvent(riesgo(adulto, instance_id));
  await ctx.escalation.handleEvent(omitida(adulto, instance_id));
  const niveles = (await logOf(adulto.id)).map((e) => e.nivel_escalamiento).sort();
  assert.deepEqual(niveles, [0, 1]); // el previo (0) y el de omisión (1): no se deduplican entre sí
});

// --- Fase 7.5: tendencia de presión (health.tendencia_pa_riesgo) ---

test('tendencia de presión: avisa a la persona y a sus acompañantes, sin valores y sugiriendo el médico', async () => {
  const c1 = newUser('cuidador');
  const adulto = addAdult(ctx, { cuidadores: [c1] });
  await ctx.escalation.handleEvent(envelope(EVENTS.TENDENCIA_PA_RIESGO, {
    user_id: adulto.id, nivel_riesgo: 'medio', ventana_inicio: '2026-10-13T12:00:00.000Z', ventana_fin: '2026-10-20T12:00:00.000Z',
  }));
  const [propio] = await logOf(adulto.id);
  const [delCuidador] = await logOf(c1.id);
  assert.equal(propio.nivel_escalamiento, 1);
  assert.equal(delCuidador.nivel_escalamiento, 2);
  assert.equal(propio.reminder_instance_id, null);
  assert.equal(ctx.sends[0].titulo, 'Cambio en las mediciones de presión');
  assert.equal(ctx.sends[0].cuerpo, 'Notamos un cambio en las mediciones de presión de Rosa Pérez de los últimos días. Conviene comentarlo con su médico.');
  // neutro: ni valores, ni dirección, ni diagnóstico (regla 7.1)
  for (const s of ctx.sends) assert.doesNotMatch(`${s.titulo} ${s.cuerpo}`, /\d|mmHg|alta|baja|hipert|hipot|riesgo/i);
});
