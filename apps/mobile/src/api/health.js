import { API_URL } from '../config';

// Verifica que el gateway responda. Devuelve { ok, detalle }.
export async function checkGateway(fetchImpl = fetch, timeoutMs = 5000) {
  try {
    const res = await fetchImpl(`${API_URL}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { ok: false, detalle: `El servidor respondió ${res.status}` };
    const body = await res.json();
    return { ok: body.status === 'ok', detalle: `${body.service}: ${body.status}` };
  } catch {
    return { ok: false, detalle: `No se pudo conectar con ${API_URL}` };
  }
}
