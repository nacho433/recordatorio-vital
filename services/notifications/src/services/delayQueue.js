// Cola de escalamientos diferidos en Redis (sorted set con score = vencimiento).
// Sobrevive a reinicios del servicio; tomar un ítem es atómico (ZREM devuelve 1
// solo a quien lo saca), así que dos instancias no lo procesan dos veces.

function createDelayQueue(redis, key = 'rv:notifications:escalations') {
  async function add(item, dueAt) {
    await redis.zadd(key, dueAt.getTime(), JSON.stringify(item));
  }

  async function takeDue(now, limit = 50) {
    const members = await redis.zrangebyscore(key, 0, now.getTime(), 'LIMIT', 0, limit);
    const taken = [];
    for (const m of members) {
      if (await redis.zrem(key, m)) taken.push(JSON.parse(m));
    }
    return taken;
  }

  return { add, takeDue };
}

// Tomas confirmadas recientemente: cancelan escalamientos pendientes de esa toma
function createConfirmedStore(redis, ttlS = 7 * 24 * 3600) {
  const key = (id) => `rv:notifications:confirmada:${id}`;
  return {
    mark: (instanceId) => redis.set(key(instanceId), '1', 'EX', ttlS),
    has: async (instanceId) => (await redis.exists(key(instanceId))) === 1,
  };
}

module.exports = { createDelayQueue, createConfirmedStore };
