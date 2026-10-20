import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@rv/client';
import { Conversacion, MAX_VUELTAS } from '../Conversacion';
import { tomasDeHoy } from '../contexto';

function montar(props = {}) {
  const p = {
    enviar: jest.fn(async () => ({ respuesta: 'Hoy te toca el Enalapril a las 20:00.', origen: 'modelo' })),
    contexto: jest.fn(async () => ({ nombre: 'Rosa', tomas_hoy: [{ titulo: 'Enalapril', hora: '20:00', estado: 'pendiente' }] })),
    hablar: jest.fn(),
    detener: jest.fn(),
    acompanantes: jest.fn(async () => [{ nombre: 'Juan', telefono: '+54 11 5555-1111' }]),
    llamar: jest.fn(),
    ...props,
  };
  render(<Conversacion {...p} />);
  return p;
}

async function decir(texto) {
  fireEvent.changeText(screen.getByLabelText('Tu mensaje'), texto);
  fireEvent.press(screen.getByRole('button', { name: 'Enviar' }));
}

describe('conversación con el asistente', () => {
  it('envía la pregunta con el contexto mínimo y muestra la respuesta', async () => {
    const p = montar();
    await decir('¿Qué tomo hoy?');
    expect(await screen.findByText('Hoy te toca el Enalapril a las 20:00.')).toBeTruthy();
    expect(p.enviar).toHaveBeenCalledWith({
      nombre: 'Rosa',
      tomas_hoy: [{ titulo: 'Enalapril', hora: '20:00', estado: 'pendiente' }],
      mensajes: [{ rol: 'persona', texto: '¿Qué tomo hoy?' }],
    });
    expect(p.hablar).not.toHaveBeenCalled(); // la voz es opcional
  });

  it('con "leer en voz alta" lee la respuesta', async () => {
    const p = montar();
    fireEvent.press(screen.getByRole('radio', { name: 'Sí' }));
    await decir('Hola');
    await waitFor(() => expect(p.hablar).toHaveBeenCalledWith('Hoy te toca el Enalapril a las 20:00.'));
  });

  it('manda como máximo las últimas 6 vueltas', async () => {
    const p = montar();
    for (const t of ['uno', 'dos', 'tres', 'cuatro']) {
      await decir(t);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Enviar' })).toBeTruthy());
      await screen.findAllByText('Hoy te toca el Enalapril a las 20:00.');
    }
    const ultimo = p.enviar.mock.calls.at(-1)[0].mensajes;
    expect(ultimo).toHaveLength(MAX_VUELTAS);
    expect(ultimo.at(-1)).toEqual({ rol: 'persona', texto: 'cuatro' });
  });

  it('no envía mensajes vacíos', () => {
    const p = montar();
    fireEvent.changeText(screen.getByLabelText('Tu mensaje'), '   ');
    fireEvent.press(screen.getByRole('button', { name: 'Enviar' }));
    expect(p.enviar).not.toHaveBeenCalled();
  });

  it('sin red lo dice y ofrece llamar al acompañante', async () => {
    const p = montar({ enviar: jest.fn(async () => { throw new ApiError(0, 'NETWORK', 'x'); }) });
    await decir('Hola');
    expect(await screen.findByText(/el asistente necesita internet/)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Llamar a Juan' }));
    expect(p.llamar).toHaveBeenCalledWith('+54 11 5555-1111');
  });

  it('otros errores: un mensaje simple, sin detalles técnicos', async () => {
    montar({ enviar: jest.fn(async () => { throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'x'); }) });
    await decir('Hola');
    expect(await screen.findByText('No pude responder ahora. Probá de nuevo en un rato.')).toBeTruthy();
  });
});

describe('contexto mínimo de la pantalla', () => {
  it('solo las tomas de hoy: título, hora y estado (sin citas ni ids)', () => {
    const filas = [
      { id: 'i1', user_id: 'u1', tipo_origen: 'medicacion', titulo: 'Enalapril 10 mg', programado_para: new Date(2026, 9, 20, 20, 0).toISOString(), estado: 'pendiente' },
      { id: 'i2', user_id: 'u1', tipo_origen: 'cita', titulo: 'Cardiólogo — 15:00', programado_para: new Date(2026, 9, 20, 15, 0).toISOString(), estado: 'notificado' },
    ];
    expect(tomasDeHoy(filas)).toEqual([{ titulo: 'Enalapril 10 mg', hora: '20:00', estado: 'pendiente' }]);
  });
});
