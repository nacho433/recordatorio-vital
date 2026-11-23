// Selector de hora y fecha en ruedas (línea base del A52, 2026-11-23): en Android no
// se tipea; se elige con el selector nativo, como en la alarma del teléfono.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { NIVELES_ORDEN } from '@rv/client';
import { conNivel } from '../../testing/conNivel';
import { CampoFechaHora, textoFecha } from '../components';

jest.mock('@react-native-community/datetimepicker', () => ({ DateTimePickerAndroid: { open: jest.fn() } }));

describe('CampoFechaHora en Android', () => {
  let so;
  beforeEach(() => { so = Platform.OS; Platform.OS = 'android'; DateTimePickerAndroid.open.mockClear(); });
  afterEach(() => { Platform.OS = so; });

  it.each(NIVELES_ORDEN)('nivel %s: muestra la hora y abre las ruedas en 24 h', (nivel) => {
    render(conNivel(nivel, <CampoFechaHora etiqueta="Horario 1" valor="19:35" onChange={() => {}} />));
    fireEvent.press(screen.getByRole('button', { name: /Horario 1: 19:35/ }));
    const opciones = DateTimePickerAndroid.open.mock.calls[0][0];
    expect(opciones).toMatchObject({ mode: 'time', display: 'spinner', is24Hour: true });
    expect([opciones.value.getHours(), opciones.value.getMinutes()]).toEqual([19, 35]);
  });

  it('al aceptar devuelve HH:MM con dos dígitos; al cancelar no cambia nada', () => {
    const onChange = jest.fn();
    render(conNivel('estandar', <CampoFechaHora etiqueta="Hora" valor="" onChange={onChange} />));
    expect(screen.getByText('Tocá para elegir la hora')).toBeTruthy();
    fireEvent.press(screen.getByRole('button'));
    const { onChange: alElegir } = DateTimePickerAndroid.open.mock.calls[0][0];
    alElegir({ type: 'dismissed' }, undefined);
    expect(onChange).not.toHaveBeenCalled();
    const d = new Date(); d.setHours(8, 5, 0, 0);
    alElegir({ type: 'set' }, d);
    expect(onChange).toHaveBeenCalledWith('08:05');
  });

  it('la fecha se muestra DD/MM/AAAA, se guarda AAAA-MM-DD y no permite días pasados', () => {
    const onChange = jest.fn();
    render(conNivel('estandar', <CampoFechaHora modo="date" etiqueta="Fecha" valor="2026-12-03" onChange={onChange} />));
    expect(screen.getByText('03/12/2026')).toBeTruthy();
    fireEvent.press(screen.getByRole('button'));
    const opciones = DateTimePickerAndroid.open.mock.calls[0][0];
    expect(opciones).toMatchObject({ mode: 'date', display: 'spinner' });
    expect(opciones.minimumDate).toBeInstanceOf(Date);
    opciones.onChange({ type: 'set' }, new Date(2027, 0, 9));
    expect(onChange).toHaveBeenCalledWith('2027-01-09');
  });

  it('textoFecha', () => {
    expect(textoFecha('2026-11-23')).toBe('23/11/2026');
    expect(textoFecha('')).toBe('');
  });
});

describe('CampoFechaHora fuera de Android', () => {
  it('queda el campo de texto', () => {
    const so = Platform.OS; Platform.OS = 'ios';
    render(conNivel('estandar', <CampoFechaHora etiqueta="Hora" valor="10:30" onChange={() => {}} />));
    expect(screen.getByLabelText('Hora').props.value).toBe('10:30');
    Platform.OS = so;
  });
});
