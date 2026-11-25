import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Text } from 'react-native';
import { NIVELES_ORDEN } from '@rv/client';
import { conNivel } from '../../testing/conNivel';
import { AvisoProvider, DURACION_AVISO_MS, textoDeFalla, useAviso } from '../aviso';
import { relacionDeContraste, crearTema } from '../tema';

function Disparador({ tipo, texto }) {
  const { mostrar } = useAviso();
  return <Text accessibilityRole="button" onPress={() => mostrar({ tipo, texto })}>disparar</Text>;
}

const montar = (props, nivel = 'estandar') => render(conNivel(nivel, <AvisoProvider><Disparador {...props} /></AvisoProvider>));

describe('aviso de resultado', () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  it('el de éxito muestra ✓ y el texto, y se va solo a los 1,5 s', () => {
    montar({ tipo: 'exito', texto: 'Remedio agendado' });
    fireEvent.press(screen.getByText('disparar'));
    expect(screen.getByTestId('aviso-exito')).toBeTruthy();
    expect(screen.getByText('✓', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('Remedio agendado')).toBeTruthy();
    expect(screen.getByText('Guardado correctamente')).toBeTruthy();
    act(() => { jest.advanceTimersByTime(DURACION_AVISO_MS.exito - 1); });
    expect(screen.queryByText('Remedio agendado')).toBeTruthy();
    act(() => { jest.advanceTimersByTime(1); });
    expect(screen.queryByText('Remedio agendado')).toBeNull();
  });

  it('el de error muestra ✗ y dura 2 s', () => {
    montar({ tipo: 'error', texto: 'No se pudo agendar' });
    fireEvent.press(screen.getByText('disparar'));
    expect(screen.getByTestId('aviso-error')).toBeTruthy();
    expect(screen.getByText('✗', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('Hubo un error')).toBeTruthy();
    act(() => { jest.advanceTimersByTime(1500); });
    expect(screen.queryByText('No se pudo agendar')).toBeTruthy();
    act(() => { jest.advanceTimersByTime(500); });
    expect(screen.queryByText('No se pudo agendar')).toBeNull();
  });

  it('lo anuncia el lector de pantalla', () => {
    const anunciar = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    montar({ tipo: 'exito', texto: 'Cita agendada' });
    fireEvent.press(screen.getByText('disparar'));
    expect(anunciar).toHaveBeenCalledWith('Guardado correctamente. Cita agendada');
    anunciar.mockRestore();
  });

  it('un aviso nuevo reemplaza al anterior y reinicia el tiempo', () => {
    montar({ tipo: 'exito', texto: 'Uno' });
    fireEvent.press(screen.getByText('disparar'));
    act(() => { jest.advanceTimersByTime(1000); });
    fireEvent.press(screen.getByText('disparar'));
    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.getAllByText('Uno')).toHaveLength(1);
    act(() => { jest.advanceTimersByTime(500); });
    expect(screen.queryByText('Uno')).toBeNull();
  });

  it.each(NIVELES_ORDEN)('en el nivel %s tiene la misma estructura', (nivel) => {
    montar({ tipo: 'exito', texto: 'Remedio agendado' }, nivel);
    fireEvent.press(screen.getByText('disparar'));
    expect(screen.getByTestId('aviso-exito')).toBeTruthy();
    expect(screen.getByText('✓', { includeHiddenElements: true })).toBeTruthy();
  });

  it.each(NIVELES_ORDEN)('el texto blanco sobre verde y sobre rojo cumple AA en el nivel %s', (nivel) => {
    const { colors } = crearTema(nivel);
    expect(relacionDeContraste(colors.primarioTexto, colors.exito)).toBeGreaterThanOrEqual(4.5);
    expect(relacionDeContraste(colors.primarioTexto, colors.alerta)).toBeGreaterThanOrEqual(4.5);
  });

  it('sin red lo dice en simple; con otra falla, "No se pudo agendar"', () => {
    expect(textoDeFalla({ isNetwork: true })).toBe('Sin conexión. Probá de nuevo más tarde');
    expect(textoDeFalla({ code: 'INTERNAL' })).toBe('No se pudo agendar');
  });
});
