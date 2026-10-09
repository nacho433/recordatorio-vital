// Requiere Redis (docker compose levanta uno en localhost:6380)
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createBus, streamKey, deadKey } = require('../src');

const REDIS_URL = process.env.TEST_REDIS_URL || 'redis://localhost:6380';
const silent = { error() {} };
const bus = createBus({ redisUrl: REDIS_URL, source: 'test', logger: silent });

// Tipo de evento único por corrida para no mezclar con otros datos
const TYPE = `test.evento_${crypto.randomUUID()}`;

after(async () => {
  await bus.redis.del(streamKey(TYPE));
  await bus.close();
});

function waitFor(cond, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (cond()) return resolve();
      if (Date.now() - start > timeoutMs) return reject(new Error('timeout'));
      setTimeout(tick, 20);
    };
    tick();
  });
}

test('ida y vuelta: publico, consumo con el sobre completo y queda ackeado', async () => {
  const received = [];
  await bus.subscribe('grupo-a', [TYPE], async (env) => { received.push(env); }, { blockMs: 100 });

  const sent = await bus.publish(TYPE, { user_id: 'u1' });
  await waitFor(() => received.length === 1);

  const [env] = received;
  assert.equal(env.id, sent.id);
  assert.equal(env.type, TYPE);
  assert.equal(env.source, 'test');
  assert.deepEqual(env.payload, { user_id: 'u1' });
  assert.ok(!Number.isNaN(Date.parse(env.occurredAt)));

  // El ack ocurre después del handler: esperamos a que no queden pendientes
  const deadline = Date.now() + 3000;
  let pending;
  do {
    pending = (await bus.redis.xpending(streamKey(TYPE), 'grupo-a'))[0];
    if (pending) await new Promise((r) => setTimeout(r, 20));
  } while (pending && Date.now() < deadline);
  assert.equal(pending, 0);
});

test('idempotencia: un mismo id entregado dos veces se procesa una sola vez', async () => {
  const TYPE2 = `${TYPE}_dup`;
  const seen = [];
  await bus.subscribe('grupo-dup', [TYPE2], async (env) => { seen.push(env.id); }, { blockMs: 100 });
  const env = { id: crypto.randomUUID(), type: TYPE2, occurredAt: new Date().toISOString(), source: 'test', payload: {} };
  await bus.redis.xadd(streamKey(TYPE2), '*', 'data', JSON.stringify(env));
  await bus.redis.xadd(streamKey(TYPE2), '*', 'data', JSON.stringify(env));
  await new Promise((r) => setTimeout(r, 400));
  assert.deepEqual(seen, [env.id]);
  await bus.redis.del(streamKey(TYPE2));
});

test('si el handler falla, el mensaje queda pendiente (sin ack)', async () => {
  let calls = 0;
  await bus.subscribe('grupo-b', [TYPE], async () => { calls += 1; throw new Error('falla'); }, { blockMs: 100 });
  await bus.publish(TYPE, { x: 1 });
  // grupo-b se creó desde el inicio del stream: recibe también el evento del test anterior
  await waitFor(() => calls >= 2);
  await new Promise((r) => setTimeout(r, 50));
  const pending = await bus.redis.xpending(streamKey(TYPE), 'grupo-b');
  assert.equal(pending[0], 2);
});

// --- Reproceso de pendientes (etapa 2.6) ---
const FAST = { blockMs: 50, claimIntervalMs: 100, minIdleMs: 100 };

test('reproceso: un handler que falla dos veces termina procesando el evento', async () => {
  const T = `${TYPE}_retry`;
  let calls = 0;
  const done = [];
  await bus.subscribe('grupo-retry', [T], async (env) => {
    calls += 1;
    if (calls < 3) throw new Error('falla transitoria');
    done.push(env.id);
  }, { ...FAST, maxDeliveries: 5 });
  const sent = await bus.publish(T, {});
  await waitFor(() => done.length === 1, 5000);
  assert.deepEqual(done, [sent.id]);
  assert.equal(calls, 3);
  const deadline = Date.now() + 2000;
  let pending;
  do {
    pending = (await bus.redis.xpending(streamKey(T), 'grupo-retry'))[0];
  } while (pending && Date.now() < deadline);
  assert.equal(pending, 0);
  await bus.redis.del(streamKey(T));
});

test('reproceso: un evento que siempre falla va al stream de descarte', async () => {
  const T = `${TYPE}_poison`;
  let calls = 0;
  await bus.subscribe('grupo-poison', [T], async () => { calls += 1; throw new Error('siempre falla'); },
    { ...FAST, maxDeliveries: 3 });
  const sent = await bus.publish(T, { x: 1 });
  let dead = [];
  const deadline = Date.now() + 5000;
  while (!dead.length && Date.now() < deadline) {
    dead = await bus.redis.xrange(deadKey(T), '-', '+');
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(dead.length, 1);
  const fields = dead[0][1];
  assert.equal(JSON.parse(fields[fields.indexOf('data') + 1]).id, sent.id);
  assert.equal(fields[fields.indexOf('group') + 1], 'grupo-poison');
  assert.equal(calls, 3);
  assert.equal((await bus.redis.xpending(streamKey(T), 'grupo-poison'))[0], 0);
  await bus.redis.del(streamKey(T), deadKey(T));
});

test('reproceso: lo que quedó tomado por un consumidor caído lo procesa otro', async () => {
  const T = `${TYPE}_crash`;
  await bus.redis.xgroup('CREATE', streamKey(T), 'grupo-crash', '0', 'MKSTREAM');
  const sent = await bus.publish(T, {});
  // un consumidor "muerto" lee el mensaje y nunca hace ack
  await bus.redis.xreadgroup('GROUP', 'grupo-crash', 'muerto', 'COUNT', 1, 'STREAMS', streamKey(T), '>');

  const done = [];
  await bus.subscribe('grupo-crash', [T], async (env) => { done.push(env.id); }, { ...FAST, consumer: 'vivo' });
  await waitFor(() => done.length === 1, 5000);
  assert.deepEqual(done, [sent.id]);
  await bus.redis.del(streamKey(T));
});
