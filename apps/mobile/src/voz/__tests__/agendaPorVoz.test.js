// Agendar por voz (5b, V.3): la conversación con adaptadores falsos
import { createAgendaPorVoz, MAX_INTENTOS } from '../agendaPorVoz';
import { ApiError, TEXTOS_AGENDA, describirMedicacion } from '@rv/client';
import { MENSAJES_NO_DISPONIBLE } from '../disponibilidad';

// Miércoles 25/11/2026, 10:00
const AHORA = () => new Date(2026, 10, 25, 10, 0);
const oir = (...frases) => frases.map((f) => ({ alternativas: [f] }));

function dobles({ respuestas = [], disponibilidad = { disponible: true, idioma: 'es-US' }, permiso = true } = {}) {
  const dicho = [];
  const guion = [...respuestas];
  const tts = { hablar: jest.fn(async (t) => { dicho.push(t); }), detener: jest.fn() };
  const stt = {
    disponibilidad: jest.fn(async () => disponibilidad),
    pedirPermiso: jest.fn(async () => permiso),
    escuchar: jest.fn(async () => guion.shift() ?? { alternativas: [] }),
    cancelar: jest.fn(),
  };
  return { tts, stt, dicho };
}

function crear(d, extra = {}) {
  const guardarMedicacion = jest.fn(async () => {});
  const guardarCita = jest.fn(async () => {});
  const agenda = createAgendaPorVoz({ tts: d.tts, stt: d.stt, guardarMedicacion, guardarCita, ahora: AHORA, ...extra });
  return { agenda, guardarMedicacion, guardarCita };
}

describe('agendar un remedio con la voz', () => {
  it('pregunta el tipo, pide los datos, lee lo entendido y guarda con "sí"', async () => {
    const d = dobles({ respuestas: oir('una medicación', 'Enalapril cada 8 horas desde las 8 de la mañana', 'sí') });
    const { agenda, guardarMedicacion } = crear(d);
    const fin = await agenda.iniciar();
    expect(fin.fase).toBe('guardado');
    expect(guardarMedicacion).toHaveBeenCalledWith({ nombre: 'Enalapril', horarios: ['08:00', '16:00', '00:00'] });
    expect(d.dicho).toEqual([
      TEXTOS_AGENDA.preguntaTipo,
      TEXTOS_AGENDA.pedirMedicacion,
      describirMedicacion({ nombre: 'Enalapril', horarios: ['08:00', '16:00', '00:00'] }),
      TEXTOS_AGENDA.guardadoMedicacion,
    ]);
  });

  it('escucha en el español instalado en el teléfono', async () => {
    const d = dobles({ respuestas: oir('cancelar') });
    const { agenda } = crear(d);
    await agenda.iniciar();
    expect(d.stt.escuchar).toHaveBeenCalledWith(expect.objectContaining({ idioma: 'es-US' }));
  });

  it('"a las 8" pregunta la franja antes de leer el resumen', async () => {
    const d = dobles({ respuestas: oir('medicación', 'Metformina a las 8', 'de la noche', 'sí') });
    const { agenda, guardarMedicacion } = crear(d);
    await agenda.iniciar();
    expect(d.dicho[2]).toBe('Las 8, ¿son de la mañana, de la tarde o de la noche?');
    expect(guardarMedicacion).toHaveBeenCalledWith({ nombre: 'Metformina', horarios: ['20:00'] });
  });

  it('"cada 8 horas" sin hora pregunta la primera toma; "8" a secas es "a las 8"', async () => {
    const d = dobles({ respuestas: oir('remedio', 'Ibuprofeno cada 8 horas', '8', 'a la mañana', 'dale') });
    const { agenda, guardarMedicacion } = crear(d);
    await agenda.iniciar();
    expect(d.dicho).toContain(TEXTOS_AGENDA.pedirPrimeraHora);
    expect(guardarMedicacion).toHaveBeenCalledWith({ nombre: 'Ibuprofeno', horarios: ['08:00', '16:00', '00:00'] });
  });

  it('sin nombre, lo pide', async () => {
    const d = dobles({ respuestas: oir('medicación', 'a las 9 de la noche', 'Atorvastatina', 'sí') });
    const { agenda, guardarMedicacion } = crear(d);
    await agenda.iniciar();
    expect(d.dicho).toContain(TEXTOS_AGENDA.pedirNombre);
    expect(guardarMedicacion).toHaveBeenCalledWith({ nombre: 'Atorvastatina', horarios: ['21:00'] });
  });

  it('si lo dice todo junto, no vuelve a pedir los datos', async () => {
    const d = dobles({ respuestas: oir('agendá el remedio Losartán a las 8 de la mañana', 'sí') });
    const { agenda, guardarMedicacion } = crear(d);
    await agenda.iniciar();
    expect(d.dicho).not.toContain(TEXTOS_AGENDA.pedirMedicacion);
    expect(guardarMedicacion).toHaveBeenCalledWith({ nombre: 'Losartán', horarios: ['08:00'] });
  });

  it('nunca guarda sin un "sí": con "no" empieza de nuevo con los datos', async () => {
    const d = dobles({ respuestas: oir('medicación', 'Enalapril a las 8 de la mañana', 'no', 'Enalapril a las 9 de la mañana', 'sí') });
    const { agenda, guardarMedicacion } = crear(d);
    await agenda.iniciar();
    expect(d.dicho).toContain(TEXTOS_AGENDA.negado);
    expect(guardarMedicacion).toHaveBeenCalledTimes(1);
    expect(guardarMedicacion).toHaveBeenCalledWith({ nombre: 'Enalapril', horarios: ['09:00'] });
  });

  it('ante la duda en la confirmación vuelve a preguntar y después ofrece el formulario', async () => {
    const d = dobles({ respuestas: oir('medicación', 'Enalapril a las 8 de la mañana', 'no sé', 'mmm') });
    const { agenda, guardarMedicacion } = crear(d);
    const fin = await agenda.iniciar();
    expect(fin.fase).toBe('alternativa');
    expect(d.dicho).toContain(TEXTOS_AGENDA.reintentoConfirmacion);
    expect(guardarMedicacion).not.toHaveBeenCalled();
  });

  it('una frecuencia en días ofrece el formulario', async () => {
    const d = dobles({ respuestas: oir('medicación', 'vitamina D cada 2 días') });
    const { agenda, guardarMedicacion } = crear(d);
    const fin = await agenda.iniciar();
    expect(fin.fase).toBe('alternativa');
    expect(d.dicho).toContain(TEXTOS_AGENDA.frecuenciaDias);
    expect(guardarMedicacion).not.toHaveBeenCalled();
  });

  it(`si no entiende los datos ${MAX_INTENTOS} veces, ofrece el formulario`, async () => {
    const d = dobles({ respuestas: oir('medicación', '', '') });
    const { agenda } = crear(d);
    const fin = await agenda.iniciar();
    expect(fin.fase).toBe('alternativa');
    expect(d.dicho).toContain(`${TEXTOS_AGENDA.noEntendi} ${TEXTOS_AGENDA.pedirMedicacion}`);
  });
});

