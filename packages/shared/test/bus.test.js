// Requiere Redis (docker compose levanta uno en localhost:6380)
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createBus, streamKey } = require('../src');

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
