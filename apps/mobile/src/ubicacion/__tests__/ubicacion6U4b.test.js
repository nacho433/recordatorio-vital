// Fase 6U.4b: última conocida en el sync solo con permiso (U10), pedido de la
// caída respondido en primer plano (U8), procedencia del consentimiento y
// auditoría "Quién consultó tu ubicación".
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { createMotor, UBICACION_SYNC_CADA_MS } from '../../sync/motor';
import { crearReceptorExpo } from '../receptor';
import { crearRespuestaUbicacion } from '../respuesta';
import { PermisoAcompanante, textoProcedencia } from '../PermisoAcompanante';
import { armarConsultas } from '../consultas';
import { Consulta } from '../PermisoUbicacion';

const USUARIO = { id: 'u1', rol: 'adulto_mayor' };
const POS = { lat: -34.6, lon: -58.38, obtenida_en: '2026-11-18T09:59:00.000Z' };
const vinculo = (extra = {}) => ({ id: 'r1', estado: 'activo', cuidador_id: 'c1', cuidador_nombre: 'Juan', cuidador_telefono: null, puede_ver_ubicacion: false, ...extra });

function setup({ vinculos = [vinculo()], posicion = async () => POS } = {}) {
  let db;
  const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
  const backend = { vinculos };
  const endpoints = {
    feed: jest.fn(async () => []),
    relationships: jest.fn(async () => backend.vinculos),
    enviarUbicacion: jest.fn(async () => ({ guardada: true })),
    registrarCaida: jest.fn(async () => ({ id: 'f1', estado: 'notificado', pedido_ubicacion_id: 'p-caida' })),
  };
  const reloj = { t: new Date('2026-11-18T10:00:00.000Z') };
  const ubicacion = { posicion: jest.fn(posicion) };
  const motor = createMotor({
    getDb, endpoints, alarmas: { reprogramar: async () => 0 }, getUsuario: async () => USUARIO,
    ubicacion, ahora: () => reloj.t, logger: { warn() {} },
  });
  return { motor, endpoints, backend, reloj, ubicacion };
}

describe('U10: la última conocida se actualiza en el sync solo si alguien tiene el permiso', () => {
  it('sin ningún acompañante con el permiso, no busca ni envía la posición', async () => {
    const { motor, endpoints, ubicacion } = setup();
    expect((await motor.sincronizar()).ubicacion).toBe(false);
    expect(ubicacion.posicion).not.toHaveBeenCalled();
    expect(endpoints.enviarUbicacion).not.toHaveBeenCalled();
  });

  it('con el permiso, envía la posición sin pedido y respeta el intervalo mínimo', async () => {
    const { motor, endpoints, reloj } = setup({ vinculos: [vinculo({ puede_ver_ubicacion: true })] });
    expect((await motor.sincronizar()).ubicacion).toBe(true);
    expect(endpoints.enviarUbicacion).toHaveBeenCalledWith({ lat: POS.lat, lon: POS.lon }, POS.obtenida_en);

    reloj.t = new Date(reloj.t.getTime() + UBICACION_SYNC_CADA_MS - 1000);
    await motor.sincronizar();
    expect(endpoints.enviarUbicacion).toHaveBeenCalledTimes(1);

    reloj.t = new Date(reloj.t.getTime() + 2000);
    await motor.sincronizar();
    expect(endpoints.enviarUbicacion).toHaveBeenCalledTimes(2);
  });

  it('si el permiso se revoca, deja de enviarla en el sync siguiente', async () => {
    const { motor, endpoints, backend, reloj } = setup({ vinculos: [vinculo({ puede_ver_ubicacion: true })] });
    await motor.sincronizar();
    backend.vinculos = [vinculo({ puede_ver_ubicacion: false })];
    reloj.t = new Date(reloj.t.getTime() + UBICACION_SYNC_CADA_MS + 1000);
    await motor.sincronizar();
    expect(endpoints.enviarUbicacion).toHaveBeenCalledTimes(1);
  });

  it('un vínculo pendiente o revocado con el permiso no cuenta', async () => {
    const { motor, endpoints } = setup({ vinculos: [vinculo({ estado: 'revocado', puede_ver_ubicacion: true })] });
    await motor.sincronizar();
    expect(endpoints.enviarUbicacion).not.toHaveBeenCalled();
  });

  it('sin posición o con error de red, no rompe el sync', async () => {
    const sinPos = setup({ vinculos: [vinculo({ puede_ver_ubicacion: true })], posicion: async () => null });
    expect(await sinPos.motor.sincronizar()).toMatchObject({ ubicacion: false, error: null });

    const conError = setup({ vinculos: [vinculo({ puede_ver_ubicacion: true })] });
    conError.endpoints.enviarUbicacion.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'SERVICE_UNAVAILABLE' }));
    expect(await conError.motor.sincronizar()).toMatchObject({ ubicacion: false, error: null });
  });
});

