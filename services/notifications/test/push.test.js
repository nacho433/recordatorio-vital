const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const { EVENTS } = require('@rv/shared');
const { createFcmPushProvider, createStubPushProvider, createPushProviderFromEnv } = require('../src/services/pushProvider');
const { setup, reset, teardown, newUser, createContext, addAdult, addToken, envelope, getPool, silent } = require('./helpers');

before(setup);
beforeEach(reset);
after(teardown);

// Doble de firebase-admin/messaging
function fakeMessaging(resultados) {
  const calls = [];
  return {
    calls,
    async sendEachForMulticast(msg) {
      calls.push(msg);
      const responses = msg.tokens.map((t) => resultados[t] ?? { success: true });
      const successCount = responses.filter((r) => r.success).length;
      return { responses, successCount, failureCount: responses.length - successCount };
    },
  };
}

const tokens = (...ts) => ts.map((push_token) => ({ plataforma: 'android', push_token }));

// --- Proveedor FCM ---

test('fcm: arma el mensaje con título, cuerpo, data en texto y canal según prioridad', async () => {
  const messaging = fakeMessaging({});
  const fcm = createFcmPushProvider({ messaging, logger: silent });
  const res = await fcm.send({
    tokens: tokens('t1'), titulo: 'Posible caída detectada', cuerpo: 'x', prioridad: 'maxima',
    data: { notification_id: 'n1', condicion: 'caida_detectada', instance_id: null },
  });
  assert.deepEqual(res, { estado_entrega: 'enviado', tokensInvalidos: [] });
  const [msg] = messaging.calls;
  assert.deepEqual(msg.notification, { title: 'Posible caída detectada', body: 'x' });
  assert.deepEqual(msg.data, { notification_id: 'n1', condicion: 'caida_detectada' });
  assert.equal(msg.android.priority, 'high');
  assert.equal(msg.android.notification.channelId, 'emergencias');
});

test('fcm: detecta tokens inválidos y marca fallido si ninguno llegó', async () => {
  const fcm = createFcmPushProvider({
    logger: silent,
    messaging: fakeMessaging({
      viejo: { success: false, error: { code: 'messaging/registration-token-not-registered' } },
      raro: { success: false, error: { code: 'messaging/internal-error' } },
    }),
  });
  const res = await fcm.send({ tokens: tokens('viejo', 'raro'), titulo: 't', cuerpo: 'c', prioridad: 'alta' });
  assert.deepEqual(res, { estado_entrega: 'fallido', tokensInvalidos: ['viejo'] });
});

test('fcm: sin dispositivos no llama a FCM', async () => {
  const messaging = fakeMessaging({});
  const res = await createFcmPushProvider({ messaging, logger: silent }).send({ tokens: [], titulo: 't', cuerpo: 'c' });
  assert.equal(res.estado_entrega, 'fallido');
  assert.equal(messaging.calls.length, 0);
});

test('por defecto se usa el stub (desarrollo y tests)', () => {
  assert.equal(createPushProviderFromEnv({}, silent).name, 'stub');
  assert.equal(createStubPushProvider({ logger: silent }).name, 'stub');
});

// --- Integración con el escalamiento ---

test('el push lleva el id del aviso registrado y los tokens rechazados se desactivan', async () => {
  const ctx = createContext();
  const c = newUser('cuidador');
  const adulto = addAdult(ctx, { cuidadores: [c] });
  await addToken(c.id, 'token-bueno-123456');
  await addToken(c.id, 'token-viejo-123456');

  const enviados = [];
  ctx.escalation = require('../src/services/escalationService').createEscalationService({
    ...escalationDeps(ctx),
    pushProvider: {
      async send(msg) {
        enviados.push(msg);
        return { estado_entrega: 'enviado', tokensInvalidos: ['token-viejo-123456'] };
      },
    },
  });

  const instance_id = crypto.randomUUID();
  await ctx.escalation.handleEvent(envelope(EVENTS.TOMA_OMITIDA, {
    instance_id, user_id: adulto.id, programado_para: '2026-10-10T11:00:00Z',
  }));

  const { rows: [log] } = await getPool().query('SELECT id FROM notifications.notification_log WHERE destinatario_id = $1', [c.id]);
  assert.equal(enviados[0].data.notification_id, log.id);
  assert.equal(enviados[0].data.adulto_id, adulto.id);
  assert.equal(enviados[0].data.instance_id, instance_id);

  const { rows } = await getPool().query('SELECT push_token, activo FROM notifications.device_tokens ORDER BY push_token');
  assert.deepEqual(rows, [{ push_token: 'token-bueno-123456', activo: true }, { push_token: 'token-viejo-123456', activo: false }]);
});

// --- Acuse de recibo ---

test('ack: el destinatario marca el aviso como entregado; nadie más puede', async () => {
  const ctx = createContext();
  const c = newUser('cuidador');
  const adulto = addAdult(ctx, { cuidadores: [c] });
  await addToken(c.id);
  await ctx.escalation.handleEvent(envelope(EVENTS.TOMA_OMITIDA, {
    instance_id: crypto.randomUUID(), user_id: adulto.id, programado_para: '2026-10-10T11:00:00Z',
  }));
  const { rows: [log] } = await getPool().query('SELECT id FROM notifications.notification_log WHERE destinatario_id = $1', [c.id]);

  const otro = newUser('cuidador');
  assert.equal((await request(ctx.app).post(`/notifications/log/${log.id}/ack`).set(otro.headers)).status, 404);

  const r1 = await request(ctx.app).post(`/notifications/log/${log.id}/ack`).set(c.headers);
  assert.equal(r1.status, 200);
  assert.equal(r1.body.estado_entrega, 'entregado');
  const r2 = await request(ctx.app).post(`/notifications/log/${log.id}/ack`).set(c.headers);
  assert.equal(r2.status, 200);
});

// Dependencias del contexto de test (reutiliza las del helper)
function escalationDeps(ctx) {
  const { createDelayQueue, createConfirmedStore } = require('../src/services/delayQueue');
  const { Redis } = require('ioredis');
  const redis = new Redis(require('./helpers').TEST_REDIS_URL);
  after(() => redis.quit());
  return {
    authClient: { getUser: async (id) => ctx.users.get(id) },
    bus: { publish: async () => {} },
    now: () => new Date('2026-10-10T12:00:00Z'),
    logger: silent,
    delayQueue: createDelayQueue(redis),
    confirmed: createConfirmedStore(redis),
  };
}
