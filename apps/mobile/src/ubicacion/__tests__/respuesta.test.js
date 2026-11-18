// Fase 6U.4a: respuesta del teléfono a un pedido de ubicación (núcleo, diario,
// receptor Expo y permiso "todo el tiempo").
import * as Location from 'expo-location';
import { ApiError } from '@rv/client';
import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { crearRespuestaUbicacion, datosDePedido, TIPO_PEDIDO } from '../respuesta';
import { crearDiario, MAX_ENTRADAS } from '../diario';
import { crearReceptorExpo } from '../receptor';
import { estadoPermisoUbicacion, pedirPermisoTodoElTiempo, posicionParaPedido } from '../../salud/ubicacion';

const PEDIDO = '3f2a9c1e-0b7d-4e5a-9c2b-1d3e4f5a6b7c';
const datos = { tipo: TIPO_PEDIDO, pedido_id: PEDIDO, motivo: 'pedido' };

describe('datosDePedido: el pedido llega en cualquiera de las formas de expo-notifications', () => {
  it.each([
    ['plano', datos],
    ['dentro de data', { notification: null, data: datos }],
    ['como JSON en data.dataString', { notification: null, data: { dataString: JSON.stringify(datos) } }],
    ['en una Notification (content.data)', { request: { content: { data: datos } } }],
    ['en una Notification (remoteMessage)', { request: { content: { data: {} }, trigger: { remoteMessage: { data: datos } } } }],
    ['como JSON plano', JSON.stringify(datos)],
  ])('%s', (_caso, mensaje) => {
    expect(datosDePedido(mensaje)).toEqual({ pedidoId: PEDIDO, motivo: 'pedido' });
  });

  it('ignora otros mensajes y pedidos mal formados', () => {
    expect(datosDePedido(null)).toBeNull();
    expect(datosDePedido({ data: { condicion: 'toma_omitida', notification_id: 'n1' } })).toBeNull();
    expect(datosDePedido({ data: { tipo: TIPO_PEDIDO, pedido_id: 'no-es-uuid' } })).toBeNull();
    expect(datosDePedido({ data: { dataString: '{roto' } })).toBeNull();
  });

  it('el motivo desconocido se trata como pedido manual', () => {
    expect(datosDePedido({ ...datos, motivo: 'otro' }).motivo).toBe('pedido');
    expect(datosDePedido({ ...datos, motivo: 'caida' }).motivo).toBe('caida');
  });
});

function reloj(pasos = 0) {
  let t = Date.parse('2026-11-18T10:00:00.000Z');
  return () => { const v = t; t += pasos; return v; };
}

describe('crearRespuestaUbicacion', () => {
  const pos = { lat: -34.6037, lon: -58.3816, obtenida_en: '2026-11-18T09:59:58.000Z', fuente: 'actual' };

  it('obtiene la posición, la envía con el pedido y anota el diario SIN coordenadas', async () => {
    const enviar = jest.fn().mockResolvedValue({});
    const anotadas = [];
    const r = crearRespuestaUbicacion({
      obtenerPosicion: async () => pos, enviar, leerPermiso: async () => 'todo_el_tiempo',
      diario: { anotar: async (e) => anotadas.push(e) }, ahora: reloj(500),
    });
    const entrada = await r.responder({ pedidoId: PEDIDO, motivo: 'pedido' }, { via: 'expo:background' });

    expect(enviar).toHaveBeenCalledWith({ lat: pos.lat, lon: pos.lon }, pos.obtenida_en, PEDIDO);
    expect(entrada).toMatchObject({ resultado: 'enviada', via: 'expo:background', permiso: 'todo_el_tiempo', fuente: 'actual', pedido: '3f2a9c1e' });
    expect(entrada.ms_total).toBeGreaterThanOrEqual(entrada.ms_posicion);
    expect(anotadas).toEqual([entrada]);
    expect(JSON.stringify(anotadas)).not.toMatch(/-34\.6|-58\.3/);
  });

  it('sin posición no envía nada y lo anota', async () => {
    const enviar = jest.fn();
    const r = crearRespuestaUbicacion({ obtenerPosicion: async () => null, enviar });
    expect((await r.responder({ pedidoId: PEDIDO, motivo: 'caida' })).resultado).toBe('sin_posicion');
    expect(enviar).not.toHaveBeenCalled();
  });

  it('si el envío falla, lo anota con el código de error y no lanza', async () => {
    const r = crearRespuestaUbicacion({ obtenerPosicion: async () => pos, enviar: async () => { throw new ApiError(0, 'NETWORK', 'sin red'); } });
    expect(await r.responder({ pedidoId: PEDIDO, motivo: 'pedido' })).toMatchObject({ resultado: 'error_envio', error: 'NETWORK' });
  });

  it('un fallo del GPS o del diario nunca rompe la respuesta', async () => {
    const r = crearRespuestaUbicacion({
      obtenerPosicion: async () => { throw new Error('gps'); }, enviar: jest.fn(),
      leerPermiso: async () => { throw new Error('permiso'); }, diario: { anotar: async () => { throw new Error('db'); } },
    });
    expect(await r.responder({ pedidoId: PEDIDO, motivo: 'pedido' })).toMatchObject({ resultado: 'sin_posicion', permiso: null });
  });

  it('el mismo pedido que llega dos veces se responde una sola vez', async () => {
    const enviar = jest.fn().mockResolvedValue({});
    const r = crearRespuestaUbicacion({ obtenerPosicion: async () => pos, enviar });
    await Promise.all([r.responder({ pedidoId: PEDIDO, motivo: 'pedido' }), r.responder({ pedidoId: PEDIDO, motivo: 'pedido' })]);
    expect(enviar).toHaveBeenCalledTimes(1);
  });
});

