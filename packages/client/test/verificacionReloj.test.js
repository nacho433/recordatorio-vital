import { describe, it, expect, vi } from 'vitest';
import { createEndpoints } from '../src/api/endpoints.js';
import {
  AVISO_RELOJ, AVISO_RELOJ_PANEL, AVISO_VERIFICACION, PARAMETROS_VERIFICACION, verificarLecturaReloj,
} from '../src/salud/verificacionReloj.js';

const REF = { sistolica: 125, diastolica: 80 }; // mediana de 30 días de sus lecturas de brazo

describe('verificarLecturaReloj: calidad del dato, nunca salud (regla 7.1)', () => {
  it('parámetros documentados: 25/15 de lejanía y diferencial entre 20 y 100', () => {
    expect(PARAMETROS_VERIFICACION).toEqual({ lejaniaSistolica: 25, lejaniaDiastolica: 15, diferencialMin: 20, diferencialMax: 100 });
  });

  it('(a) lejanía de la propia referencia: bordes exactos en la sistólica', () => {
    expect(verificarLecturaReloj({ sistolica: 149, diastolica: 80 }, REF)).toBe(false); // 24
    expect(verificarLecturaReloj({ sistolica: 150, diastolica: 80 }, REF)).toBe(true); // 25
    expect(verificarLecturaReloj({ sistolica: 101, diastolica: 66 }, REF)).toBe(false); // −24
    expect(verificarLecturaReloj({ sistolica: 100, diastolica: 66 }, REF)).toBe(true); // −25: en las dos direcciones
  });

  it('(a) lejanía de la propia referencia: bordes exactos en la diastólica', () => {
    expect(verificarLecturaReloj({ sistolica: 125, diastolica: 94 }, REF)).toBe(false); // 14
    expect(verificarLecturaReloj({ sistolica: 125, diastolica: 95 }, REF)).toBe(true); // 15
    expect(verificarLecturaReloj({ sistolica: 125, diastolica: 65 }, REF)).toBe(true); // −15
  });

  it('(b) diferencial dudosa: bordes exactos, aun cerca de la referencia', () => {
    expect(verificarLecturaReloj({ sistolica: 100, diastolica: 80 }, null)).toBe(false); // 20
    expect(verificarLecturaReloj({ sistolica: 99, diastolica: 80 }, null)).toBe(true); // 19
    expect(verificarLecturaReloj({ sistolica: 170, diastolica: 70 }, null)).toBe(false); // 100
    expect(verificarLecturaReloj({ sistolica: 171, diastolica: 70 }, null)).toBe(true); // 101
    expect(verificarLecturaReloj({ sistolica: 124, diastolica: 109 }, { sistolica: 125, diastolica: 100 })).toBe(true);
  });

  it('(c) sin referencia: solo el criterio (b), nunca un umbral fijo de presión', () => {
    // valores que con referencia serían llamativos, sin referencia no lo son
    expect(verificarLecturaReloj({ sistolica: 190, diastolica: 110 }, null)).toBe(false);
    expect(verificarLecturaReloj({ sistolica: 90, diastolica: 55 }, undefined)).toBe(false);
    expect(verificarLecturaReloj({ sistolica: 190, diastolica: 110 }, { sistolica: null, diastolica: null })).toBe(false);
    expect(verificarLecturaReloj({ sistolica: 190, diastolica: 110 }, REF)).toBe(true);
  });

  it('los parámetros son ajustables (por ejemplo, para diferenciales anchas en adultos mayores)', () => {
    const ancho = { ...PARAMETROS_VERIFICACION, diferencialMax: 120 };
    expect(verificarLecturaReloj({ sistolica: 185, diastolica: 75 }, null)).toBe(true);
    expect(verificarLecturaReloj({ sistolica: 185, diastolica: 75 }, null, ancho)).toBe(false);
  });

  it('una lectura incompleta no se verifica', () => {
    expect(verificarLecturaReloj(null, REF)).toBe(false);
    expect(verificarLecturaReloj({ sistolica: 120 }, REF)).toBe(false);
  });

  it('los textos no muestran números ni juzgan el valor, y la referencia es el tensiómetro de brazo', () => {
    for (const texto of [AVISO_RELOJ, AVISO_RELOJ_PANEL, AVISO_VERIFICACION]) {
      expect(texto).toMatch(/tensiómetro de brazo/);
      expect(texto).not.toMatch(/\d|alta|baja|peligros|riesgo|hipertens|normal|muñeca/i);
    }
  });

  it('endpoint de la referencia', async () => {
    const get = vi.fn(async () => ({}));
    await createEndpoints({ get, post: vi.fn(), patch: vi.fn(), put: vi.fn(), del: vi.fn() }).referenciaPresion('u1');
    expect(get).toHaveBeenCalledWith('/salud/users/u1/referencia-presion');
  });
});
