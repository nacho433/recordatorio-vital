// Bus de eventos sobre Redis Streams.
// - Un stream por tipo de evento (rv:events:<tipo>).
// - Cada servicio consume con su propio consumer group: los eventos persisten
//   aunque el consumidor esté caído y se procesan cuando vuelve.
// - Ack solo cuando el handler terminó bien; si falla, el mensaje queda pendiente.
// - Reproceso: periódicamente se reclaman (XPENDING + XCLAIM) los pendientes que
//   llevan un tiempo sin ack (handler que falló o consumidor caído). Se usa
//   XCLAIM y no XAUTOCLAIM porque hace falta el número de entregas.
// - Tras maxDeliveries intentos, el mensaje va a un stream de descarte
//   (rv:dead:<tipo>) para que un evento "venenoso" no se reintente para siempre.
// - Idempotencia: se marca cada id procesado por grupo para no repetir efectos.
const crypto = require('node:crypto');
const { Redis } = require('ioredis');

const STREAM_PREFIX = 'rv:events:';
const DEAD_PREFIX = 'rv:dead:';
const MAXLEN = 10000; // tope aproximado de mensajes por stream
const PROCESSED_TTL_S = 7 * 24 * 3600;

const streamKey = (type) => STREAM_PREFIX + type;
const deadKey = (type) => DEAD_PREFIX + type;

function createBus({ redisUrl = process.env.REDIS_URL, source, logger = console } = {}) {
  if (!redisUrl) throw new Error('REDIS_URL no configurado');
  if (!source) throw new Error('source (nombre del servicio) es obligatorio');

  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 3 });
  const readers = [];
  const loops = [];
  let running = true;

  async function publish(type, payload) {
    const envelope = {
      id: crypto.randomUUID(),
      type,
      occurredAt: new Date().toISOString(),
      source,
      payload,
    };
    await redis.xadd(streamKey(type), 'MAXLEN', '~', MAXLEN, '*', 'data', JSON.stringify(envelope));
    return envelope;
  }

  async function ensureGroup(stream, group) {
    try {
      await redis.xgroup('CREATE', stream, group, '0', 'MKSTREAM');
    } catch (err) {
      if (!String(err.message).includes('BUSYGROUP')) throw err;
    }
  }

  async function handleMessage(group, stream, msgId, fields, handler) {
    let envelope;
    try {
      envelope = JSON.parse(fields[fields.indexOf('data') + 1]);
    } catch {
      logger.error(`[bus] mensaje ilegible ${stream} ${msgId}, se descarta`);
      await redis.xack(stream, group, msgId);
      return;
    }
    const processedKey = `rv:processed:${group}:${envelope.id}`;
    try {
      if (!(await redis.exists(processedKey))) {
        await handler(envelope);
        await redis.set(processedKey, '1', 'EX', PROCESSED_TTL_S);
      }
      await redis.xack(stream, group, msgId);
    } catch (err) {
      // Sin ack: queda pendiente para reproceso
      logger.error(`[bus] fallo procesando ${envelope.type} (${envelope.id}):`, err.message);
    }
  }

  // Pendientes con más de minIdleMs sin ack: se descartan si agotaron los
  // intentos o se reclaman para este consumidor y se reprocesan
  async function reclaim(group, stream, consumer, handler, { minIdleMs, maxDeliveries }) {
    const pending = await redis.xpending(stream, group, 'IDLE', minIdleMs, '-', '+', 50);
    for (const [msgId, , , deliveries] of pending) {
      if (deliveries >= maxDeliveries) {
        const [entry] = await redis.xrange(stream, msgId, msgId);
        if (entry) {
          await redis.xadd(deadKey(stream.slice(STREAM_PREFIX.length)), 'MAXLEN', '~', MAXLEN, '*',
            ...entry[1], 'group', group, 'deliveries', String(deliveries));
        }
        await redis.xack(stream, group, msgId);
        logger.error(`[bus] ${stream} ${msgId} descartado tras ${deliveries} intentos (${group})`);
        continue;
      }
      const claimed = await redis.xclaim(stream, group, consumer, minIdleMs, msgId);
      for (const [id, fields] of claimed) {
        if (fields) await handleMessage(group, stream, id, fields, handler);
      }
    }
  }

  // Resuelve cuando los grupos están creados; la lectura sigue en segundo plano
  async function subscribe(group, types, handler, {
    consumer = `${source}-${process.pid}`,
    blockMs = 1000,
    claimIntervalMs = 15000,
    minIdleMs = 30000,
    maxDeliveries = 5,
  } = {}) {
    const streams = types.map(streamKey);
    for (const s of streams) await ensureGroup(s, group);

    // XREADGROUP con BLOCK necesita una conexión dedicada
    const reader = redis.duplicate();
    readers.push(reader);
    let lastClaim = Date.now();

    const loop = async () => {
      while (running) {
        if (Date.now() - lastClaim >= claimIntervalMs) {
          lastClaim = Date.now();
          for (const s of streams) {
            try {
              await reclaim(group, s, consumer, handler, { minIdleMs, maxDeliveries });
            } catch (err) {
              if (running) logger.error(`[bus] error reclamando pendientes (${group}):`, err.message);
            }
          }
        }
        let res;
        try {
          res = await reader.xreadgroup(
            'GROUP', group, consumer, 'COUNT', 10, 'BLOCK', blockMs,
            'STREAMS', ...streams, ...streams.map(() => '>'),
          );
        } catch (err) {
          if (!running) return;
          logger.error(`[bus] error leyendo (${group}):`, err.message);
          await new Promise((r) => setTimeout(r, 1000));
          continue;
        }
        if (!res) continue;
        for (const [stream, entries] of res) {
          for (const [msgId, fields] of entries) {
            await handleMessage(group, stream, msgId, fields, handler);
          }
        }
      }
    };
    loops.push(loop());
  }

  async function close() {
    running = false;
    await Promise.all(loops);
    await Promise.all(readers.map((r) => r.quit().catch(() => r.disconnect())));
    await redis.quit().catch(() => redis.disconnect());
  }

  return { publish, subscribe, close, redis };
}

module.exports = { createBus, streamKey, deadKey, STREAM_PREFIX };
