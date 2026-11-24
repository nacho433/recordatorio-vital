import { createPush, destinoDePush } from '../push';

function memoryStore() {
  const m = new Map();
  return {
    m,
    getItemAsync: async (k) => (m.has(k) ? m.get(k) : null),
    setItemAsync: async (k, v) => { m.set(k, v); },
    deleteItemAsync: async (k) => { m.delete(k); },
  };
}

function setup({ token = 'fcm-token-123', fallaToken = false } = {}) {
  const store = memoryStore();
  const Notifications = {
    getDevicePushTokenAsync: jest.fn(async () => {
      if (fallaToken) throw new Error('Sin google-services.json');
      return { type: 'android', data: token };
    }),
  };
  const endpoints = {
    registerDevice: jest.fn(async () => ({ id: 'dev-1', plataforma: 'android' })),
    deactivateDevice: jest.fn(async () => null),
    ackNotification: jest.fn(async () => ({})),
  };
  const push = createPush({ Notifications, endpoints, secureStore: store, logger: { warn() {} } });
  return { push, store, endpoints };
}

const notif = (data, extra = {}) => ({ request: { content: { title: 'Toma sin confirmar', body: 'Rosa no confirmó…', data, ...extra } } });

describe('push remoto', () => {
  it('registra el token FCM del teléfono y recuerda el dispositivo', async () => {
    const { push, store, endpoints } = setup();
    expect(await push.registrar()).toBe('dev-1');
    expect(endpoints.registerDevice).toHaveBeenCalledWith('android', 'fcm-token-123');
    expect(store.m.get('rv.deviceTokenId')).toBe('dev-1');
  });

  it('un aviso de token con el mismo valor no vuelve a registrar (sin bucle)', async () => {
    const { push, endpoints } = setup();
    await push.registrar();
    expect(await push.alRenovarToken('fcm-token-123')).toBeNull();
    expect(endpoints.registerDevice).toHaveBeenCalledTimes(1);
  });

  it('sin red tampoco entra en bucle: el aviso del mismo token se ignora', async () => {
    const { push, endpoints } = setup();
    endpoints.registerDevice.mockRejectedValue(new Error('Sin conexión con el servidor'));
    expect(await push.registrar()).toBeNull();
    expect(await push.alRenovarToken('fcm-token-123')).toBeNull();
    expect(endpoints.registerDevice).toHaveBeenCalledTimes(1);
  });

  it('un token distinto sí se registra', async () => {
    const { push, endpoints } = setup();
    await push.registrar();
    await push.alRenovarToken('fcm-token-nuevo');
    expect(endpoints.registerDevice).toHaveBeenCalledTimes(2);
  });

  it('sin FCM disponible no rompe el ingreso', async () => {
    const { push, endpoints } = setup({ fallaToken: true });
    expect(await push.registrar()).toBeNull();
    expect(endpoints.registerDevice).not.toHaveBeenCalled();
  });

  it('al salir desactiva el dispositivo y lo olvida', async () => {
    const { push, store, endpoints } = setup();
    await push.registrar();
    await push.desregistrar();
    expect(endpoints.deactivateDevice).toHaveBeenCalledWith('dev-1');
    expect(store.m.has('rv.deviceTokenId')).toBe(false);
  });

  it('acusa recibo solo de los push que traen id de aviso', async () => {
    const { push, endpoints } = setup();
    expect(await push.acusar(notif({ notification_id: 'n1' }))).toBe(true);
    expect(endpoints.ackNotification).toHaveBeenCalledWith('n1');
    // un recordatorio local no tiene notification_id
    expect(await push.acusar(notif({ instanciaId: 'i1' }))).toBe(false);
  });

  it('al tocar un aviso remoto se abre su detalle; un recordatorio local no navega', () => {
    const destino = destinoDePush({ notification: notif({ notification_id: 'n1', condicion: 'caida_detectada', adulto_id: 'a1' }) });
    expect(destino).toEqual({
      pathname: '/alerta',
      params: { titulo: 'Toma sin confirmar', cuerpo: 'Rosa no confirmó…', condicion: 'caida_detectada', adulto_id: 'a1' },
    });
    expect(destinoDePush({ notification: notif({ instanciaId: 'i1' }) })).toBeNull();
    // app cerrada: Android solo entrega los datos (sin title/body) → se usan los del payload
    const soloDatos = { request: { content: { title: null, body: null, data: { notification_id: 'n2', condicion: 'toma_omitida', adulto_id: 'a1', titulo: 'Toma sin confirmar', cuerpo: 'Rosa no confirmó la toma de las 22:00.' } } } };
    expect(destinoDePush({ notification: soloDatos }).params).toMatchObject({ titulo: 'Toma sin confirmar', cuerpo: 'Rosa no confirmó la toma de las 22:00.' });
  });
});
