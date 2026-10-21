// Fase 8.3: "Tamaño y contraste en su teléfono" en el detalle de la persona
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@rv/client';
import { CUIDADOR, crearControlador, renderPanel } from '../testing/render';

const rel = (nivel_permiso) => ({
  id: 'r1', adulto_mayor_id: 'a1', adulto_mayor_nombre: 'Rosa Pérez', cuidador_id: 'c1',
  cuidador_nombre: 'Juan Pérez', nivel_permiso, estado: 'activo',
});
const ASISTIDO = { nivel_soporte: 'asistido', escala_fuente: '1.25', nivel_contraste: 'alto', densidad: 'amplia', ajuste_manual: false, updated_at: '2026-10-20T12:00:00.000Z' };

function setup(nivel, extra = {}) {
  return crearControlador({
    usuarioGuardado: CUIDADOR,
    endpoints: {
      relationships: vi.fn().mockResolvedValue([rel(nivel)]),
      feed: vi.fn().mockResolvedValue([]),
      medications: vi.fn().mockResolvedValue([]),
      appointments: vi.fn().mockResolvedValue([]),
      perfilAccesibilidadDe: vi.fn().mockResolvedValue(ASISTIDO),
      guardarPerfilAccesibilidadDe: vi.fn().mockImplementation(async (id, p) => ({ ...p, updated_at: '2026-10-20T13:00:00.000Z' })),
      ...extra,
    },
  });
}

async function seccion() {
  return within((await screen.findByRole('heading', { name: 'Tamaño y contraste en su teléfono' })).closest('section'));
}

beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true); });
afterEach(() => { vi.restoreAllMocks(); });

describe('tamaño y contraste en su teléfono', () => {
  it('con lectura: muestra el nivel, sus valores y que la persona puede revertirlo, sin selector', async () => {
    const { controller, endpoints } = setup('lectura');
    renderPanel('/personas/a1', controller);
    const s = await seccion();
    expect(await s.findByText('Asistido')).toBeInTheDocument();
    expect(s.getByText(/Letra: 125 %/)).toBeInTheDocument();
    expect(s.getByText(/Contraste: alto/)).toBeInTheDocument();
    expect(s.getByText(/la app puede sugerirle/i)).toBeInTheDocument();
    expect(s.getByText(/Rosa Pérez siempre puede volver a cambiarlo desde su teléfono/)).toBeInTheDocument();
    expect(s.queryByRole('radio')).not.toBeInTheDocument();
    expect(s.queryByRole('button', { name: 'Guardar nivel' })).not.toBeInTheDocument();
    expect(endpoints.perfilAccesibilidadDe).toHaveBeenCalledWith('a1');
  });

  it('con gestion_completa: cambia el nivel como ajuste manual, con confirmación', async () => {
    const { controller, endpoints } = setup('gestion_completa');
    renderPanel('/personas/a1', controller);
    const s = await seccion();
    const user = userEvent.setup();
    const guardar = await s.findByRole('button', { name: 'Guardar nivel' });
    expect(guardar).toBeDisabled(); // sin cambios, nada que guardar

    await user.click(s.getByRole('radio', { name: 'Máximo' }));
    endpoints.perfilAccesibilidadDe.mockResolvedValue({ ...ASISTIDO, nivel_soporte: 'maximo', escala_fuente: '1.50', ajuste_manual: true });
    await user.click(guardar);

    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/Rosa Pérez puede volver a cambiarlo cuando quiera/));
    expect(endpoints.guardarPerfilAccesibilidadDe).toHaveBeenCalledWith('a1', {
      nivel_soporte: 'maximo', escala_fuente: 1.5, nivel_contraste: 'alto', densidad: 'amplia', ajuste_manual: true,
    });
    expect(await s.findByText(/Le llega a su teléfono la próxima vez que se conecte/)).toBeInTheDocument();
    expect(await s.findByText('Máximo', { selector: 'strong' })).toBeInTheDocument();
    expect(s.getByText(/Se eligió a mano/)).toBeInTheDocument();
  });

  it('si cancela la confirmación, no cambia nada', async () => {
    const { controller, endpoints } = setup('gestion_completa');
    window.confirm.mockReturnValue(false);
    renderPanel('/personas/a1', controller);
    const s = await seccion();
    const user = userEvent.setup();
    await user.click(await s.findByRole('radio', { name: 'Estándar' }));
    await user.click(s.getByRole('button', { name: 'Guardar nivel' }));
    expect(endpoints.guardarPerfilAccesibilidadDe).not.toHaveBeenCalled();
  });

  it('un rechazo del servidor (permiso quitado) se muestra en lenguaje simple', async () => {
    const { controller } = setup('gestion_completa', {
      guardarPerfilAccesibilidadDe: vi.fn().mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'x')),
    });
    renderPanel('/personas/a1', controller);
    const s = await seccion();
    const user = userEvent.setup();
    await user.click(await s.findByRole('radio', { name: 'Máximo' }));
    await user.click(s.getByRole('button', { name: 'Guardar nivel' }));
    expect(await s.findByRole('alert')).toBeInTheDocument();
  });

  it('si el perfil no carga, el resto del detalle sigue visible', async () => {
    const { controller } = setup('lectura', { perfilAccesibilidadDe: vi.fn().mockRejectedValue(new ApiError(502, 'BAD_GATEWAY', 'x')) });
    renderPanel('/personas/a1', controller);
    const s = await seccion();
    expect(await s.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hoy' })).toBeInTheDocument();
  });
});
