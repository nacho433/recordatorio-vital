import { checkGateway } from '../health';

const respuesta = (status, body) => ({ ok: status < 400, status, json: async () => body });

describe('checkGateway', () => {
  it('informa conectado cuando el gateway responde ok', async () => {
    const fetchMock = jest.fn().mockResolvedValue(respuesta(200, { service: 'gateway', status: 'ok' }));
    await expect(checkGateway(fetchMock)).resolves.toEqual({ ok: true, detalle: 'gateway: ok' });
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/health$/);
  });

  it('informa el código si el servidor responde con error', async () => {
    const fetchMock = jest.fn().mockResolvedValue(respuesta(502, {}));
    await expect(checkGateway(fetchMock)).resolves.toEqual({ ok: false, detalle: 'El servidor respondió 502' });
  });

  it('informa falta de conexión sin romper la app', async () => {
    const fetchMock = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    const res = await checkGateway(fetchMock);
    expect(res.ok).toBe(false);
    expect(res.detalle).toMatch(/No se pudo conectar/);
  });
});
