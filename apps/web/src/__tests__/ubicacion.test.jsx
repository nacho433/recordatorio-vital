// Fase 6U.5: ubicación del teléfono en el panel.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@rv/client';
import { AuthProvider } from '@rv/client/react';
import { CUIDADOR, crearControlador, renderPanel } from '../testing/render';
import { crearSocketFalso } from '../testing/socketFalso';
import { EndpointsProvider } from '../servicios-contexto';
import { DependenciasTiempoReal, TiempoRealProvider } from '../tiempoReal/TiempoReal';
import { antiguedad, procedencia, SeccionUbicacion, useCompletarUbicacionDeCaidas, VerUbicacion } from '../ubicacion/Ubicacion';

const ADULTO = 'a1';
const hace = (min) => new Date(Date.now() - min * 60000).toISOString();
const POS = (min = 0) => ({ lat: -34.6037, lon: -58.3816, obtenida_en: hace(min), origen: 'pedido' });
const rel = (extra = {}) => ({
  id: 'r1', adulto_mayor_id: ADULTO, adulto_mayor_nombre: 'Rosa Pérez', cuidador_id: 'c1',
  nivel_permiso: 'lectura', estado: 'activo', puede_ver_ubicacion: false, ...extra,
});

function montar(ui, endpoints, socket = crearSocketFalso()) {
  const { controller } = crearControlador({ usuarioGuardado: CUIDADOR, endpoints });
  const tiempoReal = { crearSocket: () => socket, renovarSesion: async () => {}, tieneToken: () => true };
  render(
    <DependenciasTiempoReal.Provider value={tiempoReal}>
      <EndpointsProvider endpoints={endpoints}>
        <AuthProvider controller={controller}>
          <TiempoRealProvider>{ui}</TiempoRealProvider>
        </AuthProvider>
      </EndpointsProvider>
    </DependenciasTiempoReal.Provider>,
  );
  return socket;
}

