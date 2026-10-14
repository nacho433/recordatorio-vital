import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAuthController } from '../src/auth/authController.js';
import { createSession } from '../src/auth/session.js';
import { ApiError } from '../src/api/client.js';

function memoryStore() {
  const m = new Map();
  return {
    m,
    getItemAsync: async (k) => (m.has(k) ? m.get(k) : null),
    setItemAsync: async (k, v) => { m.set(k, v); },
    deleteItemAsync: async (k) => { m.delete(k); },
  };
}

const USER = { id: 'u1', rol: 'adulto_mayor', nombre_completo: 'Rosa' };
const TOKENS = { accessToken: 'a1', refreshToken: 'r1', user: USER };

function setup(endpointOverrides = {}) {
  const store = memoryStore();
  const session = createSession(store);
  const hooks = { onSignedIn: vi.fn(), beforeSignOut: vi.fn(), afterSignOut: vi.fn() };
  const endpoints = {
    login: vi.fn().mockResolvedValue(TOKENS),
    register: vi.fn().mockResolvedValue(TOKENS),
    logout: vi.fn().mockResolvedValue(null),
    me: vi.fn().mockResolvedValue({ ...USER, nombre_completo: 'Rosa Pérez' }),
    ...endpointOverrides,
  };
  const auth = createAuthController({ endpoints, session, hooks });
  return { auth, store, session, hooks, endpoints };
}

describe('sesión', () => {
  it('login: guarda el refresh token en SecureStore y entra', async () => {
    const { auth, store, hooks, endpoints } = setup();
    await auth.signIn('  Rosa@Test.com ', 'clave');
    expect(endpoints.login).toHaveBeenCalledWith('rosa@test.com', 'clave');
    expect(store.m.get('rv.refreshToken')).toBe('r1');
    expect(auth.getState()).toEqual({ status: 'signedIn', user: USER });
    expect(hooks.onSignedIn).toHaveBeenCalledWith(USER);
  });

  it('login fallido no cambia el estado', async () => {
    const { auth } = setup({ login: vi.fn().mockRejectedValue(new ApiError(401, 'INVALID_CREDENTIALS', 'x')) });
    await auth.restore();
    await expect(auth.signIn('a@b.com', 'mala')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(auth.getState().status).toBe('signedOut');
  });

  it('al abrir la app con sesión guardada entra aunque no haya red', async () => {
    const { auth, store } = setup({ me: vi.fn().mockRejectedValue(new ApiError(0, 'NETWORK', 'sin red')) });
    store.m.set('rv.refreshToken', 'r1');
    store.m.set('rv.user', JSON.stringify(USER));
    await auth.restore();
    await new Promise((r) => setTimeout(r, 0));
    expect(auth.getState()).toEqual({ status: 'signedIn', user: USER });
  });

  it('al abrir la app con red actualiza los datos del usuario', async () => {
    const { auth, store } = setup();
    store.m.set('rv.refreshToken', 'r1');
    store.m.set('rv.user', JSON.stringify(USER));
    await auth.restore();
    await new Promise((r) => setTimeout(r, 0));
    expect(auth.getState().user.nombre_completo).toBe('Rosa Pérez');
  });

  it('sin sesión guardada queda afuera', async () => {
    const { auth } = setup();
    await auth.restore();
    expect(auth.getState().status).toBe('signedOut');
  });

  it('si el servidor rechaza el refresh, se cierra la sesión y se limpian los datos', async () => {
    const { auth, session, store, hooks } = setup();
    await auth.signIn('a@b.com', 'x');
    await session.onExpired();
    expect(auth.getState().status).toBe('signedOut');
    expect(store.m.size).toBe(0);
    expect(hooks.afterSignOut).toHaveBeenCalled();
  });

  it('logout: primero intenta subir lo pendiente, después invalida y limpia', async () => {
    const { auth, store, hooks, endpoints } = setup();
    await auth.signIn('a@b.com', 'x');
    await auth.signOut();
    expect(hooks.beforeSignOut).toHaveBeenCalled();
    expect(endpoints.logout).toHaveBeenCalledWith('r1');
    expect(store.m.size).toBe(0);
    expect(auth.getState().status).toBe('signedOut');
  });

  it('notifica los cambios de estado a los suscriptores', async () => {
    const { auth } = setup();
    const seen = [];
    auth.subscribe((s) => seen.push(s.status));
    await auth.signIn('a@b.com', 'x');
    await auth.signOut();
    expect(seen).toEqual(['signedIn', 'signedOut']);
  });
});
