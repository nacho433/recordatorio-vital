import { describe, it, expect, vi } from 'vitest';
import { createEndpoints } from '../src/api/endpoints.js';

describe('ubicación (Fase 6U.1)', () => {
  it('cambiar el permiso "Puede ver mi ubicación": solo el booleano, la procedencia la pone el servidor', async () => {
    const api = { get: vi.fn(), put: vi.fn(async () => ({})), post: vi.fn(), patch: vi.fn(), del: vi.fn() };
    await createEndpoints(api).cambiarPermisoUbicacion('r1', true);
    expect(api.put).toHaveBeenCalledWith('/relationships/r1/ubicacion', { puede_ver_ubicacion: true });
  });

  it('pedir, consultar, auditar e informar la ubicación (Fase 6U.2)', async () => {
    const api = { get: vi.fn(async () => ({})), put: vi.fn(), post: vi.fn(async () => ({})), patch: vi.fn(), del: vi.fn() };
    const e = createEndpoints(api);
    await e.pedirUbicacion('u1');
    expect(api.post).toHaveBeenLastCalledWith('/salud/users/u1/ubicacion/pedidos', {});
    await e.ubicacion('u1');
    expect(api.get).toHaveBeenLastCalledWith('/salud/users/u1/ubicacion');
    await e.ubicacion('u1', { pedidoId: 'p1' });
    expect(api.get).toHaveBeenLastCalledWith('/salud/users/u1/ubicacion?pedido_id=p1');
    await e.pedidosUbicacion('u1');
    expect(api.get).toHaveBeenLastCalledWith('/salud/users/u1/ubicacion/pedidos');
    await e.enviarUbicacion({ lat: -34.6, lon: -58.4, precision: 12 }, '2026-11-18T12:00:00.000Z', 'p1');
    expect(api.post).toHaveBeenLastCalledWith('/salud/ubicacion',
      { ubicacion: { lat: -34.6, lon: -58.4 }, obtenida_en: '2026-11-18T12:00:00.000Z', pedido_id: 'p1' });
    await e.enviarUbicacion({ lat: 1, lon: 2 }, '2026-11-18T12:00:00.000Z');
    expect(api.post).toHaveBeenLastCalledWith('/salud/ubicacion', { ubicacion: { lat: 1, lon: 2 }, obtenida_en: '2026-11-18T12:00:00.000Z' });
  });
});
