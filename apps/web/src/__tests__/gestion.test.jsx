import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError, fechaISOLocal } from '@rv/client';
import { CUIDADOR, crearControlador, renderPanel } from '../testing/render';

const rel = (nivel_permiso) => ({
  id: 'r1', adulto_mayor_id: 'a1', adulto_mayor_nombre: 'Rosa Pérez', cuidador_id: 'c1',
  cuidador_nombre: 'Juan Pérez', nivel_permiso, estado: 'activo',
});
const REMEDIO = { id: 'm1', nombre: 'Enalapril', dosis: '10 mg', instrucciones: null, fecha_inicio: null, fecha_fin: null, horarios: [{ id: 'h1', hora: '08:00', dias_semana: [0, 1, 2, 3, 4, 5, 6] }] };
const CITA = { id: 'ci1', categoria: 'consulta', titulo: 'Cardiólogo', lugar: 'Hospital', profesional_especialidad: null, notas: null, fecha_hora: '2026-12-01T13:00:00.000Z', estado: 'agendada' };
const GLOBALES = [
  { id: 'g1', user_id: null, condicion: 'caida_detectada', demora_minutos: 0, accion: 'notificar_cuidadores' },
  { id: 'g2', user_id: null, condicion: 'cita_proxima', demora_minutos: 0, accion: 'notificar_usuario' },
  { id: 'g3', user_id: null, condicion: 'toma_omitida', demora_minutos: 0, accion: 'notificar_cuidadores' },
];

function setup(nivel = 'gestion_completa', extra = {}) {
  return crearControlador({
    usuarioGuardado: CUIDADOR,
    endpoints: {
      relationships: vi.fn().mockResolvedValue([rel(nivel)]),
      feed: vi.fn().mockResolvedValue([]),
      medications: vi.fn().mockResolvedValue([REMEDIO]),
      appointments: vi.fn().mockResolvedValue([CITA]),
      createMedication: vi.fn().mockResolvedValue({}),
      updateMedication: vi.fn().mockResolvedValue({}),
      deactivateMedication: vi.fn().mockResolvedValue(null),
      createAppointment: vi.fn().mockResolvedValue({}),
      updateAppointment: vi.fn().mockResolvedValue({}),
      cancelAppointment: vi.fn().mockResolvedValue({}),
      escalationRules: vi.fn().mockResolvedValue({ propias: [], globales: GLOBALES }),
      createEscalationRule: vi.fn().mockResolvedValue({}),
      updateEscalationRule: vi.fn().mockResolvedValue({}),
      deleteEscalationRule: vi.fn().mockResolvedValue(null),
      ...extra,
    },
  });
}

beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true); });
afterEach(() => { vi.restoreAllMocks(); });

