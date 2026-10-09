import {
  validarRegistro, normalizarHora, validarMedicamento, fechaHoraLocalAISO, validarCita,
} from '../validaciones';
import { destinoPara } from '../auth/navegacion';

describe('validaciones', () => {
  it('registro: marca nombre, email y contraseña inválidos', () => {
    expect(validarRegistro({ nombre_completo: ' ', email: 'x', password: '123' })).toEqual({
      nombre_completo: expect.any(String), email: expect.any(String), password: expect.any(String),
    });
    expect(validarRegistro({ nombre_completo: 'Rosa', email: 'rosa@test.com', password: 'clave-segura' })).toEqual({});
  });

  it('normaliza horas escritas de distintas formas', () => {
    expect(normalizarHora('8:5')).toBe('08:05');
    expect(normalizarHora('20.30')).toBe('20:30');
    expect(normalizarHora('25:00')).toBeNull();
    expect(normalizarHora('mañana')).toBeNull();
  });

  it('medicamento: exige nombre y horarios válidos', () => {
    expect(validarMedicamento({ nombre: '', horarios: ['8:00'] }).nombre).toBeDefined();
    expect(validarMedicamento({ nombre: 'Enalapril', horarios: ['8:00', 'x'] }).horarios).toBeDefined();
    expect(validarMedicamento({ nombre: 'Enalapril', horarios: ['8:00', '20:00'] })).toEqual({});
  });

  it('cita: arma la fecha-hora local y rechaza fechas imposibles', () => {
    const iso = fechaHoraLocalAISO('2026-10-20', '10:30');
    const d = new Date(iso);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 9, 20, 10, 30]);
    expect(fechaHoraLocalAISO('2026-02-31', '10:00')).toBeNull();
    expect(validarCita({ titulo: 'Clínico', fecha: '2026-10-20', hora: '10:30' })).toEqual({});
    expect(validarCita({ titulo: '', fecha: 'mañana', hora: '' })).toEqual({ titulo: expect.any(String), fecha: expect.any(String) });
  });
});

describe('navegación por rol', () => {
  it('lleva a cada rol a su pantalla', () => {
    expect(destinoPara({ status: 'loading' })).toBeNull();
    expect(destinoPara({ status: 'signedOut' })).toBe('/login');
    expect(destinoPara({ status: 'signedIn', user: { rol: 'adulto_mayor' } })).toBe('/hoy');
    expect(destinoPara({ status: 'signedIn', user: { rol: 'cuidador' } })).toBe('/personas');
  });
});
