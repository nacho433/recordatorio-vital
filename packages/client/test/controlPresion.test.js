import { describe, it, expect, vi } from 'vitest';
import { createEndpoints } from '../src/api/endpoints.js';
import { tituloDe, puedeConfirmarse } from '../src/feed/mapeo.js';
import { resumenDelDia } from '../src/feed/resumen.js';
import {
  VENTANA_MEDICION, lecturaCumpleControl, controlQueCumple, conRegistro, estadoDeMedicion, controlDesdeFormulario, formularioDeControl,
  describirControl,
} from '../src/salud/controlPresion.js';

const PROGRAMADO = '2026-11-14T20:00:00.000Z'; // 17:00 en Buenos Aires
const min = (m) => new Date(Date.parse(PROGRAMADO) + m * 60000).toISOString();

describe('ventana del control de presión (A1)', () => {
  it('de 60 min antes a 4 h después, por el medido_en de la lectura', () => {
    expect(VENTANA_MEDICION).toEqual({ antesMin: 60, despuesMin: 240 });
    expect(lecturaCumpleControl(min(-60), PROGRAMADO)).toBe(true);
    expect(lecturaCumpleControl(min(0), PROGRAMADO)).toBe(true);
    expect(lecturaCumpleControl(min(240), PROGRAMADO)).toBe(true);
    expect(lecturaCumpleControl(min(-61), PROGRAMADO)).toBe(false);
    expect(lecturaCumpleControl(min(241), PROGRAMADO)).toBe(false);
    expect(lecturaCumpleControl('x', PROGRAMADO)).toBe(false);
  });
});

describe('qué control cumple una lectura (B1)', () => {
  const c = (id, hora, estado = 'pendiente') => ({ id, programado_para: `2026-11-14T${hora}:00.000Z`, estado });

  it('el más cercano a la lectura, entre los que la contienen en su ventana', () => {
    const controles = [c('a', '20:00'), c('b', '21:00')];
    expect(controlQueCumple('2026-11-14T20:10:00.000Z', controles).id).toBe('a');
    expect(controlQueCumple('2026-11-14T20:50:00.000Z', controles).id).toBe('b');
  });

  it('a la misma distancia de dos, el programado más temprano (determinista)', () => {
    expect(controlQueCumple('2026-11-14T20:30:00.000Z', [c('b', '21:00'), c('a', '20:00')]).id).toBe('a');
    expect(controlQueCumple('2026-11-14T20:30:00.000Z', [c('a', '20:00'), c('b', '21:00')]).id).toBe('a');
  });

  it('una medición cuenta una sola vez: no cumple uno ya cumplido, cumple el siguiente', () => {
    expect(controlQueCumple('2026-11-14T20:10:00.000Z', [c('a', '20:00', 'confirmado'), c('b', '21:00')]).id).toBe('b');
  });

  it('puede cumplir un control ya omitido (lectura tardía dentro de su ventana)', () => {
    expect(controlQueCumple('2026-11-14T23:30:00.000Z', [c('a', '20:00', 'omitido')]).id).toBe('a');
  });

  it('fuera de toda ventana no cumple ninguno', () => {
    expect(controlQueCumple('2026-11-14T18:30:00.000Z', [c('a', '20:00')])).toBeNull();
    expect(controlQueCumple('2026-11-15T00:01:00.000Z', [c('a', '20:00')])).toBeNull();
    expect(controlQueCumple('2026-11-14T20:00:00.000Z', [])).toBeNull();
  });
});

describe('cómo se cumplió (A3)', () => {
  it('automatico es con registro; toque y voz, autorreporte sin registro', () => {
    expect(conRegistro({ estado: 'confirmado', canal_confirmacion: 'automatico' })).toBe(true);
    expect(conRegistro({ estado: 'confirmado', canal_confirmacion: 'toque' })).toBe(false);
    expect(estadoDeMedicion({ estado: 'confirmado', canal_confirmacion: 'automatico' })).toBe('Se midió (con registro)');
    expect(estadoDeMedicion({ estado: 'confirmado', canal_confirmacion: 'voz' })).toBe('Dijo que se midió (sin registro)');
    expect(estadoDeMedicion({ estado: 'omitido' })).toBe('No se midió');
    expect(estadoDeMedicion({ estado: 'pendiente' })).toBe('Pendiente');
  });
});

