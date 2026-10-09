// Bus de eventos sobre Redis Streams.
// - Un stream por tipo de evento (rv:events:<tipo>).
// - Cada servicio consume con su propio consumer group: los eventos persisten
//   aunque el consumidor esté caído y se procesan cuando vuelve.
// - Ack solo cuando el handler terminó bien; si falla, el mensaje queda
//   pendiente (el reproceso con XAUTOCLAIM se agrega en la etapa 2.6).
// - Idempotencia: se marca cada id procesado por grupo para no repetir efectos.
const crypto = require('node:crypto');
const { Redis } = require('ioredis');

const STREAM_PREFIX = 'rv:events:';
const MAXLEN = 10000; // tope aproximado de mensajes por stream
const PROCESSED_TTL_S = 7 * 24 * 3600;

const streamKey = (type) => STREAM_PREFIX + type;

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

  // Resuelve cuando los grupos están creados; la lectura sigue en segundo plano
  async function subscribe(group, types, handler, { consumer = `${source}-${process.pid}`, blockMs = 1000 } = {}) {
    const streams = types.map(streamKey);
    for (const s of streams) await ensureGroup(s, group);

    // XREADGROUP con BLOCK necesita una conexión dedicada
    const reader = redis.duplicate();
    readers.push(reader);

    const loop = async () => {
      while (running) {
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

module.exports = { createBus, streamKey, STREAM_PREFIX };
