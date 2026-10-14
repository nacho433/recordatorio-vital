// Cliente HTTP del gateway.
// - Agrega el access token (JWT) a cada pedido autenticado.
// - Si el servidor responde 401, renueva la sesión con el refresh token y
//   reintenta una vez. Si varios pedidos fallan a la vez, se hace un solo refresh.
// - Si el refresh es rechazado, la sesión venció: se avisa con onExpired.
// - Sin conexión no se cierra la sesión: se lanza un ApiError NETWORK y la app
//   sigue funcionando con los datos locales (offline-first).

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isNetwork() { return this.code === 'NETWORK'; }
  // Errores que no se arreglan reintentando (datos inválidos, recurso inexistente, conflicto)
  get isPermanent() { return this.status >= 400 && this.status < 500 && ![401, 408, 429].includes(this.status); }
}

export function createApiClient({ baseUrl, session, fetchImpl = (...a) => fetch(...a), timeoutMs = 10000 }) {
  let refreshing = null;

  async function rawFetch(path, { method = 'GET', body, token } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    let res;
    try {
      res = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new ApiError(0, 'NETWORK', 'Sin conexión con el servidor');
    }
    if (res.status === 204) return null;
    let data = null;
    try {
      data = await res.json();
    } catch {
      // respuesta sin cuerpo JSON
    }
    if (!res.ok) {
      const err = data?.error || {};
      throw new ApiError(res.status, err.code || 'HTTP_ERROR', err.message || `Error ${res.status}`, err.details);
    }
    return data;
  }

  async function doRefresh() {
    const refreshToken = await session.getRefreshToken();
    if (!refreshToken) throw new ApiError(401, 'SESSION_EXPIRED', 'La sesión venció');
    try {
      const tokens = await rawFetch('/auth/refresh', { method: 'POST', body: { refreshToken } });
      await session.saveTokens(tokens);
      return tokens.accessToken;
    } catch (err) {
      if (err.isNetwork) throw err;
      await session.onExpired();
      throw new ApiError(401, 'SESSION_EXPIRED', 'La sesión venció');
    }
  }

  function refreshOnce() {
    if (!refreshing) refreshing = doRefresh().finally(() => { refreshing = null; });
    return refreshing;
  }

  async function request(path, { method = 'GET', body, auth = true } = {}) {
    if (!auth) return rawFetch(path, { method, body });
    let token = session.getAccessToken();
    if (!token) token = await refreshOnce();
    try {
      return await rawFetch(path, { method, body, token });
    } catch (err) {
      if (err.status !== 401) throw err;
      const fresh = await refreshOnce();
      return rawFetch(path, { method, body, token: fresh });
    }
  }

  return {
    request,
    get: (path) => request(path),
    post: (path, body) => request(path, { method: 'POST', body: body ?? {} }),
    patch: (path, body) => request(path, { method: 'PATCH', body }),
    put: (path, body) => request(path, { method: 'PUT', body }),
    del: (path) => request(path, { method: 'DELETE' }),
    publicPost: (path, body) => request(path, { method: 'POST', body, auth: false }),
  };
}
