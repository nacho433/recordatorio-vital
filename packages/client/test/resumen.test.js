import { describe, expect, it } from 'vitest';
import { resumenDelDia } from '../src/feed/resumen.js';
import { createEndpoints } from '../src/api/endpoints.js';

const fila = (id, programado_para, estado, tipo_origen = 'medicacion') => ({ id, programado_para, estado, tipo_origen });
const AHORA = new Date('2026-10-10T15:00:00.000Z');

describe('resumenDelDia', () => {
  it('cuenta tomas por estado y encuentra la próxima pendiente', () => {
    const r = resumenDelDia([
      fila('a', '2026-10-10T11:00:00.000Z', 'confirmado'),
      fila('b', '2026-10-10T12:00:00.000Z', 'omitido'),
      fila('c', '2026-10-10T23:00:00.000Z', 'pendiente'),
      fila('d', '2026-10-10T18:00:00.000Z', 'notificado'),
      fila('cita', '2026-10-10T16:00:00.000Z', 'pendiente', 'cita'),
    ], AHORA);
    expect(r).toMatchObject({ total: 4, confirmadas: 1, omitidas: 1, pendientes: 2, avisosDeCita: 1 });
    expect(r.proxima.id).toBe('d');
  });

  it('sin tomas pendientes futuras no hay próxima', () => {
    expect(resumenDelDia([fila('a', '2026-10-10T11:00:00.000Z', 'pendiente')], AHORA).proxima).toBeNull();
    expect(resumenDelDia([], AHORA)).toMatchObject({ total: 0, proxima: null });
  });
});

describe('endpoints de listado', () => {
  it('arman las rutas de remedios y citas', async () => {
    const llamadas = [];
    const api = { get: async (p) => { llamadas.push(p); return []; } };
    const ep = createEndpoints(api);
    await ep.medications('u1');
    await ep.medications('u1', { incluirInactivos: true });
    await ep.appointments('u1', { from: '2026-10-10T00:00:00.000Z' });
    expect(llamadas).toEqual([
      '/reminders/users/u1/medications',
      '/reminders/users/u1/medications?incluirInactivos=true',
      '/reminders/users/u1/appointments?from=2026-10-10T00%3A00%3A00.000Z',
    ]);
  });
});