describe('diario de diagnóstico', () => {
  it('guarda la más reciente primero, con tope, y se puede vaciar', async () => {
    const db = await crearDbDePrueba();
    const diario = crearDiario({ getDb: async () => db });
    expect(await diario.leer()).toEqual([]);
    for (let i = 0; i < MAX_ENTRADAS + 5; i += 1) await diario.anotar({ n: i });
    const lista = await diario.leer();
    expect(lista).toHaveLength(MAX_ENTRADAS);
    expect(lista[0]).toEqual({ n: MAX_ENTRADAS + 4 });
    await diario.vaciar();
    expect(await diario.leer()).toEqual([]);
  });
});

describe('receptor Expo (contrato de ./receptor.js)', () => {
  it('responde solo los pedidos de ubicación e informa la vía', async () => {
    const respuesta = { responder: jest.fn().mockResolvedValue({}) };
    const receptor = crearReceptorExpo({ respuesta, diario: { leer: jest.fn(), vaciar: jest.fn() }, estadoApp: () => 'background' });
    expect(receptor.nombre).toBe('expo');
    expect(await receptor.alRecibirMensaje({ data: { dataString: JSON.stringify(datos) } })).toBe(true);
    expect(respuesta.responder).toHaveBeenCalledWith({ pedidoId: PEDIDO, motivo: 'pedido' }, { via: 'expo:background' });
    expect(await receptor.alRecibirMensaje({ data: { notification_id: 'n1' } })).toBe(false);
    expect(respuesta.responder).toHaveBeenCalledTimes(1);
  });
});

describe('permiso "todo el tiempo" y posición para el pedido', () => {
  afterEach(() => jest.clearAllMocks());

  it('estado: no, solo en uso o todo el tiempo', async () => {
    expect(await estadoPermisoUbicacion()).toBe('no');
    Location.getForegroundPermissionsAsync.mockResolvedValueOnce({ granted: true });
    expect(await estadoPermisoUbicacion()).toBe('solo_en_uso');
    Location.getForegroundPermissionsAsync.mockResolvedValueOnce({ granted: true });
    Location.getBackgroundPermissionsAsync.mockResolvedValueOnce({ granted: true });
    expect(await estadoPermisoUbicacion()).toBe('todo_el_tiempo');
  });

  it('pide primero en uso y después todo el tiempo; si ya no se puede preguntar, abre los ajustes', async () => {
    const abrirAjustes = jest.fn();
    Location.requestForegroundPermissionsAsync.mockResolvedValueOnce({ granted: true });
    Location.requestBackgroundPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: false });
    await pedirPermisoTodoElTiempo({ abrirAjustes });
    expect(Location.requestBackgroundPermissionsAsync).toHaveBeenCalled();
    expect(abrirAjustes).toHaveBeenCalled();
  });

  it('sin permiso de primer plano no pide el de fondo', async () => {
    await pedirPermisoTodoElTiempo();
    expect(Location.requestBackgroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('posición actual con su hora real; si no llega, la última conocida; sin permiso, null', async () => {
    expect(await posicionParaPedido()).toBeNull();

    Location.getForegroundPermissionsAsync.mockResolvedValue({ granted: true });
    Location.getCurrentPositionAsync.mockResolvedValueOnce({ coords: { latitude: 1, longitude: 2 }, timestamp: Date.parse('2020-01-02T10:00:00Z') });
    expect(await posicionParaPedido()).toEqual({ lat: 1, lon: 2, obtenida_en: '2020-01-02T10:00:00.000Z', fuente: 'actual' });

    Location.getCurrentPositionAsync.mockRejectedValueOnce(new Error('sin GPS'));
    Location.getLastKnownPositionAsync.mockResolvedValueOnce({ coords: { latitude: 3, longitude: 4 }, timestamp: Date.parse('2020-01-02T09:40:00Z') });
    expect(await posicionParaPedido()).toEqual({ lat: 3, lon: 4, obtenida_en: '2020-01-02T09:40:00.000Z', fuente: 'ultima_conocida' });

    Location.getCurrentPositionAsync.mockImplementationOnce(() => new Promise(() => {}));
    expect(await posicionParaPedido({ esperaMaxMs: 20 })).toBeNull();
    Location.getForegroundPermissionsAsync.mockResolvedValue({ granted: false });
  });
});
