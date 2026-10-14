import { describe, expect, it } from 'vitest';
import { createSession } from '@rv/client';
import { crearAlmacenamientoDeSesion } from '../almacenamiento';

describe('base del panel', () => {
  it('la sesión compartida de @rv/client funciona sobre sessionStorage', async () => {
    const session = createSession(crearAlmacenamientoDeSesion(window.sessionStorage));
    await session.saveTokens({ accessToken: 'a1', refreshToken: 'r1', user: { id: 'u1', rol: 'cuidador' } });
    expect(window.sessionStorage.getItem('rv.refreshToken')).toBe('r1');
    expect(await session.getStoredUser()).toEqual({ id: 'u1', rol: 'cuidador' });
    expect(session.getAccessToken()).toBe('a1');
    await session.clear();
    expect(window.sessionStorage.length).toBe(0);
  });
});
