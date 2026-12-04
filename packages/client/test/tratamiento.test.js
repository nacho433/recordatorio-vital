import { describe, expect, it } from 'vitest';
import {
  diasDeDuracion, validarDuracion, fechaFinDeDuracion, fechaLarga, fechasDeTratamiento, periodoDeTratamiento,
  MAX_DURACION_DIAS,
} from '../src/index.js';

describe('duración de un tratamiento (Fase 5c)', () => {
  it('D1: cuenta el día de inicio (2 semanas desde el viernes 4 → jueves 17)', () => {
    expect(fechaFinDeDuracion('2026-12-04', 2, 'semanas')).toBe('2026-12-17');
    expect(fechaFinDeDuracion('2026-12-04', '10', 'dias')).toBe('2026-12-13');
    expect(fechaFinDeDuracion('2026-12-04', 1, 'dias')).toBe('2026-12-04');
    expect(fechaFinDeDuracion('2026-12-04', 1, 'semanas')).toBe('2026-12-10');
  });

  it('cruza meses, años y años bisiestos', () => {
    expect(fechaFinDeDuracion('2026-12-25', 2, 'semanas')).toBe('2027-01-07');
    expect(fechaFinDeDuracion('2028-02-25', 7, 'dias')).toBe('2028-03-02');
    expect(fechaFinDeDuracion('2027-02-25', 7, 'dias')).toBe('2027-03-03');
  });

  it('cantidades válidas e inválidas', () => {
    expect(diasDeDuracion('3', 'semanas')).toBe(21);
    expect(diasDeDuracion(' 14 ', 'dias')).toBe(14);
    expect(diasDeDuracion(MAX_DURACION_DIAS, 'dias')).toBe(MAX_DURACION_DIAS);
    for (const [c, u] of [['0', 'dias'], ['-2', 'dias'], ['1.5', 'semanas'], ['abc', 'dias'], ['', 'dias'],
      ['2', 'meses'], [MAX_DURACION_DIAS + 1, 'dias'], ['53', 'semanas']]) {
      expect(diasDeDuracion(c, u)).toBeNull();
    }
    expect(fechaFinDeDuracion('2026-02-30', 2, 'dias')).toBeNull();
  });

  it('valida con mensajes que no juzgan la duración', () => {
    expect(validarDuracion({ cantidad: '', unidad: 'dias' })).toBe('¿Por cuántos días o semanas?');
    expect(validarDuracion({ cantidad: '2', unidad: '' })).toBe('Elegí días o semanas.');
    expect(validarDuracion({ cantidad: '0', unidad: 'dias' })).toMatch(/^Revisá el número/);
    expect(validarDuracion({ cantidad: '2', unidad: 'semanas' })).toBeNull();
  });

  it('fecha larga para leer o mostrar', () => {
    const ahora = new Date(2026, 11, 4, 10, 0);
    expect(fechaLarga('2026-12-17', ahora)).toBe('jueves 17 de diciembre');
    expect(fechaLarga('2027-01-07', ahora)).toBe('jueves 7 de enero de 2027');
    expect(fechaLarga('x', ahora)).toBe('');
  });

  it('D3/D4: sin fecha de fin no manda fechas; temporal empieza hoy (aunque ya pasó la hora)', () => {
    const ahora = new Date(2026, 11, 4, 23, 30);
    expect(fechasDeTratamiento({ temporal: false, cantidad: '2', unidad: 'semanas' }, ahora)).toEqual({});
    expect(fechasDeTratamiento({ temporal: true, cantidad: '2', unidad: 'semanas' }, ahora))
      .toEqual({ fecha_inicio: '2026-12-04', fecha_fin: '2026-12-17' });
    expect(fechasDeTratamiento({ temporal: true, cantidad: '', unidad: 'dias' }, ahora)).toEqual({});
  });

  it('período para la lista: texto, terminado y por empezar', () => {
    const ahora = new Date(2026, 11, 18, 9, 0);
    expect(periodoDeTratamiento({ fecha_inicio: '2026-12-04', fecha_fin: '2026-12-17' }, ahora))
      .toEqual({ texto: 'Del 4/12 al 17/12', terminado: true, porEmpezar: false });
    expect(periodoDeTratamiento({ fecha_inicio: '2026-12-04', fecha_fin: '2026-12-18' }, ahora).terminado).toBe(false);
    expect(periodoDeTratamiento({ fecha_inicio: null, fecha_fin: '2026-12-20' }, ahora).texto).toBe('Hasta el 20/12');
    expect(periodoDeTratamiento({ fecha_inicio: '2026-12-20', fecha_fin: null }, ahora))
      .toEqual({ texto: 'Desde el 20/12', terminado: false, porEmpezar: true });
    expect(periodoDeTratamiento({}, ahora)).toEqual({ texto: '', terminado: false, porEmpezar: false });
  });
});
