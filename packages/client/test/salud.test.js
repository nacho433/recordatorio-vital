import { describe, it, expect, vi } from 'vitest';
import { createEndpoints } from '../src/api/endpoints.js';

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
    await e.registrarLecturas([{ hc_record_id: 'a' }]);
    await e.lecturasPresion(u);
    await e.lecturasPresion(u, { desde: '2026-10-01T00:00:00.000Z', hasta: '2026-10-15T00:00:00.000Z' });
    await e.registrarCaida('2026-10-15T10:00:00.000Z');
    await e.registrarCaida('2026-10-15T10:00:00.000Z', { lat: -34.6, lon: -58.4 });
    await e.resolverCaida(u, 'c1');
    await e.caidas(u);
    await e.alertasSalud(u);
    expect(api.calls).toEqual([
      { method: 'POST', path: '/salud/lecturas', body: { lecturas: [{ hc_record_id: 'a' }] } },
      { method: 'GET', path: `/salud/users/${u}/lecturas`, body: undefined },
      { method: 'GET', path: `/salud/users/${u}/lecturas?desde=2026-10-01T00%3A00%3A00.000Z&hasta=2026-10-15T00%3A00%3A00.000Z`, body: undefined },
      { method: 'POST', path: '/salud/caidas', body: { detectado_en: '2026-10-15T10:00:00.000Z' } },
      { method: 'POST', path: '/salud/caidas', body: { detectado_en: '2026-10-15T10:00:00.000Z', ubicacion: { lat: -34.6, lon: -58.4 } } },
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