describe('formulario del control', () => {
  const base = { hora: '17:00', fecha_inicio: '2026-11-14' };

  it('cada N días y días de la semana arman el cuerpo exacto de reminders', () => {
    expect(controlDesdeFormulario({ ...base, frecuencia_tipo: 'cada_n_dias', cada_n_dias: ' 2 ' }).datos)
      .toEqual({ hora: '17:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 2, fecha_inicio: '2026-11-14' });
    expect(controlDesdeFormulario({ ...base, hora: '7.5', frecuencia_tipo: 'dias_semana', dias_semana: [4, 1, 4] }).datos)
      .toEqual({ hora: '07:05', frecuencia_tipo: 'dias_semana', dias_semana: [1, 4], fecha_inicio: '2026-11-14' });
  });

  it('sin frecuencia elegida no avanza: el sistema no la sugiere (regla 7.1)', () => {
    const { errores, datos } = controlDesdeFormulario(base);
    expect(datos).toBeNull();
    expect(errores.frecuencia_tipo).toBe('Elegí la frecuencia que indicó el médico.');
    // un formulario nuevo arranca vacío, sin una frecuencia por defecto
    expect(formularioDeControl(null)).toEqual({ hora: '', frecuencia_tipo: '', cada_n_dias: '', dias_semana: [], fecha_inicio: '' });
  });

  it.each([
    [{ frecuencia_tipo: 'cada_n_dias', cada_n_dias: '0' }, 'cada_n_dias'],
    [{ frecuencia_tipo: 'cada_n_dias', cada_n_dias: 'dos' }, 'cada_n_dias'],
    [{ frecuencia_tipo: 'dias_semana', dias_semana: [] }, 'dias_semana'],
    [{ frecuencia_tipo: 'cada_n_dias', cada_n_dias: '1', hora: '25:00' }, 'hora'],
    [{ frecuencia_tipo: 'cada_n_dias', cada_n_dias: '1', fecha_inicio: '' }, 'fecha_inicio'],
  ])('rechaza %o en el campo %s', (cambio, campo) => {
    expect(controlDesdeFormulario({ ...base, ...cambio }).errores[campo]).toBeTruthy();
  });

  it('describe la frecuencia en lenguaje simple', () => {
    expect(describirControl({ hora: '17:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 1 })).toBe('Todos los días a las 17:00');
    expect(describirControl({ hora: '17:00', frecuencia_tipo: 'cada_n_dias', cada_n_dias: 2 })).toBe('Cada 2 días a las 17:00');
    expect(describirControl({ hora: '09:30', frecuencia_tipo: 'dias_semana', dias_semana: [1, 4] })).toBe('Lunes y jueves a las 09:30');
    expect(describirControl({ hora: '09:30', frecuencia_tipo: 'dias_semana', dias_semana: [0, 1, 2, 3, 4, 5, 6] })).toBe('Todos los días a las 09:30');
  });
});

describe('feed y endpoints', () => {
  it('el control se titula "Tomarte la presión" y no cuenta como toma', () => {
    const fila = { tipo_origen: 'medicion_presion', estado: 'pendiente', programado_para: PROGRAMADO, detalle: { hora: '17:00' } };
    expect(tituloDe(fila)).toBe('Tomarte la presión');
    expect(puedeConfirmarse(fila)).toBe(false); // "Ya la tomé" es solo para remedios
    expect(resumenDelDia([fila], new Date('2026-11-14T12:00:00Z')).total).toBe(0);
  });

  it('arma las rutas de controles de presión', async () => {
    const calls = [];
    const rec = (method) => vi.fn(async (path, body) => { calls.push([method, path, body]); return {}; });
    const e = createEndpoints({ get: rec('GET'), post: rec('POST'), patch: rec('PATCH'), put: rec('PUT'), del: rec('DELETE') });
    await e.controlesPresion('u1');
    await e.controlesPresion('u1', { incluirInactivos: true });
    await e.crearControlPresion('u1', { hora: '17:00' });
    await e.actualizarControlPresion('u1', 'c1', { hora: '18:00' });
    await e.desactivarControlPresion('u1', 'c1');
    await e.confirm('u1', 'i1', { canal: 'automatico', confirmado_en: PROGRAMADO });
    expect(calls).toEqual([
      ['GET', '/reminders/users/u1/controles-presion', undefined],
      ['GET', '/reminders/users/u1/controles-presion?incluirInactivos=true', undefined],
      ['POST', '/reminders/users/u1/controles-presion', { hora: '17:00' }],
      ['PATCH', '/reminders/users/u1/controles-presion/c1', { hora: '18:00' }],
      ['DELETE', '/reminders/users/u1/controles-presion/c1', undefined],
      ['POST', '/reminders/users/u1/instances/i1/confirm', { canal: 'automatico', confirmado_en: PROGRAMADO }],
    ]);
  });
});
