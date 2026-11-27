// Pantalla "Agendar con la voz" (5b, V.3): la conversación real con adaptadores
// falsos; el aviso de resultado y la vuelta a "Hoy"
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@rv/client';
import { router } from 'expo-router';
import { AvisoProvider } from '../../ui/aviso';
import { PantallaAgendarVoz } from '../../app/(adulto)/agendar-voz';
import { createAgendaPorVoz } from '../../voz/agendaPorVoz';
import { motor } from '../../sync';

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
}));

// La conexión real (motor y gateway) no se usa: la pantalla recibe la agenda
jest.mock('../../voz', () => ({ crearAgendaReal: jest.fn() }));
// Al guardar se trae lo nuevo del servidor (Hoy y alarmas sin recargar a mano)
jest.mock('../../sync', () => ({ motor: { sincronizar: jest.fn(async () => {}) } }));

const AHORA = () => new Date(2026, 10, 25, 10, 0);

function agendaCon(respuestas, guardar = jest.fn(async () => {})) {
  const guion = respuestas.map((f) => ({ alternativas: [f] }));
  const tts = { hablar: jest.fn(async () => {}), detener: jest.fn() };
  const stt = {
    disponibilidad: async () => ({ disponible: true, idioma: 'es-US' }),
    pedirPermiso: async () => true,
    escuchar: jest.fn(async () => guion.shift() ?? { alternativas: [] }),
    cancelar: jest.fn(),
  };
  const crear = () => createAgendaPorVoz({ tts, stt, guardarMedicacion: guardar, guardarCita: guardar, ahora: AHORA });
  return { crear, guardar, stt };
}

const montar = (crear) => render(<AvisoProvider><PantallaAgendarVoz crearAgenda={crear} /></AvisoProvider>);

beforeEach(() => { jest.clearAllMocks(); });

describe('agendar con la voz', () => {
  it('al guardar muestra el aviso verde y vuelve a "Hoy"', async () => {
    const { crear, guardar } = agendaCon(['medicación', 'Enalapril a las 8 de la mañana', 'sí']);
    montar(crear);
    expect(await screen.findByText('Remedio agendado')).toBeTruthy();
    expect(screen.getByTestId('aviso-exito')).toBeTruthy();
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(guardar).toHaveBeenCalledWith({ nombre: 'Enalapril', horarios: ['08:00'] });
    expect(motor.sincronizar).toHaveBeenCalledTimes(1);
  });

  it('una cita guardada dice "Cita agendada"', async () => {
    const { crear } = agendaCon(['turno con el dentista el martes a las 10 de la mañana', 'sí']);
    montar(crear);
    expect(await screen.findByText('Cita agendada')).toBeTruthy();
  });

  it('sin red: aviso rojo, se queda y ofrece el formulario y reintentar', async () => {
    const { crear } = agendaCon(['medicación', 'Enalapril a las 8 de la mañana', 'sí'], jest.fn(async () => { throw new ApiError(0, 'NETWORK', 'x'); }));
    montar(crear);
    expect(await screen.findByText('Sin conexión. Probá de nuevo más tarde')).toBeTruthy();
    expect(screen.getByTestId('aviso-error')).toBeTruthy();
    expect(motor.sincronizar).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Cargar el remedio con el formulario' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Volver a intentar con la voz' })).toBeTruthy();
    // un remedio: no ofrece el formulario de turnos
    expect(screen.queryByRole('button', { name: 'Cargar el turno con el formulario' })).toBeNull();
    expect(router.back).not.toHaveBeenCalled();
  });

  it('desde el formulario ofrecido se pasa a cargarlo a mano', async () => {
    const { crear } = agendaCon(['medicación', 'vitamina D cada 2 días']);
    montar(crear);
    fireEvent.press(await screen.findByRole('button', { name: 'Cargar el remedio con el formulario' }));
    expect(router.replace).toHaveBeenCalledWith('/medicamento-nuevo');
  });

  it('"Cancelar" corta la voz y vuelve sin guardar', async () => {
    const { crear, guardar, stt } = agendaCon([]);
    // la escucha queda abierta hasta que se toca un botón
    let soltar;
    stt.escuchar.mockImplementation(() => new Promise((r) => { soltar = r; }));
    stt.cancelar.mockImplementation(() => soltar?.({ alternativas: [] }));
    montar(crear);
    const cancelar = await screen.findByRole('button', { name: 'Cancelar' });
    await act(async () => { fireEvent.press(cancelar); });
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(guardar).not.toHaveBeenCalled();
  });
});
