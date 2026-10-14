import { describe, it, expect, vi, beforeEach } from 'vitest';
import { aFilaLocal, tituloDe, rangoDelDia, puedeConfirmarse } from '../src/feed/mapeo.js';

const toma = {
  id: 'i1', tipo_origen: 'medicacion', origen_id: 'm1', programado_para: '2026-10-10T11:00:00.000Z',
  estado: 'pendiente', confirmado_en: null, canal_confirmacion: null,
  detalle: { nombre: 'Enalapril', dosis: '10 mg', instrucciones: null },
};
const cita = {
  id: 'i2', tipo_origen: 'cita', origen_id: 'a1', programado_para: '2026-10-10T16:00:00.000Z', estado: 'pendiente',
  detalle: { titulo: 'Cardiólogo', fecha_hora: '2026-10-11T16:00:00.000Z' },
};

describe('mapeo del feed a feed_cache', () => {
  it('arma el título de una toma con nombre y dosis', () => {
    expect(tituloDe(toma)).toBe('Enalapril 10 mg');
    expect(tituloDe({ ...toma, detalle: { nombre: 'Aspirina', dosis: null } })).toBe('Aspirina');
  });

  it('el título de una cita incluye cuándo es la cita', () => {
    expect(tituloDe(cita)).toMatch(/^Cardiólogo — /);
  });

  it('convierte al formato de la tabla local, con fechas en UTC', () => {
    const fila = aFilaLocal({ ...toma, programado_para: '2026-10-10T08:00:00-03:00' }, 'u1', '2026-10-10T10:00:00.000Z');
    expect(fila).toEqual({
      id: 'i1', user_id: 'u1', tipo_origen: 'medicacion', origen_id: 'm1', titulo: 'Enalapril 10 mg',
      programado_para: '2026-10-10T11:00:00.000Z', estado: 'pendiente', canal_confirmacion: null,
      confirmado_en: null, sincronizado_en: '2026-10-10T10:00:00.000Z',
    });
  });

  it('solo las tomas no confirmadas se pueden confirmar (incluidas las omitidas)', () => {
    expect(puedeConfirmarse({ tipo_origen: 'medicacion', estado: 'pendiente' })).toBe(true);
    expect(puedeConfirmarse({ tipo_origen: 'medicacion', estado: 'omitido' })).toBe(true);
    expect(puedeConfirmarse({ tipo_origen: 'medicacion', estado: 'confirmado' })).toBe(false);
    expect(puedeConfirmarse({ tipo_origen: 'cita', estado: 'pendiente' })).toBe(false);
  });

  it('el día local va de 00:00 a 24:00', () => {
    const { desde, hasta } = rangoDelDia(new Date(2026, 9, 10, 15, 30));
    expect(new Date(desde)).toEqual(new Date(2026, 9, 10, 0, 0));
    expect(new Date(hasta)).toEqual(new Date(2026, 9, 11, 0, 0));
  });
});
