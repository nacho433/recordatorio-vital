import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@rv/client';
import { CUIDADOR, crearControlador, renderPanel } from '../testing/render';
import { hora } from '../formato';

const hoyA = (h, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
// Siempre en el futuro, sin depender de la hora a la que corre el test
const EN_UNA_HORA = new Date(Date.now() + 3600 * 1000).toISOString();

const REL_ROSA = {
  id: 'r1', adulto_mayor_id: 'a1', adulto_mayor_nombre: 'Rosa Pérez', cuidador_id: 'c1',
  cuidador_nombre: 'Juan Pérez', nivel_permiso: 'lectura', estado: 'activo',
};
const REL_PEND = { ...REL_ROSA, id: 'r2', adulto_mayor_id: 'a2', adulto_mayor_nombre: 'Carlos Gómez', estado: 'pendiente' };

const toma = (id, programado_para, estado) => ({
  id, tipo_origen: 'medicacion', origen_id: 'm1', programado_para, estado,
  confirmado_en: null, canal_confirmacion: null, detalle: { nombre: 'Enalapril', dosis: '10 mg' },
});

function setup(extra = {}) {
  return crearControlador({
    usuarioGuardado: CUIDADOR,
    endpoints: {
      relationships: vi.fn().mockResolvedValue([REL_ROSA, REL_PEND]),
      feed: vi.fn().mockResolvedValue([
        { ...toma('t1', hoyA(8), 'confirmado'), canal_confirmacion: 'voz' },
        toma('t2', hoyA(13), 'omitido'),
        toma('t3', EN_UNA_HORA, 'pendiente'),
      ]),
      medications: vi.fn().mockResolvedValue([
        { id: 'm1', nombre: 'Enalapril', dosis: '10 mg', horarios: [{ id: 'h1', hora: '08:00', dias_semana: [0, 1, 2, 3, 4, 5, 6] }, { id: 'h2', hora: '20:00', dias_semana: [1, 3, 5] }] },
      ]),
      appointments: vi.fn().mockResolvedValue([
        { id: 'c1', titulo: 'Cardiólogo', lugar: 'Hospital Italiano', fecha_hora: '2026-12-01T13:00:00.000Z', estado: 'agendada' },
        { id: 'c2', titulo: 'Cancelada', fecha_hora: '2026-12-02T13:00:00.000Z', estado: 'cancelada' },
      ]),
      invite: vi.fn().mockResolvedValue({ id: 'r3', estado: 'pendiente' }),
      ...extra,
    },
  });
}

describe('dashboard de personas', () => {
  it('muestra cada persona activa con el resumen de hoy', async () => {
    const { controller } = setup();
    renderPanel('/', controller);
    const tarjeta = await screen.findByRole('article', { name: 'Rosa Pérez' });
    const cifras = within(tarjeta).getByRole('list', { name: 'Tomas de hoy' });
    expect(cifras).toHaveTextContent('1 tomadas');
    expect(cifras).toHaveTextContent('1 pendientes');
    expect(cifras).toHaveTextContent('1 sin confirmar');
    expect(within(tarjeta).getByText(`Próxima: Enalapril 10 mg a las ${hora(EN_UNA_HORA)}`)).toBeInTheDocument();
    expect(within(tarjeta).getByText('Solo ver')).toBeInTheDocument();
  });

  it('lista las invitaciones sin aceptar', async () => {
    const { controller } = setup();
    renderPanel('/', controller);
    const seccion = await screen.findByRole('region', { name: 'Esperando que acepten' });
    expect(seccion).toHaveTextContent('Carlos Gómez');
  });

  it('si no se puede leer el día de una persona, lo informa en su tarjeta sin romper el resto', async () => {
    const { controller } = setup({ feed: vi.fn().mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'x')) });
    renderPanel('/', controller);
    const tarjeta = await screen.findByRole('article', { name: 'Rosa Pérez' });
    expect(within(tarjeta).getByRole('alert')).toHaveTextContent('No tenés permiso para hacer esto.');
  });

  it('invitar a una persona por email', async () => {
    const { controller, endpoints } = setup();
    renderPanel('/', controller);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Email de la persona'), 'Carmen@Test.com');
    await user.click(screen.getByLabelText('Ver y ayudar a cargar'));
    await user.click(screen.getByRole('button', { name: 'Enviar invitación' }));
    expect(await screen.findByText(/Invitación enviada/)).toBeInTheDocument();
    expect(endpoints.invite).toHaveBeenCalledWith('carmen@test.com', 'gestion_completa');
  });
});

describe('detalle de una persona', () => {
  it('muestra su día, sus remedios con horarios y sus próximas citas (sin las canceladas)', async () => {
    const { controller, endpoints } = setup();
    renderPanel('/personas/a1', controller);
    expect(await screen.findByRole('heading', { name: 'Rosa Pérez', level: 1 })).toBeInTheDocument();

    const hoy = screen.getByRole('region', { name: 'Hoy' });
    expect(within(hoy).getAllByRole('row')).toHaveLength(4); // encabezado + 3 tomas
    expect(within(hoy).getByText('No se confirmó')).toBeInTheDocument();
    expect(within(hoy).getByText('Tomada (por voz)')).toBeInTheDocument();

    const remedios = screen.getByRole('region', { name: 'Remedios' });
    expect(remedios).toHaveTextContent('08:00 (Todos los días)');
    expect(remedios).toHaveTextContent('20:00 (Lun, Mié, Vie)');

    const citas = screen.getByRole('region', { name: 'Próximas citas y estudios' });
    expect(citas).toHaveTextContent('Cardiólogo');
    expect(citas).not.toHaveTextContent('Cancelada');
    expect(endpoints.appointments).toHaveBeenCalledWith('a1', { from: expect.any(String) });
  });

  it('sin vínculo activo no muestra datos de la persona', async () => {
    const { controller, endpoints } = setup();
    renderPanel('/personas/a2', controller); // invitación pendiente
    expect(await screen.findByRole('heading', { name: 'No tenés acceso a esta persona' })).toBeInTheDocument();
    expect(endpoints.feed).not.toHaveBeenCalledWith('a2', expect.anything());
  });
});

describe('alertas', () => {
  it('lista los avisos con su tipo y estado de entrega', async () => {
    const { controller } = setup({
      notificationLog: vi.fn().mockResolvedValue([
        { id: 'n1', reminder_instance_id: null, estado_entrega: 'entregado', nivel_escalamiento: 1, enviado_en: '2026-10-10T12:00:00Z' },
        { id: 'n2', reminder_instance_id: 'i1', estado_entrega: 'enviado', nivel_escalamiento: 2, enviado_en: '2026-10-10T11:00:00Z' },
      ]),
    });
    renderPanel('/alertas', controller);
    const filas = await screen.findAllByRole('row');
    expect(filas).toHaveLength(3);
    expect(filas[1]).toHaveTextContent('Posible caída');
    expect(filas[1]).toHaveTextContent('Recibido en el teléfono');
    expect(filas[2]).toHaveTextContent('Toma sin confirmar (escalamiento nivel 2)');
  });

  it('sin alertas lo dice', async () => {
    const { controller } = setup();
    renderPanel('/alertas', controller);
    expect(await screen.findByText('No recibiste alertas.')).toBeInTheDocument();
  });
});
