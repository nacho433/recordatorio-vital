import { describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CUIDADOR, crearControlador, renderPanel } from '../testing/render';
import { crearSocketFalso } from '../testing/socketFalso';

const ROSA = 'a1';
const rel = { id: 'r1', adulto_mayor_id: ROSA, adulto_mayor_nombre: 'Rosa Pérez', cuidador_id: 'c1', nivel_permiso: 'lectura', estado: 'activo' };
const PEND = { ...rel, id: 'r2', adulto_mayor_id: 'a2', adulto_mayor_nombre: 'Carlos', estado: 'pendiente' };
const hoyA = (h) => { const d = new Date(); d.setHours(h, 0, 0, 0); return d.toISOString(); };
const toma = (estado) => ({
  id: 't1', tipo_origen: 'medicacion', origen_id: 'm1', programado_para: hoyA(8), estado,
  confirmado_en: null, canal_confirmacion: null, detalle: { nombre: 'Enalapril', dosis: '10 mg' },
});

function setup() {
  let estadoToma = 'pendiente';
  const ctx = crearControlador({
    usuarioGuardado: CUIDADOR,
    endpoints: {
      relationships: vi.fn().mockResolvedValue([rel, PEND]),
      feed: vi.fn().mockImplementation(async () => [toma(estadoToma)]),
      medications: vi.fn().mockResolvedValue([]),
      appointments: vi.fn().mockResolvedValue([]),
    },
  });
  return { ...ctx, confirmarEnBackend: () => { estadoToma = 'confirmado'; } };
}

describe('tiempo real en el panel', () => {
  it('se conecta y muestra el indicador "En vivo"', async () => {
    const { controller } = setup();
    renderPanel('/', controller);
    expect(await screen.findByText('En vivo')).toBeInTheDocument();
  });

  it('se suscribe solo a las personas con vínculo activo', async () => {
    const { controller } = setup();
    const socket = crearSocketFalso();
    renderPanel('/', controller, controller.__endpoints, socket);
    await screen.findByRole('article', { name: 'Rosa Pérez' });
    await waitFor(() => expect(socket.suscripciones()).toEqual([ROSA]));
  });

  it('una toma confirmada actualiza el resumen sin recargar y se anuncia', async () => {
    const { controller, confirmarEnBackend } = setup();
    const socket = crearSocketFalso();
    renderPanel('/', controller, controller.__endpoints, socket);
    const tarjeta = await screen.findByRole('article', { name: 'Rosa Pérez' });
    expect(within(tarjeta).getByRole('list', { name: 'Tomas de hoy' })).toHaveTextContent('0 tomadas');

    confirmarEnBackend();
    act(() => socket.servidor('evento', {
      tipo: 'reminders.toma_confirmada', adulto_id: ROSA, instance_id: 't1', programado_para: hoyA(8), canal: 'toque',
    }));

    await waitFor(() => expect(within(screen.getByRole('article', { name: 'Rosa Pérez' })).getByRole('list', { name: 'Tomas de hoy' })).toHaveTextContent('1 tomadas'));
    expect(screen.getByText('Rosa Pérez confirmó la toma de las 08:00.')).toBeInTheDocument();
  });

  it('una posible caída se anuncia como urgente hasta que se la cierra', async () => {
    const { controller } = setup();
    const socket = crearSocketFalso();
    renderPanel('/', controller, controller.__endpoints, socket);
    await screen.findByRole('article', { name: 'Rosa Pérez' });
    act(() => socket.servidor('evento', { tipo: 'health.caida_detectada', adulto_id: ROSA }));

    const alerta = await screen.findByText(/Posible caída de Rosa Pérez/);
    expect(alerta.closest('[aria-live="assertive"]')).not.toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByText(/Posible caída de Rosa Pérez/)).not.toBeInTheDocument();
  });

  it('el detalle de una persona también se actualiza en vivo', async () => {
    const { controller, endpoints } = setup();
    const socket = crearSocketFalso();
    renderPanel(`/personas/${ROSA}`, controller, endpoints, socket);
    await screen.findByRole('heading', { name: 'Rosa Pérez', level: 1 });
    const antes = endpoints.feed.mock.calls.length;
    act(() => socket.servidor('evento', { tipo: 'reminders.toma_omitida', adulto_id: ROSA, programado_para: hoyA(8) }));
    await waitFor(() => expect(endpoints.feed.mock.calls.length).toBeGreaterThan(antes));
    expect(screen.getByText('Rosa Pérez no confirmó la toma de las 08:00.')).toBeInTheDocument();
  });

  it('las alertas se actualizan cuando llega un aviso nuevo', async () => {
    const { controller, endpoints } = setup();
    const socket = crearSocketFalso();
    renderPanel('/alertas', controller, endpoints, socket);
    await screen.findByText('No recibiste alertas.');
    const antes = endpoints.notificationLog.mock.calls.length;
    act(() => socket.servidor('evento', { tipo: 'notifications.enviada', notification_id: 'n1', condicion: 'toma_omitida' }));
    await waitFor(() => expect(endpoints.notificationLog.mock.calls.length).toBeGreaterThan(antes));
  });

  it('al reconectar vuelve a pedir las suscripciones', async () => {
    const { controller } = setup();
    const socket = crearSocketFalso();
    renderPanel('/', controller, controller.__endpoints, socket);
    await waitFor(() => expect(socket.suscripciones()).toEqual([ROSA]));
    act(() => socket.servidor('disconnect'));
    expect(await screen.findByText('Reconectando…')).toBeInTheDocument();
    act(() => socket.connect());
    await waitFor(() => expect(socket.suscripciones()).toEqual([ROSA, ROSA]));
    expect(await screen.findByText('En vivo')).toBeInTheDocument();
  });

  it('si el gateway rechaza el token, renueva la sesión y reintenta', async () => {
    const { controller } = setup();
    const socket = crearSocketFalso();
    const renovarSesion = vi.fn().mockResolvedValue({});
    const conectar = vi.spyOn(socket, 'connect');
    // render con dependencias propias para observar la renovación
    const { render } = await import('@testing-library/react');
    const { MemoryRouter } = await import('react-router');
    const { AuthProvider } = await import('@rv/client/react');
    const { Rutas } = await import('../App');
    const { EndpointsProvider } = await import('../servicios-contexto');
    const { DependenciasTiempoReal } = await import('../tiempoReal/TiempoReal');
    render(
      <DependenciasTiempoReal.Provider value={{ crearSocket: () => socket, renovarSesion, tieneToken: () => true }}>
        <EndpointsProvider endpoints={controller.__endpoints}>
          <AuthProvider controller={controller}>
            <MemoryRouter initialEntries={['/']}><Rutas /></MemoryRouter>
          </AuthProvider>
        </EndpointsProvider>
      </DependenciasTiempoReal.Provider>,
    );
    await screen.findByText('En vivo');
    await act(async () => socket.servidor('connect_error', new Error('UNAUTHORIZED')));
    await waitFor(() => expect(renovarSesion).toHaveBeenCalled());
    await waitFor(() => expect(conectar).toHaveBeenCalledTimes(2));
  });
});