describe('ver la ubicación del teléfono', () => {
  it('pide, espera en vivo y muestra la posición con su antigüedad y el mapa solo como enlace', async () => {
    const endpoints = {
      pedirUbicacion: vi.fn().mockResolvedValue({ id: 'p1', estado: 'pendiente' }),
      ubicacion: vi.fn()
        .mockResolvedValueOnce({ ubicacion: POS(30), pedido: { id: 'p1', estado: 'pendiente' } })
        .mockResolvedValue({ ubicacion: POS(0), pedido: { id: 'p1', estado: 'respondido' } }),
    };
    const socket = montar(<VerUbicacion adultoId={ADULTO} nombre="Rosa" sondeoMs={60000} />, endpoints);
    expect(screen.getByText('Le avisamos a Rosa que consultaste su ubicación.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Ver ubicación del teléfono' }));
    expect(endpoints.pedirUbicacion).toHaveBeenCalledWith(ADULTO);
    expect(await screen.findByText(/Buscando el teléfono de Rosa/)).toBeInTheDocument();

    // un evento de otro pedido no cuenta; el de este pedido dispara la consulta
    await act(async () => socket.servidor('evento', { tipo: 'health.ubicacion_lista', adulto_id: ADULTO, pedido_id: 'otro' }));
    expect(endpoints.ubicacion).not.toHaveBeenCalled();
    await act(async () => socket.servidor('evento', { tipo: 'health.ubicacion_lista', adulto_id: ADULTO, pedido_id: 'p1' }));
    await act(async () => socket.servidor('evento', { tipo: 'health.ubicacion_lista', adulto_id: ADULTO, pedido_id: 'p1' }));

    expect(await screen.findByText(/Ubicación del teléfono/)).toBeInTheDocument();
    expect(endpoints.ubicacion).toHaveBeenCalledWith(ADULTO, { pedidoId: 'p1' });
    const mapa = screen.getByRole('link', { name: /Ver en el mapa/ });
    expect(mapa).toHaveAttribute('target', '_blank');
    // las coordenadas no se muestran en texto, y no se carga ningún mapa
    expect(document.body.textContent).not.toContain('-34.6');
    expect(document.querySelectorAll('img, iframe').length).toBe(0);
    expect(screen.getByText(/no necesariamente la de la persona/)).toBeInTheDocument();
  });

  it('sin tiempo real, el sondeo de respaldo la encuentra', async () => {
    const endpoints = {
      pedirUbicacion: vi.fn().mockResolvedValue({ id: 'p1', estado: 'pendiente' }),
      ubicacion: vi.fn().mockResolvedValue({ ubicacion: POS(0), pedido: { id: 'p1', estado: 'respondido' } }),
    };
    montar(<VerUbicacion adultoId={ADULTO} nombre="Rosa" sondeoMs={30} />, endpoints);
    await userEvent.click(screen.getByRole('button', { name: 'Ver ubicación del teléfono' }));
    expect(await screen.findByText(/Ubicación del teléfono/)).toBeInTheDocument();
  });

  it('si el teléfono no responde a tiempo, muestra la última conocida con su hora', async () => {
    const endpoints = {
      pedirUbicacion: vi.fn().mockResolvedValue({ id: 'p1', estado: 'pendiente' }),
      ubicacion: vi.fn(async (_id, { pedidoId } = {}) => (pedidoId
        ? { ubicacion: POS(125), pedido: { id: 'p1', estado: 'sin_respuesta' } }
        : { ubicacion: POS(125), pedido: null })),
    };
    montar(<VerUbicacion adultoId={ADULTO} nombre="Rosa" esperaMs={60} sondeoMs={1000} />, endpoints);
    await userEvent.click(screen.getByRole('button', { name: 'Ver ubicación del teléfono' }));
    expect(await screen.findByText('El teléfono no respondió todavía.')).toBeInTheDocument();
    expect(screen.getByText(/Última ubicación conocida/)).toHaveTextContent('hace 2 h');
    expect(screen.getByRole('button', { name: 'Volver a pedir' })).toBeInTheDocument();
  });

  it('sin respuesta y sin ubicación anterior, lo dice', async () => {
    const endpoints = {
      pedirUbicacion: vi.fn().mockResolvedValue({ id: 'p1', estado: 'pendiente' }),
      ubicacion: vi.fn().mockResolvedValue({ ubicacion: null, pedido: { id: 'p1', estado: 'pendiente' } }),
    };
    montar(<VerUbicacion adultoId={ADULTO} nombre="Rosa" esperaMs={60} sondeoMs={1000} />, endpoints);
    await userEvent.click(screen.getByRole('button', { name: 'Ver ubicación del teléfono' }));
    expect(await screen.findByText('El teléfono no respondió y no hay una ubicación anterior.')).toBeInTheDocument();
  });

  it('si el permiso se revocó, lo explica', async () => {
    const endpoints = { pedirUbicacion: vi.fn().mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'x')), ubicacion: vi.fn() };
    montar(<VerUbicacion adultoId={ADULTO} nombre="Rosa" />, endpoints);
    await userEvent.click(screen.getByRole('button', { name: 'Ver ubicación del teléfono' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya no tenés permiso para ver su ubicación.');
  });

  it('antigüedad en lenguaje simple', () => {
    const ahora = Date.parse('2026-11-18T12:00:00Z');
    expect(antiguedad('2026-11-18T11:59:40Z', ahora)).toBe('hace menos de un minuto');
    expect(antiguedad('2026-11-18T11:45:00Z', ahora)).toBe('hace 15 min');
    expect(antiguedad('2026-11-18T09:00:00Z', ahora)).toBe('hace 3 h');
    expect(antiguedad('2026-11-14T12:00:00Z', ahora)).toBe('hace 4 días');
  });
});

describe('permiso de ubicación en el panel', () => {
  it('procedencia: la persona, yo como apoyo u otro acompañante', () => {
    const base = rel({ puede_ver_ubicacion: true, consentimiento_en: '2026-11-18T12:00:00.000Z' });
    expect(procedencia({ ...base, consentimiento_por: ADULTO }, 'c1')).toMatch(/^Lo activó Rosa Pérez el /);
    expect(procedencia({ ...base, consentimiento_por: 'c1' }, 'c1')).toMatch(/^Lo activaste vos, como apoyo.*Rosa Pérez puede desactivarlo cuando quiera\.$/);
    expect(procedencia({ ...base, consentimiento_por: 'c2', consentimiento_por_nombre: 'Ana' }, 'c1')).toMatch(/^Lo activó Ana, como apoyo/);
  });

  it('sin el permiso no ofrece "Ver ubicación"; con lectura tampoco puede activarlo', async () => {
    montar(<SeccionUbicacion rel={rel()} yoId="c1" gestiona={false} />, {});
    expect(screen.getByText(/no te dio permiso para ver la ubicación/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ver ubicación del teléfono' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Activar como apoyo' })).toBeNull();
    expect(screen.getByText(/excepción por emergencia/)).toBeInTheDocument();
  });

  it('con gestion_completa lo activa como apoyo, tras confirmar', async () => {
    const endpoints = { cambiarPermisoUbicacion: vi.fn().mockResolvedValue({}) };
    const onCambio = vi.fn();
    montar(<SeccionUbicacion rel={rel({ nivel_permiso: 'gestion_completa' })} yoId="c1" gestiona onCambio={onCambio} />, endpoints);
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await userEvent.click(screen.getByRole('button', { name: 'Activar como apoyo' }));
    expect(endpoints.cambiarPermisoUbicacion).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Activar como apoyo' }));
    await waitFor(() => expect(endpoints.cambiarPermisoUbicacion).toHaveBeenCalledWith('r1', true));
    expect(confirmar.mock.calls[1][0]).toMatch(/Queda registrado que lo activaste vos/);
    expect(onCambio).toHaveBeenCalled();
    confirmar.mockRestore();
  });

  it('con el permiso muestra la procedencia y "Ver ubicación"; con gestion_completa puede desactivarlo', async () => {
    const endpoints = { cambiarPermisoUbicacion: vi.fn().mockResolvedValue({}) };
    const r = rel({ nivel_permiso: 'gestion_completa', puede_ver_ubicacion: true, consentimiento_por: ADULTO, consentimiento_en: '2026-11-18T12:00:00.000Z' });
    montar(<SeccionUbicacion rel={r} yoId="c1" gestiona />, endpoints);
    expect(screen.getByText(/Lo activó Rosa Pérez el /)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver ubicación del teléfono' })).toBeInTheDocument();
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true);
    await userEvent.click(screen.getByRole('button', { name: 'Desactivar el permiso' }));
    await waitFor(() => expect(endpoints.cambiarPermisoUbicacion).toHaveBeenCalledWith('r1', false));
  });
});

