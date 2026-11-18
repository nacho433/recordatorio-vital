// Decisión de acceso a datos de otro usuario.
// La regla vive en auth (dueño de los vínculos); el gateway la consulta y
// cachea la respuesta unos segundos en Redis para no llamar en cada request.
// Si auth no responde, se deniega (falla cerrado).
const { AppError } = require('@rv/shared');

function createAccessService({ redis, authUrl, internalToken, ttlS, keyPrefix = 'rv:access:' }) {
  async function askAuth(actor, target, need) {
    const url = new URL('/internal/access', authUrl);
    url.search = new URLSearchParams({ actor, target, need }).toString();
    let res;
    try {
      res = await fetch(url, { headers: { 'X-Internal-Token': internalToken }, signal: AbortSignal.timeout(3000) });
    } catch {
      throw new AppError('SERVICE_UNAVAILABLE', 'Servicio no disponible', 503);
    }
    if (!res.ok) throw new AppError('SERVICE_UNAVAILABLE', 'Servicio no disponible', 503);
    const body = await res.json();
    return body.allowed === true;
  }

  // El permiso de ubicación no se cachea (Fase 6U.1): revocarlo tiene que valer
  // al instante, no después del TTL. Son pocas consultas, así que el costo es bajo.
  const SIN_CACHE = new Set(['ubicacion']);

  async function isAllowed(actor, target, need) {
    if (actor === target) return true;
    if (SIN_CACHE.has(need)) return askAuth(actor, target, need);
    const key = `${keyPrefix}${actor}:${target}:${need}`;
    const cached = await redis.get(key);
    if (cached !== null) return cached === '1';
    const allowed = await askAuth(actor, target, need);
    await redis.set(key, allowed ? '1' : '0', 'EX', ttlS);
    return allowed;
  }

  return { isAllowed };
}

module.exports = { createAccessService };
