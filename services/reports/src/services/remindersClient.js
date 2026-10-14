// Cliente del endpoint interno de reminders. reports no tiene tablas propias ni
// lee esquemas ajenos: pide los datos al servicio dueño (regla 3).
const { AppError } = require('@rv/shared');

function createRemindersClient({ baseUrl, internalToken, fetchImpl = (...a) => fetch(...a) }) {
  async function adherencia(userId, dias) {
    let res;
    try {
      res = await fetchImpl(new URL(`/internal/users/${userId}/adherencia?dias=${dias}`, baseUrl), {
        headers: { 'X-Internal-Token': internalToken },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new AppError('SERVICE_UNAVAILABLE', 'Servicio de recordatorios no disponible', 503);
    }
    if (res.status === 404) throw new AppError('NOT_FOUND', 'Usuario no encontrado', 404);
    if (!res.ok) throw new AppError('SERVICE_UNAVAILABLE', 'Servicio de recordatorios no disponible', 503);
    return res.json();
  }

  return { adherencia };
}

module.exports = { createRemindersClient };
