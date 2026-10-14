import { describe, expect, it, vi } from 'vitest';
import { createSession } from '@rv/client';
import { crearAlmacenamientoDeSesion } from '../almacenamiento';
import { verificarGateway } from '../App';

describe('base del panel', () => {
  it('la sesión compartida de @rv/client funciona sobre sessionStorage', async () => {
    const store = crearAlmacenamientoDeSesion(window.sessionStorage);
    const session = createSession(store);
    await session.saveTokens({ accessToken: 'a1', refreshToken: 'r1', user: { id: 'u1', rol: 'cuidador' } });
    expect(window.sessionStorage.getItem('rv.refreshToken')).toBe('r1');
    expect(await session.getStoredUser()).toEqual({ id: 'u1', rol: 'cuidador' });
    expect(session.getAccessToken()).toBe('a1');
    await session.clear();
    expect(window.sessionStorage.length).toBe(0);
  });

  it('verifica el gateway', async () => {
    const ok = vi.fn().mockResolvedValue({ json: async () => ({ service: 'gateway', status: 'ok' }) });
    expect(await verificarGateway(ok)).toBe('Conectado (gateway)');
    const caido = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    expect(await verificarGateway(caido)).toMatch(/No se pudo conectar/);
  });
});