describe('agendar un turno con la voz', () => {
  it('pide lo que falta y guarda la cita', async () => {
    const d = dobles({ respuestas: oir('un turno', 'dentista', 'el martes', 'a las 10', 'de la mañana', 'sí') });
    const { agenda, guardarCita } = crear(d);
    const fin = await agenda.iniciar();
    expect(fin.fase).toBe('guardado');
    expect(d.dicho.slice(1, 4)).toEqual([TEXTOS_AGENDA.pedirCita, TEXTOS_AGENDA.pedirFecha, TEXTOS_AGENDA.pedirHoraCita]);
    expect(guardarCita).toHaveBeenCalledWith({ titulo: 'Dentista', categoria: 'consulta', fecha: '2026-12-01', hora: '10:00' });
    expect(d.dicho.at(-1)).toBe(TEXTOS_AGENDA.guardadoCita);
  });

  it('todo junto en la primera respuesta', async () => {
    const d = dobles({ respuestas: oir('turno con el cardiólogo el 3 de diciembre a las 9 de la mañana', 'sí') });
    const { agenda, guardarCita } = crear(d);
    await agenda.iniciar();
    expect(guardarCita).toHaveBeenCalledWith({ titulo: 'Cardiólogo', categoria: 'consulta', fecha: '2026-12-03', hora: '09:00' });
  });

  it('una fecha que ya pasó se vuelve a preguntar', async () => {
    const d = dobles({ respuestas: oir('turno', 'dentista hoy a las 8 de la mañana', 'mañana', 'sí') });
    const { agenda, guardarCita } = crear(d);
    await agenda.iniciar();
    expect(d.dicho).toContain(TEXTOS_AGENDA.fechaPasada);
    expect(guardarCita).toHaveBeenCalledWith(expect.objectContaining({ fecha: '2026-11-26', hora: '08:00' }));
  });
});

describe('resultado del guardado', () => {
  it('sin red lo dice y termina en error, sin guardar', async () => {
    const d = dobles({ respuestas: oir('medicación', 'Enalapril a las 8 de la mañana', 'sí') });
    const { agenda } = crear(d, { guardarMedicacion: jest.fn(async () => { throw new ApiError(0, 'NETWORK', 'x'); }) });
    const fin = await agenda.iniciar();
    expect(fin).toMatchObject({ fase: 'error', sinConexion: true, mensaje: TEXTOS_AGENDA.sinConexion });
    expect(d.dicho.at(-1)).toBe(TEXTOS_AGENDA.sinConexion);
  });

  it('otra falla del servidor', async () => {
    const d = dobles({ respuestas: oir('medicación', 'Enalapril a las 8 de la mañana', 'sí') });
    const { agenda } = crear(d, { guardarMedicacion: jest.fn(async () => { throw new ApiError(500, 'INTERNAL', 'x'); }) });
    const fin = await agenda.iniciar();
    expect(fin).toMatchObject({ fase: 'error', sinConexion: false, mensaje: TEXTOS_AGENDA.falla });
  });
});