describe('permisos en la interfaz', () => {
  it('con gestion_completa ofrece agregar, editar y dar de baja', async () => {
    const { controller } = setup('gestion_completa');
    renderPanel('/personas/a1', controller);
    await screen.findByRole('heading', { name: 'Rosa Pérez', level: 1 });
    expect(screen.getByRole('link', { name: 'Agregar remedio' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar Enalapril' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dar de baja Enalapril' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Agregar cita' })).toBeInTheDocument();
  });

  it('con lectura no ofrece ninguna acción de cambio', async () => {
    const { controller } = setup('lectura');
    renderPanel('/personas/a1', controller);
    await screen.findByRole('heading', { name: 'Rosa Pérez', level: 1 });
    expect(screen.queryByRole('link', { name: /Agregar|Editar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Dar de baja|Cancelar/ })).not.toBeInTheDocument();
  });

  it('con lectura, entrar directo al formulario muestra que no hay permiso', async () => {
    const { controller, endpoints } = setup('lectura');
    renderPanel('/personas/a1/remedios/nuevo', controller);
    expect(await screen.findByRole('heading', { name: 'No tenés permiso para hacer cambios' })).toBeInTheDocument();
    expect(endpoints.createMedication).not.toHaveBeenCalled();
  });
});

describe('remedios', () => {
  it('agregar: arma el cuerpo con horarios y días', async () => {
    const { controller, endpoints } = setup();
    renderPanel('/personas/a1/remedios/nuevo', controller);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Nombre del remedio'), 'Metformina');
    await user.type(screen.getByLabelText('Dosis indicada por el médico (opcional)'), '500 mg');
    // solo lunes, miércoles y viernes
    const dias = screen.getByRole('group', { name: 'Días del horario 1' });
    for (const d of ['Mar', 'Jue', 'Sáb', 'Dom']) await user.click(within(dias).getByLabelText(d));
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(endpoints.createMedication).toHaveBeenCalledWith('a1', {
      nombre: 'Metformina', dosis: '500 mg', horarios: [{ hora: '08:00', dias_semana: [1, 3, 5] }],
    });
    expect(await screen.findByRole('heading', { name: 'Rosa Pérez', level: 1 })).toBeInTheDocument();
  });

  it('editar: carga los datos actuales y guarda los cambios', async () => {
    const { controller, endpoints } = setup();
    renderPanel('/personas/a1/remedios/m1', controller);
    const user = userEvent.setup();
    const dosis = await screen.findByLabelText('Dosis indicada por el médico (opcional)');
    expect(dosis).toHaveValue('10 mg');
    await user.clear(dosis);
    await user.type(dosis, '20 mg');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(endpoints.updateMedication).toHaveBeenCalledWith('a1', 'm1', expect.objectContaining({ nombre: 'Enalapril', dosis: '20 mg' }));
  });

  it('valida antes de enviar', async () => {
    const { controller, endpoints } = setup();
    renderPanel('/personas/a1/remedios/nuevo', controller);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Guardar' }));
    expect(screen.getByText('Escribí el nombre del medicamento.')).toBeInTheDocument();
    expect(endpoints.createMedication).not.toHaveBeenCalled();
  });

  it('dar de baja pide confirmación', async () => {
    const { controller, endpoints } = setup();
    renderPanel('/personas/a1', controller);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Dar de baja Enalapril' }));
    expect(window.confirm).toHaveBeenCalled();
    expect(endpoints.deactivateMedication).toHaveBeenCalledWith('a1', 'm1');
  });

  it('si el servidor rechaza el cambio, lo informa', async () => {
    const { controller } = setup('gestion_completa', {
      createMedication: vi.fn().mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'x')),
    });
    renderPanel('/personas/a1/remedios/nuevo', controller);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Nombre del remedio'), 'X');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No tenés permiso para hacer esto.');
  });
});