describe('la ficha y Salud muestran la sección', { timeout: 20000 }, () => {
  // Salud es una página diferida (lazy) que trae la librería de gráficos. En
  // Vitest, el primer import la transforma al vuelo y puede tardar varios
  // segundos según la carga de la máquina; se precarga antes de las pruebas,
  // como en salud.test.jsx, para que la espera no compita con ese costo.
  beforeAll(async () => { await import('../paginas/Salud'); }, 60000);

  it('en la ficha de la persona, con el permiso', async () => {
    const { controller, endpoints } = crearControlador({
      usuarioGuardado: CUIDADOR,
      endpoints: {
        relationships: vi.fn().mockResolvedValue([rel({ puede_ver_ubicacion: true, consentimiento_por: ADULTO })]),
        feed: vi.fn().mockResolvedValue([]),
        medications: vi.fn().mockResolvedValue([]),
        appointments: vi.fn().mockResolvedValue([]),
      },
    });
    renderPanel('/personas/a1', controller, endpoints);
    expect(await screen.findByRole('heading', { name: 'Ubicación del teléfono' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ver ubicación del teléfono' })).toBeInTheDocument();
  });

  it('Salud muestra la sección de ubicación del teléfono', async () => {
    const { controller, endpoints } = crearControlador({
      usuarioGuardado: CUIDADOR,
      endpoints: {
        relationships: vi.fn().mockResolvedValue([rel()]),
        lecturasPresion: vi.fn().mockResolvedValue({ leyenda: '', desde: hace(60), hasta: hace(0), lecturas: [] }),
        caidas: vi.fn().mockResolvedValue([]),
        alertasSalud: vi.fn().mockResolvedValue([]),
        controlesPresion: vi.fn().mockResolvedValue([]),
        feed: vi.fn().mockResolvedValue([]),
      },
    });
    renderPanel('/personas/a1/salud', controller, endpoints);
    // Primero, la página resuelta (ya no el "Cargando…" de la carga diferida)
    await screen.findByRole('heading', { name: 'Salud de Rosa Pérez' }, { timeout: 5000 });
    expect(await screen.findByRole('heading', { name: 'Ubicación del teléfono' }, { timeout: 5000 })).toBeInTheDocument();
  });
});

describe('caídas sin ubicación: se completan cuando llega', () => {
  const caida = (extra = {}) => ({ id: 'f9', estado: 'notificado', detectado_en: new Date().toISOString(), ubicacion: null, ...extra });

  it('una caída reciente sin ubicación vuelve a consultar; con ubicación, deja de hacerlo', async () => {
    const recargar = vi.fn();
    const { rerender } = renderHook(({ caidas }) => useCompletarUbicacionDeCaidas(caidas, recargar, { cadaMs: 20 }), { initialProps: { caidas: [caida()] } });
    await waitFor(() => expect(recargar).toHaveBeenCalledTimes(1));
    rerender({ caidas: [caida({ ubicacion: { lat: 1, lon: 2 } })] });
    await new Promise((r) => setTimeout(r, 60));
    expect(recargar).toHaveBeenCalledTimes(1);
  });

  it('no consulta por caídas viejas o ya atendidas', async () => {
    const recargar = vi.fn();
    renderHook(() => useCompletarUbicacionDeCaidas([
      caida({ detectado_en: hace(10) }), caida({ id: 'f8', estado: 'resuelto' }),
    ], recargar, { cadaMs: 20 }));
    await new Promise((r) => setTimeout(r, 60));
    expect(recargar).not.toHaveBeenCalled();
  });
});
