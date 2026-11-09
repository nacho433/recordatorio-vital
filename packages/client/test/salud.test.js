import { describe, it, expect, vi } from 'vitest';
import { createEndpoints } from '../src/api/endpoints.js';
import { RANGOS_LECTURA, lecturaManualDesdeFormulario, validarLecturaManual } from '../src/salud/lecturaManual.js';

function fakeApi() {
  const calls = [];
  const rec = (method) => vi.fn(async (path, body) => { calls.push({ method, path, body }); return {}; });
  return { calls, get: rec('GET'), post: rec('POST'), patch: rec('PATCH'), put: rec('PUT'), del: rec('DELETE') };
}

describe('endpoints de salud', () => {
  it('arma las rutas /salud del gateway', async () => {
    const api = fakeApi();
    const e = createEndpoints(api);
    const u = '11111111-1111-1111-1111-111111111111';
    await e.registrarLecturas([{ id_origen: 'a' }]);
    await e.lecturasPresion(u);
    await e.lecturasPresion(u, { desde: '2026-10-01T00:00:00.000Z', hasta: '2026-10-15T00:00:00.000Z' });
    await e.registrarCaida('2026-10-15T10:00:00.000Z');
    await e.registrarCaida('2026-10-15T10:00:00.000Z', { lat: -34.6, lon: -58.4 });
    await e.registrarCaida('2026-10-15T10:00:00.000Z', undefined, { origen: 'automatico' });
    await e.tokenCaidas();
    await e.resolverCaida(u, 'c1');
    await e.caidas(u);
    await e.alertasSalud(u);
    expect(api.calls).toEqual([
      { method: 'POST', path: '/salud/lecturas', body: { lecturas: [{ id_origen: 'a' }] } },
      { method: 'GET', path: `/salud/users/${u}/lecturas`, body: undefined },
      { method: 'GET', path: `/salud/users/${u}/lecturas?desde=2026-10-01T00%3A00%3A00.000Z&hasta=2026-10-15T00%3A00%3A00.000Z`, body: undefined },
      { method: 'POST', path: '/salud/caidas', body: { detectado_en: '2026-10-15T10:00:00.000Z' } },
      { method: 'POST', path: '/salud/caidas', body: { detectado_en: '2026-10-15T10:00:00.000Z', ubicacion: { lat: -34.6, lon: -58.4 } } },
      { method: 'POST', path: '/salud/caidas', body: { detectado_en: '2026-10-15T10:00:00.000Z', origen: 'automatico' } },
      { method: 'POST', path: '/auth/token-caidas', body: {} },
      { method: 'POST', path: `/salud/users/${u}/caidas/c1/resolver`, body: {} },
      { method: 'GET', path: `/salud/users/${u}/caidas`, body: undefined },
      { method: 'GET', path: `/salud/users/${u}/alertas`, body: undefined },
    ]);
  });
});

describe('endpoint del asistente', () => {
  it('manda solo nombre, tomas de hoy y mensajes', async () => {
    const api = fakeApi();
    await createEndpoints(api).asistente({ nombre: 'Rosa', tomas_hoy: [], mensajes: [{ rol: 'persona', texto: 'Hola' }], extra: 'no' });
    expect(api.calls).toEqual([{ method: 'POST', path: '/voice/asistente', body: { nombre: 'Rosa', tomas_hoy: [], mensajes: [{ rol: 'persona', texto: 'Hola' }] } }]);
  });
});

describe('carga manual de presión', () => {
  const ok = { sistolica: '135', diastolica: '85', frecuencia_cardiaca: '' };

  it('una lectura técnicamente válida no tiene errores (el pulso es opcional)', () => {
    expect(validarLecturaManual(ok)).toEqual({});
    expect(validarLecturaManual({ ...ok, frecuencia_cardiaca: '72' })).toEqual({});
    expect(validarLecturaManual({ sistolica: ' 120 ', diastolica: '80' })).toEqual({});
  });

  it('acepta los extremos técnicos y rechaza lo que queda afuera', () => {
    const { sistolica: s, diastolica: d, frecuencia_cardiaca: f } = RANGOS_LECTURA;
    expect(validarLecturaManual({ sistolica: String(s.max), diastolica: String(d.min) })).toEqual({});
    expect(validarLecturaManual({ sistolica: String(s.min - 1), diastolica: '20' })).toHaveProperty('sistolica');
    expect(validarLecturaManual({ sistolica: String(s.max + 1), diastolica: '80' })).toHaveProperty('sistolica');
    expect(validarLecturaManual({ ...ok, diastolica: String(d.max + 1) })).toHaveProperty('diastolica');
    expect(validarLecturaManual({ ...ok, frecuencia_cardiaca: String(f.max + 1) })).toHaveProperty('frecuencia_cardiaca');
  });

  it.each([
    [{ ...ok, sistolica: '' }, 'sistolica'],
    [{ ...ok, sistolica: '13,5' }, 'sistolica'],
    [{ ...ok, diastolica: 'abc' }, 'diastolica'],
    [{ ...ok, frecuencia_cardiaca: '7.2' }, 'frecuencia_cardiaca'],
    [{ ...ok, sistolica: '80', diastolica: '90' }, 'diastolica'], // la máxima no es mayor
  ])('pide revisar el número (%o)', (form, campo) => {
    expect(validarLecturaManual(form)[campo]).toMatch(/^Revisá/);
  });

  it('los mensajes nunca juzgan el valor (regla 7.1)', () => {
    const casos = [{ sistolica: '999', diastolica: '1', frecuencia_cardiaca: '999' }, { sistolica: '80', diastolica: '90' }];
    for (const form of casos) {
      for (const mensaje of Object.values(validarLecturaManual(form))) {
        expect(mensaje).toMatch(/^Revisá/);
        expect(mensaje).not.toMatch(/anormal|alta|baja|peligro|riesgo|normal|médic/i);
      }
    }
  });

  it('arma el cuerpo con el id_origen dado y fuente carga_manual', () => {
    const cuerpo = lecturaManualDesdeFormulario({ ...ok, frecuencia_cardiaca: '72' }, { idOrigen: 'u-1', medidoEn: '2026-11-08T12:00:00.000Z' });
    expect(cuerpo).toEqual({ id_origen: 'u-1', fuente: 'carga_manual', sistolica: 135, diastolica: 85, frecuencia_cardiaca: 72, medido_en: '2026-11-08T12:00:00.000Z' });
    expect(lecturaManualDesdeFormulario(ok, { idOrigen: 'u-1', medidoEn: 'x' }).frecuencia_cardiaca).toBeNull();
  });
});