describe('tratamientos por un tiempo (5c)', () => {
  const dia = (n) => { const d = new Date(); return fechaISOLocal(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
  const corta = (iso) => { const [, m, d] = iso.split('-'); return `${Number(d)}/${Number(m)}`; };

  it('en curso: muestra el período, sin "terminado"', async () => {
    const remedio = { ...REMEDIO, nombre: 'Omeprazol', fecha_inicio: dia(0), fecha_fin: dia(13) };
    const { controller } = setup('lectura', { medications: vi.fn().mockResolvedValue([remedio]) });
    renderPanel('/personas/a1', controller);
    expect(await screen.findByText(`Del ${corta(dia(0))} al ${corta(dia(13))}`)).toBeInTheDocument();
    expect(screen.queryByText('Tratamiento terminado')).not.toBeInTheDocument();
  });

  it('después del último día: "Tratamiento terminado", y el remedio sigue en la lista', async () => {
    const remedio = { ...REMEDIO, nombre: 'Amoxicilina', fecha_inicio: dia(-14), fecha_fin: dia(-1) };
    const { controller } = setup('gestion_completa', { medications: vi.fn().mockResolvedValue([remedio]) });
    renderPanel('/personas/a1', controller);
    expect(await screen.findByText('Tratamiento terminado')).toBeInTheDocument();
    expect(screen.getByText('Amoxicilina')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar Amoxicilina' })).toBeInTheDocument();
  });

  it('sin fechas no muestra período (como hasta ahora)', async () => {
    const { controller } = setup('lectura');
    renderPanel('/personas/a1', controller);
    await screen.findByText('Enalapril');
    expect(screen.queryByText(/^(Del|Hasta el|Desde el) /)).not.toBeInTheDocument();
  });
});

describe('citas', () => {
  it('agregar una cita con fecha y hora locales', async () => {
    const { controller, endpoints } = setup();
    renderPanel('/personas/a1/citas/nueva', controller);
    const user = userEvent.setup();
    await user.click(await screen.findByLabelText('Estudio'));
    await user.type(screen.getByLabelText('¿De qué es?'), 'Ecografía');
    await user.type(screen.getByLabelText('Fecha'), '2026-11-20');
    await user.type(screen.getByLabelText('Hora'), '09:30');
    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(endpoints.createAppointment).toHaveBeenCalledWith('a1', {
      categoria: 'estudio', titulo: 'Ecografía', fecha_hora: new Date(2026, 10, 20, 9, 30).toISOString(),
    });
  });

  it('cancelar una cita', async () => {
    const { controller, endpoints } = setup();
    renderPanel('/personas/a1', controller);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Cancelar Cardiólogo' }));
    expect(endpoints.cancelAppointment).toHaveBeenCalledWith('a1', 'ci1');
  });
});

describe('avisos (escalation_rules de la Fase 2.5)', () => {
  it('muestra las reglas del sistema, incluidas las caídas, sin opciones de edición', async () => {
    const { controller } = setup();
    renderPanel('/personas/a1/avisos', controller);
    const sistema = await screen.findByRole('region', { name: 'Reglas del sistema' });
    expect(sistema).toHaveTextContent('Se detecta una posible caída');
    expect(within(sistema).queryByRole('button')).not.toBeInTheDocument();
  });

  it('agregar una regla envía exactamente condicion, demora_minutos y accion', async () => {
    const { controller, endpoints } = setup();
    renderPanel('/personas/a1/avisos', controller);
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Cuándo'), 'toma_omitida');
    await user.selectOptions(screen.getByLabelText('A quién avisar'), 'notificar_cuidadores');
    const espera = screen.getByLabelText('Esperar (minutos, 0 = enseguida)');
    await user.clear(espera);
    await user.type(espera, '30');
    await user.click(screen.getByRole('button', { name: 'Agregar regla' }));
    expect(endpoints.createEscalationRule).toHaveBeenCalledWith('a1', {
      condicion: 'toma_omitida', demora_minutos: 30, accion: 'notificar_cuidadores',
    });
  });

  it('las caídas no aparecen como opción para reglas propias', async () => {
    const { controller } = setup();
    renderPanel('/personas/a1/avisos', controller);
    const cuando = await screen.findByLabelText('Cuándo');
    expect(within(cuando).queryByRole('option', { name: /caída/ })).not.toBeInTheDocument();
  });

  it('editar y borrar una regla propia; la global queda marcada como reemplazada', async () => {
    const { controller, endpoints } = setup('gestion_completa', {
      escalationRules: vi.fn().mockResolvedValue({
        propias: [{ id: 'p1', user_id: 'a1', condicion: 'toma_omitida', demora_minutos: 15, accion: 'notificar_usuario' }],
        globales: GLOBALES,
      }),
    });
    renderPanel('/personas/a1/avisos', controller);
    const user = userEvent.setup();
    const propias = await screen.findByRole('region', { name: 'Reglas propias' });
    expect(propias).toHaveTextContent('después de 15 minutos');
    expect(screen.getByRole('region', { name: 'Reglas del sistema' })).toHaveTextContent('reemplazada por reglas propias');

    await user.click(within(propias).getByRole('button', { name: 'Editar' }));
    const espera = within(propias).getByLabelText('Esperar (minutos, 0 = enseguida)');
    await user.clear(espera);
    await user.type(espera, '20');
    await user.click(within(propias).getByRole('button', { name: 'Guardar cambios' }));
    expect(endpoints.updateEscalationRule).toHaveBeenCalledWith('a1', 'p1', {
      condicion: 'toma_omitida', demora_minutos: 20, accion: 'notificar_usuario',
    });

    await user.click(await within(screen.getByRole('region', { name: 'Reglas propias' })).findByRole('button', { name: 'Borrar' }));
    expect(endpoints.deleteEscalationRule).toHaveBeenCalledWith('a1', 'p1');
  });

  it('con lectura se ven las reglas pero no se pueden cambiar', async () => {
    const { controller } = setup('lectura');
    renderPanel('/personas/a1/avisos', controller);
    expect(await screen.findByText('Con tu permiso podés ver las reglas, pero no cambiarlas.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Agregar regla' })).not.toBeInTheDocument();
  });
});
