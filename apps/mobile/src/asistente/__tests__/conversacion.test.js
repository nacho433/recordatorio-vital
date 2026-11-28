import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@rv/client';
import { Conversacion, MAX_VUELTAS, textoParaVoz } from '../Conversacion';
import { tomasDeHoy, citasProximas, rangosAsistente } from '../contexto';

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

  it('en voz alta no lee las viñetas ni el formato (decía "menos a las 8:00")', async () => {
    const respuesta = 'Rosa, hoy tenés que tomar estos remedios:\n\n- A las 08:00: Omeprazol, una pastilla (todavía pendiente).\n- A las 10:00: **Losartán 50 mg**\n1. Algo más';
    const p = montar({ enviar: jest.fn(async () => ({ respuesta, origen: 'modelo' })) });
    fireEvent.press(screen.getByRole('radio', { name: 'Sí' }));
    await decir('¿Qué tomo hoy?');
    await waitFor(() => expect(p.hablar).toHaveBeenCalledWith(
      'Rosa, hoy tenés que tomar estos remedios: A las 08:00: Omeprazol, una pastilla (todavía pendiente). A las 10:00: Losartán 50 mg. Algo más.',
    ));
    // en pantalla se muestra tal cual llegó
    expect(screen.getByText(respuesta)).toBeTruthy();
  });

  it('textoParaVoz conserva los guiones dentro del texto y las horas', () => {
    expect(textoParaVoz('Tu turno es el 2-12 a las 10:30.')).toBe('Tu turno es el 2-12 a las 10:30.');
    expect(textoParaVoz('')).toBe('');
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

  it('citas próximas: solo título, fecha local y hora, ordenadas y sin canceladas', () => {
    const citas = [
      { id: 'c2', user_id: 'u1', titulo: 'Dentista', fecha_hora: new Date(2026, 11, 2, 10, 0).toISOString(), estado: 'agendada', lugar: 'Consultorio', notas: 'llevar estudios' },
      { id: 'c1', user_id: 'u1', titulo: 'Cardiólogo', fecha_hora: new Date(2026, 10, 28, 23, 30).toISOString(), estado: 'agendada' },
      { id: 'c3', user_id: 'u1', titulo: 'Análisis', fecha_hora: new Date(2026, 10, 30, 8, 0).toISOString(), estado: 'cancelada' },
    ];
    expect(citasProximas(citas)).toEqual([
      { titulo: 'Cardiólogo', fecha: '2026-11-28', hora: '23:30' },
      { titulo: 'Dentista', fecha: '2026-12-02', hora: '10:00' },
    ]);
  });

  it('rangos: hoy, mañana y 7 días desde el inicio de hoy, con la fecha local', () => {
    const r = rangosAsistente(new Date(2026, 10, 28, 23, 50));
    expect(r.hoy).toBe('2026-11-28');
    expect(r.hoyDesde).toBe(new Date(2026, 10, 28).toISOString());
    expect(r.mananaDesde).toBe(new Date(2026, 10, 29).toISOString());
    expect(r.mananaHasta).toBe(new Date(2026, 10, 30).toISOString());
    expect(r.citasHasta).toBe(new Date(2026, 11, 6).toISOString());
  });

  it('manda todo el contexto que arma la pantalla, no solo las tomas de hoy', async () => {
    const ctx = { nombre: 'Rosa', hoy: '2026-11-28', tomas_hoy: [], tomas_manana: [], citas: [{ titulo: 'Dentista', fecha: '2026-11-28', hora: '18:00' }] };
    const p = montar({ contexto: jest.fn(async () => ctx) });
    await decir('¿Tengo algún turno hoy?');
    await waitFor(() => expect(p.enviar).toHaveBeenCalledWith({ ...ctx, mensajes: [{ rol: 'persona', texto: '¿Tengo algún turno hoy?' }] }));
  });
});
