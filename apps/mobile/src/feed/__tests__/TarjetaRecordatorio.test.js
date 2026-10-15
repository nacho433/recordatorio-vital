import { fireEvent, render, screen } from '@testing-library/react-native';
import { TarjetaRecordatorio } from '../TarjetaRecordatorio';

const base = {
  id: 'i1', tipo_origen: 'medicacion', titulo: 'Enalapril 10 mg', programado_para: '2026-10-10T11:00:00.000Z',
};

describe('TarjetaRecordatorio', () => {
  it('una toma pendiente muestra el botón y confirma al tocarlo', () => {
    const onConfirmar = jest.fn();
    render(<TarjetaRecordatorio fila={{ ...base, estado: 'pendiente' }} onConfirmar={onConfirmar} />);
    expect(screen.getByText('Enalapril 10 mg')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Confirmar que tomé Enalapril 10 mg' }));
    expect(onConfirmar).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1' }));
  });

  it('una toma confirmada se ve como hecha y sin botón', () => {
    render(<TarjetaRecordatorio fila={{ ...base, estado: 'confirmado' }} onConfirmar={jest.fn()} />);
    expect(screen.getByText('Hecho ✓')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('una toma omitida todavía se puede confirmar', () => {
    render(<TarjetaRecordatorio fila={{ ...base, estado: 'omitido' }} onConfirmar={jest.fn()} />);
    expect(screen.getByText('No se confirmó')).toBeTruthy();
    expect(screen.getByText('La tomé igual')).toBeTruthy();
  });

  it('las citas no tienen botón de confirmar, y en solo lectura nada se confirma', () => {
    const { rerender } = render(<TarjetaRecordatorio fila={{ ...base, tipo_origen: 'cita', titulo: 'Cardiólogo', estado: 'pendiente' }} />);
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<TarjetaRecordatorio fila={{ ...base, estado: 'pendiente' }} soloLectura />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('TarjetaRecordatorio y la voz', () => {
  const fila = {
    id: 'i1', tipo_origen: 'medicacion', titulo: 'Enalapril 10 mg', programado_para: '2026-10-10T11:00:00.000Z',
  };

  it('una toma pendiente ofrece responder con la voz', () => {
    const onVoz = jest.fn();
    render(<TarjetaRecordatorio fila={{ ...fila, estado: 'pendiente' }} onConfirmar={jest.fn()} onVoz={onVoz} />);
    fireEvent.press(screen.getByRole('button', { name: 'Responder con la voz si tomé Enalapril 10 mg' }));
    expect(onVoz).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1' }));
  });

  it('una toma confirmada por voz lo indica', () => {
    render(<TarjetaRecordatorio fila={{ ...fila, estado: 'confirmado', canal_confirmacion: 'voz' }} onVoz={jest.fn()} />);
    expect(screen.getByText('Hecho ✓ (por voz)')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('confirmada con un toque no dice "por voz"', () => {
    render(<TarjetaRecordatorio fila={{ ...fila, estado: 'confirmado', canal_confirmacion: 'toque' }} />);
    expect(screen.getByText('Hecho ✓')).toBeTruthy();
  });
});
