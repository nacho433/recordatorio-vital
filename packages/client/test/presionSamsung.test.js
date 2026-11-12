import { describe, it, expect } from 'vitest';
import { FUENTE_SAMSUNG, lecturaDesdeSamsung } from '../src/salud/presionSamsung.js';

// Forma real de una medición leída en la prueba del 2026-11-12 (A52 + Galaxy Watch 4)
const PUNTO = {
  uid: 'B9D6D5BB-1BE0-448B-87A4-AF8E389A55B8',
  sistolica: 113.0,
  diastolica: 72.0,
  pulso: 86,
  medido_en: '2026-11-12T17:55:49.739Z',
};

describe('presión automática desde Samsung Health (6R.5)', () => {
  it('convierte la medición en una lectura con el uid estable como id_origen', () => {
    expect(lecturaDesdeSamsung(PUNTO)).toEqual({
      id_origen: 'b9d6d5bb-1be0-448b-87a4-af8e389a55b8',
      fuente: 'samsung_health_monitor',
      sistolica: 113,
      diastolica: 72,
      frecuencia_cardiaca: 86,
      medido_en: '2026-11-12T17:55:49.739Z',
    });
    expect(FUENTE_SAMSUNG).toBe('samsung_health_monitor');
  });

  it('redondea los Float de Samsung al entero en mmHg', () => {
    const l = lecturaDesdeSamsung({ ...PUNTO, sistolica: 120.6, diastolica: 79.4 });
    expect([l.sistolica, l.diastolica]).toEqual([121, 79]);
  });

  it('el pulso es opcional: si falta o no es medible, la presión igual se envía', () => {
    expect(lecturaDesdeSamsung({ ...PUNTO, pulso: null }).frecuencia_cardiaca).toBeNull();
    expect(lecturaDesdeSamsung({ ...PUNTO, pulso: undefined }).frecuencia_cardiaca).toBeNull();
    expect(lecturaDesdeSamsung({ ...PUNTO, pulso: 0 }).frecuencia_cardiaca).toBeNull();
    expect(lecturaDesdeSamsung({ ...PUNTO, pulso: 400 }).frecuencia_cardiaca).toBeNull();
  });

  it.each([
    ['sin uid', { uid: undefined }],
    ['uid que no es un UUID', { uid: 'abc' }],
    ['sin fecha', { medido_en: undefined }],
    ['fecha ilegible', { medido_en: 'ayer' }],
    ['sin sistólica', { sistolica: null }],
    ['sistólica como texto', { sistolica: '113' }],
    ['fuera del rango técnico', { sistolica: 301 }],
    ['diastólica en 0', { diastolica: 0 }],
    ['incoherente (máxima ≤ mínima)', { sistolica: 72, diastolica: 72 }],
  ])('descarta una medición que no se puede enviar tal cual: %s', (_caso, cambio) => {
    expect(lecturaDesdeSamsung({ ...PUNTO, ...cambio })).toBeNull();
  });

  it('descarta lo que no es un objeto', () => {
    expect(lecturaDesdeSamsung(null)).toBeNull();
    expect(lecturaDesdeSamsung('x')).toBeNull();
  });
});
