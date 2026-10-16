import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { PedidoDeAyuda } from '../PedidoDeAyuda';
import { ExplicacionAyuda } from '../ExplicacionAyuda';
import { ubicacionActual, pedirPermiso } from '../ubicacion';

const JUAN = { nombre: 'Juan', telefono: '+54 11 5555-1111' };

function montar(props = {}) {
  const p = {
    pedirAyuda: jest.fn(async () => ({ enviada: true })),
    obtenerUbicacion: jest.fn(async () => null),
    acompanantes: jest.fn(async () => [JUAN]),
    llamar: jest.fn(),
    onCerrar: jest.fn(),
    ...props,
  };
  render(<PedidoDeAyuda {...p} />);
  return p;
}

describe('pedido de ayuda: confirmación por segundo toque', () => {
  it('abrir la pantalla no pide ayuda: hace falta confirmar', async () => {
    const p = montar();
    expect(screen.getByText('¿Pedir ayuda?')).toBeTruthy();
    expect(p.pedirAyuda).not.toHaveBeenCalled();
    fireEvent.press(screen.getByRole('button', { name: 'Sí, pedir ayuda' }));
    expect(await screen.findByText(/Avisamos a tus acompañantes/)).toBeTruthy();
    expect(p.pedirAyuda).toHaveBeenCalledTimes(1);
  });

  it('"No, fue sin querer" cierra sin pedir ayuda', () => {
    const p = montar();
    fireEvent.press(screen.getByRole('button', { name: 'No, fue sin querer' }));
    expect(p.onCerrar).toHaveBeenCalled();
    expect(p.pedirAyuda).not.toHaveBeenCalled();
  });

  it('un toque accidental se cancela solo a los 10 s', () => {
    jest.useFakeTimers();
    try {
      const p = montar();
      act(() => { jest.advanceTimersByTime(9000); });
      expect(p.onCerrar).not.toHaveBeenCalled();
      act(() => { jest.advanceTimersByTime(1000); });
      expect(p.onCerrar).toHaveBeenCalledTimes(1);
      expect(p.pedirAyuda).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('un doble toque manda un solo pedido', async () => {
    const p = montar();
    const si = screen.getByRole('button', { name: 'Sí, pedir ayuda' });
    fireEvent.press(si);
    fireEvent.press(si);
    await screen.findByText(/Avisamos/);
    expect(p.pedirAyuda).toHaveBeenCalledTimes(1);
  });

  it('pasa la ubicación si la hay', async () => {
    const p = montar({ obtenerUbicacion: jest.fn(async () => ({ lat: -34.6, lon: -58.38 })) });
    fireEvent.press(screen.getByRole('button', { name: 'Sí, pedir ayuda' }));
    await screen.findByText(/Avisamos/);
    expect(p.pedirAyuda).toHaveBeenCalledWith({ ubicacion: { lat: -34.6, lon: -58.38 } });
  });

  it('sin red: lo dice y ofrece llamar al acompañante (la llamada no usa datos)', async () => {
    const p = montar({ pedirAyuda: jest.fn(async () => ({ enviada: false })) });
    fireEvent.press(screen.getByRole('button', { name: 'Sí, pedir ayuda' }));
    expect(await screen.findByText(/No pudimos avisar por internet/)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Llamar a Juan' }));
    expect(p.llamar).toHaveBeenCalledWith('+54 11 5555-1111');
  });

  it('si algo falla en el teléfono, igual ofrece llamar', async () => {
    montar({ pedirAyuda: jest.fn(async () => { throw new Error('sqlite'); }) });
    fireEvent.press(screen.getByRole('button', { name: 'Sí, pedir ayuda' }));
    expect(await screen.findByRole('button', { name: 'Llamar a Juan' })).toBeTruthy();
  });

  it('sin teléfonos guardados lo explica', async () => {
    montar({ pedirAyuda: jest.fn(async () => ({ enviada: false })), acompanantes: jest.fn(async () => []) });
    fireEvent.press(screen.getByRole('button', { name: 'Sí, pedir ayuda' }));
    expect(await screen.findByText(/No tenemos el teléfono/)).toBeTruthy();
  });
});

describe('explicación inicial y ubicación', () => {
  it('"Sí, incluir dónde estoy" pide el permiso; "No" no lo pide', async () => {
    const pedir = jest.fn(async () => true);
    const onListo = jest.fn();
    render(<ExplicacionAyuda pedirPermiso={pedir} onListo={onListo} />);
    fireEvent.press(screen.getByRole('button', { name: 'Sí, incluir dónde estoy' }));
    await waitFor(() => expect(onListo).toHaveBeenCalled());
    expect(pedir).toHaveBeenCalledTimes(1);

    const pedir2 = jest.fn();
    render(<ExplicacionAyuda pedirPermiso={pedir2} onListo={jest.fn()} />);
    fireEvent.press(screen.getByRole('button', { name: 'No, sin ubicación' }));
    expect(pedir2).not.toHaveBeenCalled();
  });

  it('al pedir ayuda nunca se pide el permiso: sin permiso, sin ubicación', async () => {
    Location.getForegroundPermissionsAsync.mockResolvedValueOnce({ granted: false });
    expect(await ubicacionActual()).toBeNull();
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('con permiso devuelve lat y lon', async () => {
    Location.getForegroundPermissionsAsync.mockResolvedValueOnce({ granted: true });
    expect(await ubicacionActual()).toEqual({ lat: -34.6037, lon: -58.3816 });
  });

  it('si el GPS tarda más del tope, sale sin ubicación', async () => {
    Location.getForegroundPermissionsAsync.mockResolvedValueOnce({ granted: true });
    Location.getCurrentPositionAsync.mockImplementationOnce(() => new Promise(() => {}));
    expect(await ubicacionActual({ esperaMaxMs: 20 })).toBeNull();
  });

  it('pedirPermiso nunca lanza', async () => {
    Location.requestForegroundPermissionsAsync.mockRejectedValueOnce(new Error('x'));
    expect(await pedirPermiso()).toBe(false);
  });
});
