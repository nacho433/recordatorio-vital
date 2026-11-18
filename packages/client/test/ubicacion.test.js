import { describe, it, expect, vi } from 'vitest';
import { createEndpoints } from '../src/api/endpoints.js';

describe('ubicación (Fase 6U.1)', () => {
  it('cambiar el permiso "Puede ver mi ubicación": solo el booleano, la procedencia la pone el servidor', async () => {
    const api = { get: vi.fn(), put: vi.fn(async () => ({})), post: vi.fn(), patch: vi.fn(), del: vi.fn() };
    await createEndpoints(api).cambiarPermisoUbicacion('r1', true);
    expect(api.put).toHaveBeenCalledWith('/relationships/r1/ubicacion', { puede_ver_ubicacion: true });
  });
});
