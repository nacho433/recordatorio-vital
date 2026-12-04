// Formularios de alta (remedio y cita): muestran el aviso de resultado (5b, V.1)
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@rv/client';
import { AuthProvider } from '@rv/client/react';
import { AvisoProvider } from '../../ui/aviso';
import MedicamentoNuevo from '../../app/(adulto)/medicamento-nuevo';
import CitaNueva from '../../app/(adulto)/cita-nueva';
import { endpoints } from '../../services';
import { router } from 'expo-router';
import { motor } from '../../sync';

jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  router: { back: jest.fn(), push: jest.fn() },
}));
jest.mock('../../services', () => ({
  endpoints: { createMedication: jest.fn(), createAppointment: jest.fn() },
}));
// Al guardar bien se trae lo nuevo del servidor (Hoy y alarmas sin recargar a mano)
jest.mock('../../sync', () => ({ motor: { sincronizar: jest.fn(async () => {}) } }));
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
    expect(motor.sincronizar).toHaveBeenCalledTimes(1);
  });

  it('si la sincronización falla, igual vuelve con el aviso verde', async () => {
    endpoints.createMedication.mockResolvedValue({ id: 'm1' });
    motor.sincronizar.mockRejectedValueOnce(new Error('sin red'));
    montar(<MedicamentoNuevo />);
    fireEvent.changeText(screen.getByLabelText('Nombre del remedio'), 'Enalapril');
    fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Remedio agendado')).toBeTruthy();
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
    expect(motor.sincronizar).not.toHaveBeenCalled();
  });

  it('sin elegir duración guarda sin fecha de fin, como siempre (5c, D3)', async () => {
    endpoints.createMedication.mockResolvedValue({ id: 'm1' });
    montar(<MedicamentoNuevo />);
    fireEvent.changeText(screen.getByLabelText('Nombre del remedio'), 'Enalapril');
    expect(screen.getByRole('radio', { name: 'Sin fecha de fin' }).props.accessibilityState.selected).toBe(true);
    fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(endpoints.createMedication).toHaveBeenCalled());
    const cuerpo = endpoints.createMedication.mock.calls[0][1];
    expect(cuerpo).not.toHaveProperty('fecha_inicio');
    expect(cuerpo).not.toHaveProperty('fecha_fin');
  });

  describe('por un tiempo (5c)', () => {
    beforeEach(() => {
      jest.useFakeTimers({ doNotFake: ['setTimeout', 'setInterval', 'nextTick', 'setImmediate', 'clearTimeout', 'clearInterval'] });
      jest.setSystemTime(new Date(2026, 11, 4, 10, 0));
    });
    afterEach(() => { jest.useRealTimers(); });

    it('"Omeprazol por 2 semanas": muestra la última toma y manda las fechas (empieza hoy)', async () => {
      endpoints.createMedication.mockResolvedValue({ id: 'm1' });
      montar(<MedicamentoNuevo />);
      fireEvent.changeText(screen.getByLabelText('Nombre del remedio'), 'Omeprazol');
      fireEvent.press(screen.getByRole('radio', { name: 'Por un tiempo' }));
      fireEvent.changeText(screen.getByLabelText('¿Cuántos?'), '2');
      fireEvent.press(screen.getByRole('radio', { name: 'Semanas' }));
      expect(screen.getByText('Empieza hoy. Última toma: jueves 17 de diciembre.')).toBeTruthy();
      fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
      await waitFor(() => expect(endpoints.createMedication).toHaveBeenCalledWith('u1', {
        nombre: 'Omeprazol', fecha_inicio: '2026-12-04', fecha_fin: '2026-12-17', horarios: [{ hora: '08:00' }],
      }));
    });

    it('sin la cantidad no guarda y lo pide', async () => {
      montar(<MedicamentoNuevo />);
      fireEvent.changeText(screen.getByLabelText('Nombre del remedio'), 'Omeprazol');
      fireEvent.press(screen.getByRole('radio', { name: 'Por un tiempo' }));
      fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
      expect(await screen.findByText('¿Por cuántos días o semanas?')).toBeTruthy();
      expect(endpoints.createMedication).not.toHaveBeenCalled();
    });

    it('el campo de cantidad solo acepta números', () => {
      montar(<MedicamentoNuevo />);
      fireEvent.press(screen.getByRole('radio', { name: 'Por un tiempo' }));
      fireEvent.changeText(screen.getByLabelText('¿Cuántos?'), '1o4');
      expect(screen.getByLabelText('¿Cuántos?').props.value).toBe('14');
    });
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
  it('al guardar muestra el aviso verde, trae la cita y vuelve', async () => {
    endpoints.createAppointment.mockResolvedValue({ id: 'c1' });
    montar(<CitaNueva />);
    fireEvent.changeText(screen.getByLabelText('¿De qué es?'), 'Dentista');
    fireEvent.changeText(screen.getByLabelText('Fecha'), '2030-01-10');
    fireEvent.changeText(screen.getByLabelText('Hora'), '10:30');
    fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Cita agendada')).toBeTruthy();
    expect(motor.sincronizar).toHaveBeenCalledTimes(1);
    expect(router.back).toHaveBeenCalled();
  });

  it('si el servidor falla muestra "No se pudo agendar"', async () => {
    endpoints.createAppointment.mockRejectedValue(new ApiError(500, 'INTERNAL', 'x'));
    montar(<CitaNueva />);
    fireEvent.changeText(screen.getByLabelText('¿De qué es?'), 'Dentista');
    // fuera de Android, fecha y hora son campos de texto (CampoFechaHora)
    fireEvent.changeText(screen.getByLabelText('Fecha'), '2030-01-10');
    fireEvent.changeText(screen.getByLabelText('Hora'), '10:30');
    fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('No se pudo agendar')).toBeTruthy();
    expect(motor.sincronizar).not.toHaveBeenCalled();
  });
});
