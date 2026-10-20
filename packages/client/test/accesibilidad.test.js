import { describe, expect, it, vi } from 'vitest';
import { NIVELES, NIVELES_ORDEN, esNivel, nivelDePerfil, nivelSiguiente, perfilDeNivel } from '../src/accesibilidad/niveles.js';
import { createEndpoints } from '../src/api/endpoints.js';

describe('niveles de accesibilidad (Fase 8)', () => {
  it('son exactamente los tres niveles discretos de la regla 7.6, en orden', () => {
    expect(NIVELES_ORDEN).toEqual(['estandar', 'asistido', 'maximo']);
    expect(Object.keys(NIVELES).sort()).toEqual([...NIVELES_ORDEN].sort());
  });

  it('tienen los valores aprobados en el plan', () => {
    const tabla = NIVELES_ORDEN.map((n) => {
      const v = NIVELES[n];
      return [n, v.escala_fuente, v.nivel_contraste, v.densidad, v.toque_minimo, v.espaciado];
    });
    expect(tabla).toEqual([
      ['estandar', 1.0, 'normal', 'normal', 56, 16],
      ['asistido', 1.25, 'alto', 'amplia', 64, 20],
      ['maximo', 1.5, 'alto', 'amplia', 72, 24],
    ]);
  });

  it('usan solo el vocabulario cerrado que acepta auth', () => {
    for (const v of Object.values(NIVELES)) {
      expect(['normal', 'alto']).toContain(v.nivel_contraste);
      expect(['normal', 'amplia']).toContain(v.densidad);
      expect(v.escala_fuente).toBeGreaterThanOrEqual(0.8); // rango de auth: 0,8 a 3
      expect(v.escala_fuente).toBeLessThanOrEqual(3);
    }
  });

  it('cada nivel ayuda más que el anterior: nunca menos letra, toque ni espacio', () => {
    for (let i = 1; i < NIVELES_ORDEN.length; i++) {
      const antes = NIVELES[NIVELES_ORDEN[i - 1]];
      const ahora = NIVELES[NIVELES_ORDEN[i]];
      expect(ahora.escala_fuente).toBeGreaterThan(antes.escala_fuente);
      expect(ahora.toque_minimo).toBeGreaterThan(antes.toque_minimo);
      expect(ahora.espaciado).toBeGreaterThan(antes.espaciado);
    }
  });

  it('perfilDeNivel arma exactamente las columnas de auth.accessibility_profiles', () => {
    expect(perfilDeNivel('asistido', { ajusteManual: true })).toEqual({
      nivel_soporte: 'asistido', escala_fuente: 1.25, nivel_contraste: 'alto', densidad: 'amplia', ajuste_manual: true,
    });
    expect(perfilDeNivel('estandar').ajuste_manual).toBe(false);
    expect(() => perfilDeNivel('ultra')).toThrow();
  });

  it('nivelDePerfil tolera perfiles desconocidos o vacíos', () => {
    expect(nivelDePerfil({ nivel_soporte: 'maximo' })).toBe('maximo');
    expect(nivelDePerfil({ nivel_soporte: 'ultra' })).toBe('estandar');
    expect(nivelDePerfil(null)).toBe('estandar');
    expect(esNivel('asistido')).toBe(true);
  });

  it('el motor solo sugiere subir: nivelSiguiente nunca baja', () => {
    expect(nivelSiguiente('estandar')).toBe('asistido');
    expect(nivelSiguiente('asistido')).toBe('maximo');
    expect(nivelSiguiente('maximo')).toBeNull();
    expect(nivelSiguiente('otro')).toBeNull();
  });

  it('endpoints del perfil propio', async () => {
    const api = { get: vi.fn(async () => ({})), put: vi.fn(async () => ({})), post: vi.fn(), patch: vi.fn(), del: vi.fn() };
    const e = createEndpoints(api);
    await e.perfilAccesibilidad();
    await e.guardarPerfilAccesibilidad(perfilDeNivel('maximo'));
    expect(api.get).toHaveBeenCalledWith('/accessibility-profile');
    expect(api.put).toHaveBeenCalledWith('/accessibility-profile', perfilDeNivel('maximo'));
  });
});
