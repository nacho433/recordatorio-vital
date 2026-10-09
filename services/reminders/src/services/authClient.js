// Cliente del endpoint interno de auth. reminders no tiene la zona horaria del
// usuario (vive en auth.users): la pide por ID y la cachea unos minutos.
const { AppError } = require('@rv/shared');

function createAuthClient({ baseUrl, internalToken, ttlMs = 10 * 60 * 1000 }) {
  const cache = new Map();

  async function getUser(userId) {
    const hit = cache.get(userId);
    if (hit && hit.expires > Date.now()) return hit.value;
    let res;
    try {
      res = await fetch(new URL(`/internal/users/${userId}`, baseUrl), {
        headers: { 'X-Internal-Token': internalToken },
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      throw new AppError('SERVICE_UNAVAILABLE', 'Servicio de usuarios no disponible', 503);
    }
    if (res.status === 404) throw new AppError('NOT_FOUND', 'Usuario no encontrado', 404);
    if (!res.ok) throw new AppError('SERVICE_UNAVAILABLE', 'Servicio de usuarios no disponible', 503);
    const value = await res.json();
    cache.set(userId, { value, expires: Date.now() + ttlMs });
    return value;
  }

  return { getUser };
}

module.exports = { createAuthClient };
