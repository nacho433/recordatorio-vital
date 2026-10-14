import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createApiClient, ApiError } from '../src/api/client.js';

const res = (status, body) => ({ ok: status < 400, status, json: async () => body });

function fakeSession({ access = 'access-1', refresh = 'refresh-1' } = {}) {
  const s = {
    access,
    refresh,
    expired: 0,
    getAccessToken: () => s.access,
    getRefreshToken: async () => s.refresh,
    saveTokens: async ({ accessToken, refreshToken }) => { s.access = accessToken; s.refresh = refreshToken; },
    onExpired: async () => { s.expired += 1; s.access = null; s.refresh = null; },
  };
  return s;
}

// fetch falso que responde según la ruta y el token recibido
function fakeFetch(handler) {
  const calls = [];
  const fn = vi.fn(async (url, opts) => {
    const path = url.replace('http://api', '');
    const token = opts.headers.Authorization?.replace('Bearer ', '');
    calls.push({ path, token, method: opts.method, body: opts.body && JSON.parse(opts.body) });
    return handler({ path, token, body: opts.body && JSON.parse(opts.body) });
  });
  fn.calls = calls;
  return fn;
}

describe('cliente API', () => {
  it('agrega el JWT a los pedidos autenticados', async () => {
    const fetchImpl = fakeFetch(() => res(200, { ok: true }));
    const api = createApiClient({ baseUrl: 'http://api', session: fakeSession(), fetchImpl });
    await api.get('/users/me');
    expect(fetchImpl.calls[0].token).toBe('access-1');
  });

  it('ante un 401 renueva la sesión y reintenta una vez', async () => {
    const session = fakeSession({ access: 'vencido' });
    const fetchImpl = fakeFetch(({ path, token }) => {
      if (path === '/auth/refresh') return res(200, { accessToken: 'access-2', refreshToken: 'refresh-2' });
      return token === 'access-2' ? res(200, { id: 'u1' }) : res(401, { error: { code: 'UNAUTHORIZED' } });
    });
    const api = createApiClient({ baseUrl: 'http://api', session, fetchImpl });

    await expect(api.get('/users/me')).resolves.toEqual({ id: 'u1' });
    expect(session.refresh).toBe('refresh-2'); // rotación guardada
    expect(fetchImpl.calls.map((c) => c.path)).toEqual(['/users/me', '/auth/refresh', '/users/me']);
  });

  it('varios pedidos con token vencido disparan un solo refresh', async () => {
    const session = fakeSession({ access: 'vencido' });
    const fetchImpl = fakeFetch(({ path, token }) => {
      if (path === '/auth/refresh') return res(200, { accessToken: 'access-2', refreshToken: 'refresh-2' });
      return token === 'access-2' ? res(200, {}) : res(401, {});
    });
    const api = createApiClient({ baseUrl: 'http://api', session, fetchImpl });
    await Promise.all([api.get('/a'), api.get('/b'), api.get('/c')]);
    expect(fetchImpl.calls.filter((c) => c.path === '/auth/refresh')).toHaveLength(1);
  });

  it('si el refresh es rechazado, la sesión vence', async () => {
    const session = fakeSession({ access: 'vencido' });
    const fetchImpl = fakeFetch(({ path }) => (path === '/auth/refresh' ? res(401, {}) : res(401, {})));
    const api = createApiClient({ baseUrl: 'http://api', session, fetchImpl });
    await expect(api.get('/users/me')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(session.expired).toBe(1);
  });

  it('sin conexión lanza NETWORK y no cierra la sesión', async () => {
    const session = fakeSession({ access: null });
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Network request failed'));
    const api = createApiClient({ baseUrl: 'http://api', session, fetchImpl });
    const err = await api.get('/users/me').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.isNetwork).toBe(true);
    expect(session.expired).toBe(0);
  });

  it('traduce los errores del backend y clasifica los permanentes', async () => {
    const fetchImpl = fakeFetch(() => res(409, { error: { code: 'CONFLICT', message: 'Ya existe' } }));
    const api = createApiClient({ baseUrl: 'http://api', session: fakeSession(), fetchImpl });
    const err = await api.post('/x', {}).catch((e) => e);
    expect(err).toMatchObject({ status: 409, code: 'CONFLICT', message: 'Ya existe' });
    expect(err.isPermanent).toBe(true);
    expect(new ApiError(503, 'X', 'x').isPermanent).toBe(false);
    expect(new ApiError(429, 'X', 'x').isPermanent).toBe(false);
  });

  it('los pedidos públicos no llevan token', async () => {
    const fetchImpl = fakeFetch(() => res(200, {}));
    const api = createApiClient({ baseUrl: 'http://api', session: fakeSession(), fetchImpl });
    await api.publicPost('/auth/login', { email: 'a', password: 'b' });
    expect(fetchImpl.calls[0].token).toBeUndefined();
  });
});