describe('cancelar y botones', () => {
  it('"cancelar" dicho termina sin guardar', async () => {
    const d = dobles({ respuestas: oir('medicación', 'cancelar') });
    const { agenda, guardarMedicacion } = crear(d);
    const fin = await agenda.iniciar();
    expect(fin.fase).toBe('cancelada');
    expect(d.dicho.at(-1)).toBe(TEXTOS_AGENDA.cancelado);
    expect(guardarMedicacion).not.toHaveBeenCalled();
  });

  it('un botón responde en lugar de la voz y corta voz y micrófono', async () => {
    const d = dobles();
    const { agenda, guardarMedicacion } = crear(d);
    // La persona toca los botones mientras la app escucha
    const toques = ['medicacion', null, 'confirmar'];
    const frases = [null, 'Enalapril a las 8 de la mañana', null];
    d.stt.escuchar.mockImplementation(async () => {
      const t = toques.shift();
      const f = frases.shift();
      if (t) agenda.responder(t);
      return { alternativas: f ? [f] : [] };
    });
    const fin = await agenda.iniciar();
    expect(fin.fase).toBe('guardado');
    expect(d.stt.cancelar).toHaveBeenCalled();
    expect(d.tts.detener).toHaveBeenCalled();
    expect(guardarMedicacion).toHaveBeenCalledWith({ nombre: 'Enalapril', horarios: ['08:00'] });
  });

  it('salir de la pantalla corta sin decir nada más', async () => {
    const d = dobles();
    const { agenda } = crear(d);
    d.stt.escuchar.mockImplementation(async () => { agenda.cancelar(); return { alternativas: ['medicación'] }; });
    const fin = await agenda.iniciar();
    expect(fin.fase).toBe('cancelada');
    expect(d.dicho).toEqual([TEXTOS_AGENDA.preguntaTipo]);
  });
});

describe('sin voz', () => {
  it('si el teléfono no reconoce la voz, lo dice y no pregunta', async () => {
    const d = dobles({ disponibilidad: { disponible: false, motivo: 'version' } });
    const { agenda } = crear(d);
    const fin = await agenda.iniciar();
    expect(fin).toMatchObject({ fase: 'no_disponible', mensaje: MENSAJES_NO_DISPONIBLE.version });
    expect(d.tts.hablar).not.toHaveBeenCalled();
  });

  it('sin permiso de micrófono', async () => {
    const d = dobles({ permiso: false });
    const { agenda } = crear(d);
    expect((await agenda.iniciar()).motivo).toBe('permiso');
  });

  it('un error del reconocedor termina en "no disponible"', async () => {
    const d = dobles({ respuestas: [{ error: 'not-allowed-x' }] });
    const { agenda } = crear(d);
    expect((await agenda.iniciar()).fase).toBe('no_disponible');
  });
});

describe('falla inesperada', () => {
  it('nunca queda trabada en "Un momento…": corta la voz y ofrece el formulario', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const d = dobles({ respuestas: oir('medicación') });
    d.stt.escuchar.mockImplementationOnce(async () => ({ alternativas: ['medicación'] }))
      .mockImplementationOnce(async () => { throw new TypeError('x'); });
    const { agenda, guardarMedicacion } = crear(d);
    const fin = await agenda.iniciar();
    expect(fin.fase).toBe('alternativa');
    expect(fin.mensaje).toBe(TEXTOS_AGENDA.alternativa);
    expect(d.stt.cancelar).toHaveBeenCalled();
    expect(guardarMedicacion).not.toHaveBeenCalled();
    // en el log, el error; nunca lo que dijo la persona
    expect(JSON.stringify(error.mock.calls)).not.toContain('medicación');
    error.mockRestore();
  });
});

describe('tratamiento por un tiempo con la voz (5c)', () => {
  it('"por dos semanas": lee el último día y guarda con las fechas', async () => {
    const d = dobles({ respuestas: oir('medicación', 'Omeprazol a las 8 de la mañana por dos semanas', 'sí') });
    const { agenda, guardarMedicacion } = crear(d);
    expect((await agenda.iniciar()).fase).toBe('guardado');
    const datos = { nombre: 'Omeprazol', horarios: ['08:00'], fecha_inicio: '2026-11-25', fecha_fin: '2026-12-08' };
    expect(guardarMedicacion).toHaveBeenCalledWith(datos);
    expect(d.dicho[2]).toBe('Vas a agendar Omeprazol, todos los días hasta el martes 8 de diciembre, a las 8 de la mañana. ¿Está bien?');
  });

  it('"por un mes" pide la duración en días o semanas y sigue con la respuesta', async () => {
    const d = dobles({ respuestas: oir('medicación', 'Omeprazol a las 8 de la mañana por un mes', 'cuatro semanas', 'sí') });
    const { agenda, guardarMedicacion } = crear(d);
    expect((await agenda.iniciar()).fase).toBe('guardado');
    expect(d.dicho[2]).toBe(TEXTOS_AGENDA.duracionMes);
    expect(guardarMedicacion).toHaveBeenCalledWith({ nombre: 'Omeprazol', horarios: ['08:00'], fecha_inicio: '2026-11-25', fecha_fin: '2026-12-22' });
  });
});
