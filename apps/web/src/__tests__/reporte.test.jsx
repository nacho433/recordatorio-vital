import { beforeAll, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CUIDADOR, crearControlador, renderPanel } from '../testing/render';

const rel = { id: 'r1', adulto_mayor_id: 'a1', adulto_mayor_nombre: 'Rosa Pérez', cuidador_id: 'c1', nivel_permiso: 'lectura', estado: 'activo' };

const dia = (fecha, confirmadas, omitidas, pendientes = 0) => ({
  fecha, confirmadas, omitidas, pendientes,
  porcentaje: confirmadas + omitidas ? Math.round((confirmadas * 100) / (confirmadas + omitidas)) : null,
});

const SEMANA = {
  zona_horaria: 'America/Argentina/Buenos_Aires', desde: '2026-10-04', hasta: '2026-10-10',
  dias: [dia('2026-10-04', 2, 0), dia('2026-10-05', 1, 1), dia('2026-10-06', 0, 0), dia('2026-10-07', 2, 0), dia('2026-10-08', 2, 0), dia('2026-10-09', 1, 1), dia('2026-10-10', 1, 0, 1)],
  total: { confirmadas: 9, confirmadas_por_voz: 4, confirmadas_por_toque: 5, omitidas: 2, pendientes: 1, porcentaje: 82 },
  dias_con_tomas_sin_confirmar: 2,
};
const MES = {
  ...SEMANA, desde: '2026-09-11',
  dias: Array.from({ length: 30 }, (_, i) => dia(`2026-09-${String(11 + i).padStart(2, '0')}`, 2, i % 5 === 0 ? 1 : 0)),
  total: { confirmadas: 60, confirmadas_por_voz: 0, confirmadas_por_toque: 60, omitidas: 6, pendientes: 0, porcentaje: 91 },
};

function setup(extra = {}) {
  return crearControlador({
    usuarioGuardado: CUIDADOR,
    endpoints: {
      relationships: vi.fn().mockResolvedValue([rel]),
      adherencia: vi.fn().mockImplementation(async (id, dias) => (dias === 7 ? SEMANA : MES)),
      ...extra,
    },
  });
}

// La página se carga de forma diferida (lazy) y trae la librería de gráficos.
// Se precarga una vez para que la primera prueba no dependa de cuánto tarde
// esa carga cuando la suite completa corre en paralelo.
beforeAll(async () => { await import('../paginas/Reporte'); }, 60000);

describe('reporte de adherencia', { timeout: 20000 }, () => {
  it('muestra los indicadores de 7 y 30 días con su base', async () => {
    const { controller, endpoints } = setup();
    renderPanel('/personas/a1/reporte', controller);
    expect(await screen.findByRole('heading', { name: 'Reporte de Rosa Pérez' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('82%')).toBeInTheDocument();
    expect(screen.getByText('9 de 11 tomas confirmadas')).toBeInTheDocument();
    expect(screen.getByText('91%')).toBeInTheDocument();
    // canal de confirmación (reminder_instances.canal_confirmacion)
    expect(screen.getByText('Confirmadas por voz: 4 de 9')).toBeInTheDocument();
    expect(screen.getByText('Confirmadas por voz: 0 de 60')).toBeInTheDocument();
    expect(endpoints.adherencia).toHaveBeenCalledWith('a1', 7);
    expect(endpoints.adherencia).toHaveBeenCalledWith('a1', 30);
  });

  it('aclara que no es una evaluación médica', async () => {
    const { controller } = setup();
    renderPanel('/personas/a1/reporte', controller);
    expect(await screen.findByText(/No es una evaluación médica/, {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('ofrece los datos como tabla (alternativa accesible al gráfico) y cambia de período', async () => {
    const { controller } = setup();
    renderPanel('/personas/a1/reporte', controller);
    await screen.findByRole('heading', { name: 'Reporte de Rosa Pérez' }, { timeout: 5000 });
    const tabla = screen.getByRole('table', { name: 'Tomas por día' });
    expect(within(tabla).getAllByRole('row')).toHaveLength(8); // encabezado + 7 días
    expect(within(tabla).getByRole('row', { name: /06\/10/ })).toHaveTextContent('—'); // día sin tomas

    await userEvent.setup().click(screen.getByLabelText('30 días'));
    expect(within(screen.getByRole('table', { name: 'Tomas por día' })).getAllByRole('row')).toHaveLength(31);
  });

  it('sin tomas resueltas no muestra un porcentaje engañoso', async () => {
    const vacio = { ...SEMANA, dias: [dia('2026-10-10', 0, 0, 2)], total: { confirmadas: 0, omitidas: 0, pendientes: 2, porcentaje: null } };
    const { controller } = setup({ adherencia: vi.fn().mockResolvedValue(vacio) });
    renderPanel('/personas/a1/reporte', controller);
    expect(await screen.findAllByText('Sin tomas para medir', {}, { timeout: 5000 })).toHaveLength(2);
  });

  it('sin vínculo no muestra datos', async () => {
    const { controller, endpoints } = setup({ relationships: vi.fn().mockResolvedValue([]) });
    renderPanel('/personas/a1/reporte', controller);
    expect(await screen.findByText('No tenés acceso a esta persona.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(endpoints.adherencia).not.toHaveBeenCalled();
  });
});
