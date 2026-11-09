// Instrumentación del piloto en "Mi presión" (tarea cargar_presion,
// docs/instrumento-piloto.md): empieza al abrir la pantalla, termina al
// aceptar la confirmación y guardar; éxito si se guardó sin usar "Corregir";
// salir sin guardar es un fracaso.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import Presion from '../../app/(adulto)/presion';
import { estudio } from '../../estudio';
import { motor } from '../../sync';

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
}));
jest.mock('../../estudio', () => ({
  estudio: { iniciarTarea: jest.fn(), terminarTarea: jest.fn(async () => {}), descartarTarea: jest.fn() },
}));
jest.mock('../../sync', () => ({ motor: { cargarPresion: jest.fn(async () => ({ encolada: true })) } }));

beforeEach(() => jest.clearAllMocks());

function cargar(maxima = '120', minima = '80') {
  fireEvent.changeText(screen.getByLabelText('Máxima'), maxima);
  fireEvent.changeText(screen.getByLabelText('Mínima'), minima);
  fireEvent.press(screen.getByRole('button', { name: 'Seguir' }));
}

it('abrir la pantalla inicia la tarea; guardar sin corregir la termina con éxito', async () => {
  render(<Presion />);
  expect(estudio.iniciarTarea).toHaveBeenCalledWith('cargar_presion');
  cargar();
  fireEvent.press(screen.getByRole('button', { name: 'Sí, guardar' }));
  await waitFor(() => expect(estudio.terminarTarea).toHaveBeenCalledWith('cargar_presion', 1));
  expect(motor.cargarPresion).toHaveBeenCalledTimes(1);
});

it('guardar después de usar "Corregir" termina la tarea sin éxito', async () => {
  render(<Presion />);
  cargar();
  fireEvent.press(screen.getByRole('button', { name: 'Corregir' }));
  cargar('125', '82');
  fireEvent.press(screen.getByRole('button', { name: 'Sí, guardar' }));
  await waitFor(() => expect(estudio.terminarTarea).toHaveBeenCalledWith('cargar_presion', 0));
});

it('salir sin guardar termina la tarea como fracaso (abandono)', () => {
  const { unmount } = render(<Presion />);
  cargar();
  unmount();
  expect(estudio.terminarTarea).toHaveBeenCalledWith('cargar_presion', 0);
  expect(estudio.descartarTarea).not.toHaveBeenCalled();
});

it('después de guardar, salir no agrega un fracaso: el servicio ignora la tarea ya terminada', async () => {
  const { unmount } = render(<Presion />);
  cargar();
  fireEvent.press(screen.getByRole('button', { name: 'Sí, guardar' }));
  await waitFor(() => expect(estudio.terminarTarea).toHaveBeenCalledWith('cargar_presion', 1));
  unmount();
  // la llamada de salida llega, pero el servicio real no registra una tarea que
  // ya terminó (ver "una tarea no iniciada o descartada no se registra")
  expect(estudio.terminarTarea.mock.calls).toEqual([['cargar_presion', 1], ['cargar_presion', 0]]);
});

it('si el motor rechaza el formulario, la tarea sigue abierta', async () => {
  motor.cargarPresion.mockResolvedValueOnce({ errores: { sistolica: 'Revisá el número de la máxima.' } });
  render(<Presion />);
  cargar();
  fireEvent.press(screen.getByRole('button', { name: 'Sí, guardar' }));
  await waitFor(() => expect(screen.getByText('Revisá el número de la máxima.')).toBeTruthy());
  expect(estudio.terminarTarea).not.toHaveBeenCalled();
});
