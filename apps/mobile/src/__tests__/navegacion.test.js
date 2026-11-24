import { accesoAlGrupo, destinoPara } from '../auth/navegacion';

describe('navegación por rol', () => {
  it('lleva a cada rol a su pantalla', () => {
    expect(destinoPara({ status: 'loading' })).toBeNull();
    expect(destinoPara({ status: 'signedOut' })).toBe('/login');
    expect(destinoPara({ status: 'signedIn', user: { rol: 'adulto_mayor' } })).toBe('/hoy');
    expect(destinoPara({ status: 'signedIn', user: { rol: 'cuidador' } })).toBe('/personas');
  });

  // Línea base del A52: abrir la app cerrada desde la alarma en /medir-presion/<id>
  // terminaba en "Hoy" porque el grupo redirigía mientras la sesión se restauraba
  it('mientras la sesión se restaura, el grupo espera (no pierde el destino)', () => {
    expect(accesoAlGrupo({ status: 'loading' }, 'adulto_mayor')).toBe('esperar');
    expect(accesoAlGrupo({ status: 'loading' }, 'cuidador')).toBe('esperar');
  });

  it('entra solo con sesión y el rol del grupo; si no, sale', () => {
    expect(accesoAlGrupo({ status: 'signedIn', user: { rol: 'adulto_mayor' } }, 'adulto_mayor')).toBe('entrar');
    expect(accesoAlGrupo({ status: 'signedIn', user: { rol: 'cuidador' } }, 'adulto_mayor')).toBe('salir');
    expect(accesoAlGrupo({ status: 'signedOut' }, 'cuidador')).toBe('salir');
  });
});