describe('U8: el pedido de la caída sin GPS se responde en primer plano', () => {
  it('pedirAyuda devuelve el pedido de ubicación que creó health', async () => {
    const { motor } = setup();
    expect(await motor.pedirAyuda({})).toEqual({ enviada: true, pedidoUbicacionId: 'p-caida' });
  });

  it('responder en primer plano y después recibir el push del mismo pedido envía una sola vez', async () => {
    const enviar = jest.fn(async () => ({}));
    const respuesta = crearRespuestaUbicacion({ obtenerPosicion: async () => ({ ...POS, fuente: 'actual' }), enviar });
    const receptor = crearReceptorExpo({ respuesta, diario: {}, estadoApp: () => 'active' });
    const PEDIDO = '3f2a9c1e-0b7d-4e5a-9c2b-1d3e4f5a6b7c';

    const entrada = await receptor.responderEnPrimerPlano({ pedidoId: PEDIDO, motivo: 'caida' });
    expect(entrada).toMatchObject({ via: 'primer_plano', resultado: 'enviada', motivo: 'caida' });
    await receptor.alRecibirMensaje({ data: { tipo: 'pedir_ubicacion', pedido_id: PEDIDO, motivo: 'caida' } });
    expect(enviar).toHaveBeenCalledTimes(1);
  });
});

describe('procedencia del consentimiento y auditoría', () => {
  it('dice quién lo activó y cuándo', () => {
    const base = { puede_ver_ubicacion: true, consentimiento_en: '2026-11-18T12:00:00.000Z' };
    expect(textoProcedencia({ ...base, consentimiento_por: 'u1' }, 'u1')).toMatch(/^Lo activaste vos el /);
    expect(textoProcedencia({ ...base, consentimiento_por: 'c2', consentimiento_por_nombre: 'Ana' }, 'u1'))
      .toMatch(/^Lo activó Ana, que te acompaña el .*Podés desactivarlo cuando quieras\.$/);
    expect(textoProcedencia({ puede_ver_ubicacion: false }, 'u1')).toBeNull();
  });

  it('el interruptor activa y desactiva; no repite el valor actual', async () => {
    const onCambiar = jest.fn(async () => {});
    const { rerender } = render(<PermisoAcompanante rel={vinculo()} usuarioId="u1" onCambiar={onCambiar} />);
    fireEvent.press(screen.getByText('No'));
    expect(onCambiar).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText('Sí'));
    await waitFor(() => expect(onCambiar).toHaveBeenCalledWith(true));

    rerender(<PermisoAcompanante rel={vinculo({ puede_ver_ubicacion: true, consentimiento_por: 'c1', consentimiento_por_nombre: 'Juan' })} usuarioId="u1" onCambiar={onCambiar} />);
    expect(screen.getByText(/Lo activó Juan/)).toBeTruthy();
    fireEvent.press(screen.getByText('No'));
    await waitFor(() => expect(onCambiar).toHaveBeenLastCalledWith(false));
  });

  it('"Quién consultó" cruza los pedidos con los nombres y marca las caídas', () => {
    const consultas = armarConsultas([
      { id: 'p1', motivo: 'pedido', solicitado_por: 'c1', estado: 'respondido', solicitado_en: '2026-11-18T10:00:00Z' },
      { id: 'p2', motivo: 'caida', solicitado_por: null, estado: 'sin_respuesta', solicitado_en: '2026-11-17T10:00:00Z' },
      { id: 'p3', motivo: 'pedido', solicitado_por: 'c-revocado', estado: 'respondido', solicitado_en: '2026-11-16T10:00:00Z' },
    ], [vinculo()]);
    expect(consultas.map((c) => c.quien)).toEqual(['Juan', null, null]);

    render(<><Consulta consulta={consultas[0]} /><Consulta consulta={consultas[1]} /><Consulta consulta={consultas[2]} /></>);
    expect(screen.getByText('Juan consultó tu ubicación')).toBeTruthy();
    expect(screen.getByText('Caída: se compartió con tus acompañantes')).toBeTruthy();
    expect(screen.getByText('Un acompañante consultó tu ubicación')).toBeTruthy();
    expect(screen.getByText(/El teléfono no respondió/)).toBeTruthy();
  });
});
