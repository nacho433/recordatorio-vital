// Formularios de alta (remedio y cita): muestran el aviso de resultado (5b, V.1)
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@rv/client';
import { AuthProvider } from '@rv/client/react';
import { AvisoProvider } from '../../ui/aviso';
import MedicamentoNuevo from '../../app/(adulto)/medicamento-nuevo';
import CitaNueva from '../../app/(adulto)/cita-nueva';
import { endpoints } from '../../services';
import { router } from 'expo-router';

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { back: jest.fn(), push: jest.fn() },
}));
jest.mock('../../services', () => ({
  endpoints: { createMedication: jest.fn(), createAppointment: jest.fn() },
}));
jest.mock('../../estudio', () => ({ estudio: { iniciarTarea: jest.fn(), terminarTarea: jest.fn(async () => {}) } }));

const ESTADO = { status: 'signedIn', user: { id: 'u1', rol: 'adulto_mayor' } };
const controller = {
  getState: () => ESTADO,
  subscribe: () => () => {}, restore: async () => {}, signIn: jest.fn(), signUp: jest.fn(), signOut: jest.fn(),
};
const montar = (ui) => render(<AuthProvider controller={controller}><AvisoProvider>{ui}</AvisoProvider></AuthProvider>);

beforeEach(() => { jest.clearAllMocks(); });

describe('alta de remedio', () => {
  it('al guardar muestra el aviso verde y vuelve', async () => {
    endpoints.createMedication.mockResolvedValue({ id: 'm1' });
    montar(<MedicamentoNuevo />);
    fireEvent.changeText(screen.getByLabelText('Nombre del remedio'), 'Enalapril');
    fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Remedio agendado')).toBeTruthy();
    expect(screen.getByTestId('aviso-exito')).toBeTruthy();
    expect(router.back).toHaveBeenCalled();
  });

  it('sin red muestra el aviso rojo y no vuelve', async () => {
    endpoints.createMedication.mockRejectedValue(new ApiError(0, 'NETWORK', 'x'));
    montar(<MedicamentoNuevo />);
    fireEvent.changeText(screen.getByLabelText('Nombre del remedio'), 'Enalapril');
    fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Sin conexión. Probá de nuevo más tarde')).toBeTruthy();
    expect(screen.getByTestId('aviso-error')).toBeTruthy();
    expect(router.back).not.toHaveBeenCalled();
  });

  it('con datos inválidos no llama al servidor ni muestra aviso', async () => {
    montar(<MedicamentoNuevo />);
    fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(endpoints.createMedication).not.toHaveBeenCalled());
    expect(screen.queryByTestId('aviso-exito')).toBeNull();
    expect(screen.queryByTestId('aviso-error')).toBeNull();
  });
});

describe('alta de cita', () => {
  it('si el servidor falla muestra "No se pudo agendar"', async () => {
    endpoints.createAppointment.mockRejectedValue(new ApiError(500, 'INTERNAL', 'x'));
    montar(<CitaNueva />);
    fireEvent.changeText(screen.getByLabelText('¿De qué es?'), 'Dentista');
    // fuera de Android, fecha y hora son campos de texto (CampoFechaHora)
    fireEvent.changeText(screen.getByLabelText('Fecha'), '2030-01-10');
    fireEvent.changeText(screen.getByLabelText('Hora'), '10:30');
    fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('No se pudo agendar')).toBeTruthy();
  });
});
