import { destinoPara } from '../auth/navegacion';

describe('navegación por rol', () => {
  it('lleva a cada rol a su pantalla', () => {
    expect(destinoPara({ status: 'loading' })).toBeNull();
    expect(destinoPara({ status: 'signedOut' })).toBe('/login');
    expect(destinoPara({ status: 'signedIn', user: { rol: 'adulto_mayor' } })).toBe('/hoy');
    expect(destinoPara({ status: 'signedIn', user: { rol: 'cuidador' } })).toBe('/personas');
  });
});
