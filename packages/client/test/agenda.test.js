// Intérprete de agenda por voz (Fase 5b, V.2). Frases como las que entrega el
// reconocedor del teléfono: con números en cifras ("8:00") o en palabras.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  TIPOS, interpretarTipo, interpretarMedicacion, interpretarNombre, combinarMedicacion, completarMedicacion,
  aplicarFranjaMedicacion, interpretarCita, combinarCita, completarCita, interpretarHoras, interpretarFecha,
  interpretarFranja, interpretarConfirmacion, describirMedicacion, describirCita, preguntaFranja, horaHablada,
  normalizarAgenda, MAX_HORARIOS,
} from '../src/voz/agenda.js';
import { TEXTOS_AGENDA } from '../src/voz/textos.js';
import { validarMedicamento, validarCita, fechaHoraLocalAISO } from '../src/validaciones.js';

// Miércoles 25 de noviembre de 2026, 10:00 (hora local)
const AHORA = new Date(2026, 10, 25, 10, 0);
const horarios = (texto) => completarMedicacion(interpretarMedicacion(texto));
const hora = (h, m = 0, ambigua = false) => ({ h, m, ambigua });

describe('normalizarAgenda', () => {
  it('minúsculas, sin tildes y con los números en cifras', () => {
    expect(normalizarAgenda('A las OCHO y media de la mañana')).toBe('a las 8 y media de la manana');
    expect(normalizarAgenda('cuarenta y cinco')).toBe('45');
    expect(normalizarAgenda('a la una')).toBe('a la 1');
  });
  it('conserva la hora con dos puntos y el decimal, y separa "8hs"', () => {
    expect(normalizarAgenda('a las 8:30.')).toBe('a las 8:30');
    expect(normalizarAgenda('2.5 mg')).toBe('2.5 mg');
    expect(normalizarAgenda('20hs')).toBe('20 hs');
  });
  it('"un" y "una" sueltos no se convierten (son parte del nombre)', () => {
    expect(normalizarAgenda('un remedio')).toBe('un remedio');
  });
});

describe('interpretarTipo', () => {
  it.each([
    ['medicación', TIPOS.MEDICACION], ['una medicación', TIPOS.MEDICACION], ['un remedio', TIPOS.MEDICACION],
    ['quiero agendar una pastilla', TIPOS.MEDICACION], ['Medicamento', TIPOS.MEDICACION],
    ['turno', TIPOS.CITA], ['quiero agendar un turno', TIPOS.CITA], ['una cita', TIPOS.CITA],
    ['un estudio', TIPOS.CITA], ['tengo turno con el dentista', TIPOS.CITA],
    ['cancelar', TIPOS.CANCELAR], ['nada', TIPOS.CANCELAR], ['no quiero', TIPOS.CANCELAR],
  ])('"%s" → %s', (texto, tipo) => {
    expect(interpretarTipo(texto)).toBe(tipo);
  });
  it('si nombra los dos o ninguno, no adivina', () => {
    expect(interpretarTipo('turno para el remedio')).toBe(TIPOS.NO_ENTENDIDO);
    expect(interpretarTipo('hola')).toBe(TIPOS.NO_ENTENDIDO);
    expect(interpretarTipo('')).toBe(TIPOS.NO_ENTENDIDO);
  });
});

describe('horas', () => {
  it.each([
    ['a las 8 de la mañana', hora(8)],
    ['a las 8 de la noche', hora(20)],
    ['a las 3 de la tarde', hora(15)],
    ['a las 7 y media de la mañana', hora(7, 30)],
    ['a las 9 y cuarto de la noche', hora(21, 15)],
    ['a las 9 menos cuarto de la noche', hora(20, 45)],
    ['a la una menos cuarto de la tarde', hora(12, 45)],
    ['a las 12 del mediodía', hora(12)],
    ['a la una del mediodía', hora(13)],
    ['a las 12 de la noche', hora(0)],
    ['a las 2 de la madrugada', hora(2)],
    ['a las 20', hora(20)],
    ['a las 20:30', hora(20, 30)],
    ['a las 08:00', hora(8)],
    ['8 hs', hora(8)],
    ['a las 8 a.m.', hora(8)],
    ['a las 8 p.m.', hora(20)],
    ['al mediodía', hora(12)],
    ['a la medianoche', hora(0)],
    ['a las diecinueve', hora(19)],
    ['a las ocho y treinta de la noche', hora(20, 30)],
  ])('"%s"', (texto, esperada) => {
    expect(interpretarHoras(texto)).toEqual([esperada]);
  });

  it('sin franja, de 1 a 12 queda ambigua: nunca se adivina', () => {
    expect(interpretarHoras('a las 8')).toEqual([hora(8, 0, true)]);
    expect(interpretarHoras('a las 8:00')).toEqual([hora(8, 0, true)]);
    expect(interpretarHoras('a las 12')).toEqual([hora(12, 0, true)]);
  });

  it('un número sin "a las", minutos, "hs" ni franja no es una hora', () => {
    expect(interpretarHoras('Enalapril 10 mg')).toEqual([]);
    expect(interpretarHoras('2.5 mg')).toEqual([]);
  });

  it('varias horas, en el orden dicho', () => {
    expect(interpretarHoras('a las 8 de la mañana y a las 20')).toEqual([hora(8), hora(20)]);
  });

  it('horas imposibles no se aceptan', () => {
    expect(interpretarHoras('a las 25')).toEqual([]);
    expect(interpretarHoras('a las 8:75')).toEqual([]);
  });
});

describe('interpretarFranja', () => {
  it.each([
    ['de la mañana', 'manana'], ['a la tarde', 'tarde'], ['de noche', 'noche'],
    ['del mediodía', 'mediodia'], ['de la madrugada', 'madrugada'],
  ])('"%s" → %s', (texto, franja) => {
    expect(interpretarFranja(texto)).toBe(franja);
  });
  it('si dice dos franjas o ninguna, no elige', () => {
    expect(interpretarFranja('a la mañana o a la noche')).toBeNull();
    expect(interpretarFranja('sí')).toBeNull();
  });
});

describe('interpretarMedicacion', () => {
  it('nombre y una hora con franja', () => {
    expect(horarios('Metformina a las 8 de la noche')).toEqual({ falta: null, datos: { nombre: 'Metformina', horarios: ['20:00'] } });
  });

  it('conserva la dosis dicha, las tildes y las mayúsculas (regla 7.1: se registra lo dicho)', () => {
    const b = interpretarMedicacion('Tomar Losartán 50 mg a las 8 de la mañana y a las 20');
    expect(b.nombre).toBe('Losartán 50 mg');
    expect(completarMedicacion(b).datos.horarios).toEqual(['08:00', '20:00']);
  });

  it('la cantidad por toma va a dosis tal como se dijo, no al nombre (frase del guion del video)', () => {
    const b = interpretarMedicacion('Agregá Enalapril, una pastilla, a las ocho de la mañana');
    expect(b.nombre).toBe('Enalapril');
    expect(b.dosis).toBe('una pastilla');
    expect(completarMedicacion(b)).toEqual({ falta: null, datos: { nombre: 'Enalapril', dosis: 'una pastilla', horarios: ['08:00'] } });
    expect(interpretarMedicacion('media pastilla de Levotiroxina a las 7 de la mañana')).toMatchObject({ nombre: 'Levotiroxina', dosis: 'media pastilla' });
    expect(interpretarMedicacion('Losartán 50 mg dos comprimidos cada 12 horas desde las 8')).toMatchObject({ nombre: 'Losartán 50 mg', dosis: '2 comprimidos', frecuenciaH: 12 });
    expect(interpretarMedicacion('Clonazepam 10 gotas a las 22')).toMatchObject({ nombre: 'Clonazepam', dosis: '10 gotas' });
    expect(interpretarMedicacion('una pastilla y media de Atenolol a las 9 de la noche')).toMatchObject({ nombre: 'Atenolol', dosis: 'una pastilla y media' });
  });

  it('quita los verbos de pedido ("agregá", "cargá", "poneme")', () => {
    expect(interpretarMedicacion('cargá Omeprazol a las 7 de la mañana').nombre).toBe('Omeprazol');
    expect(interpretarMedicacion('poneme el Enalapril a las 8 de la noche').nombre).toBe('Enalapril');
  });

  it('sin cantidad no hay dosis, y "la pastilla de la presión" sigue siendo un nombre', () => {
    expect(interpretarMedicacion('la pastilla de la presión a las 21')).toMatchObject({ nombre: 'Pastilla de la presión', dosis: '' });
    expect(completarMedicacion(interpretarMedicacion('Metformina a las 8 de la noche')).datos).not.toHaveProperty('dosis');
  });

  it('la dosis dicha antes se conserva al completar los datos', () => {
    const b = combinarMedicacion(interpretarMedicacion('Enalapril una pastilla'), interpretarMedicacion('a las 8 de la mañana'));
    expect(completarMedicacion(b).datos).toEqual({ nombre: 'Enalapril', dosis: 'una pastilla', horarios: ['08:00'] });
  });

  it('quita lo que no es nombre ("un remedio que se llama")', () => {
    expect(interpretarMedicacion('un remedio que se llama Atorvastatina a las 22').nombre).toBe('Atorvastatina');
    expect(interpretarMedicacion('la pastilla de la presión a las 21').nombre).toBe('Pastilla de la presión');
  });

  it('"cada 8 horas desde las 8 de la mañana" → 08:00, 16:00 y 00:00', () => {
    expect(horarios('Enalapril cada 8 horas desde las 8 de la mañana').datos).toEqual({ nombre: 'Enalapril', horarios: ['08:00', '16:00', '00:00'] });
    expect(horarios('enalapril cada ocho horas desde las ocho de la mañana').datos.horarios).toEqual(['08:00', '16:00', '00:00']);
    expect(horarios('Enalapril cada 8 hs a partir de las 06:00').datos.horarios).toEqual(['06:00', '14:00', '22:00']);
  });

  it.each([
    ['cada 4 horas desde las 06:00', 6], ['cada 6 horas desde las 06:00', 4],
    ['cada 12 horas desde las 09:00', 2], ['cada 24 horas desde las 09:00', 1],
  ])('"%s" da %i horarios', (texto, n) => {
    expect(horarios(`Paracetamol ${texto}`).datos.horarios).toHaveLength(n);
  });

  it('"cada 8 horas" sin hora pregunta la primera toma', () => {
    expect(horarios('Ibuprofeno cada 8 horas')).toEqual({ falta: 'primera_hora' });
  });

  it('"dos veces por día" es cada 12 horas', () => {
    const b = interpretarMedicacion('Ibuprofeno dos veces por día');
    expect(b).toMatchObject({ nombre: 'Ibuprofeno', frecuenciaH: 12 });
    expect(completarMedicacion(combinarMedicacion(b, interpretarMedicacion('a las 9 de la mañana'))).datos.horarios).toEqual(['09:00', '21:00']);
  });

  it('"a las 8" pregunta la franja; con la respuesta se completa', () => {
    const b = interpretarMedicacion('Enalapril cada 8 horas desde las 8');
    const c = completarMedicacion(b);
    expect(c).toMatchObject({ falta: 'franja', indice: 0, hora: { h: 8, m: 0 } });
    const resuelto = aplicarFranjaMedicacion(b, c.indice, interpretarFranja('de la mañana'));
    expect(completarMedicacion(resuelto).datos.horarios).toEqual(['08:00', '16:00', '00:00']);
  });

  it('"todas las noches a las 10" usa la franja dicha aparte', () => {
    expect(horarios('Atorvastatina todas las noches a las 10').datos.horarios).toEqual(['22:00']);
    expect(horarios('Omeprazol a las 7 por la mañana').datos.horarios).toEqual(['07:00']);
  });

  it('sin nombre pide el nombre; sin hora pide la hora', () => {
    expect(horarios('medicación')).toEqual({ falta: 'nombre' });
    expect(horarios('Enalapril')).toEqual({ falta: 'hora' });
  });

  it('una frecuencia en días no se admite (todos los días, como el formulario)', () => {
    expect(horarios('vitamina D cada 2 días')).toEqual({ falta: 'error', error: 'frecuencia_dias' });
    expect(horarios('vitamina D una vez por semana')).toEqual({ falta: 'error', error: 'frecuencia_dias' });
  });

  it('una frecuencia que no divide el día no se admite', () => {
    expect(horarios('aspirina cada 5 horas desde las 08:00')).toEqual({ falta: 'error', error: 'frecuencia_invalida' });
  });

  it('más de 6 horarios no se admite', () => {
    const b = { nombre: 'X', horas: [6, 8, 10, 12, 14, 16, 18].map((h) => hora(h)), frecuenciaH: null, error: null };
    expect(completarMedicacion(b)).toEqual({ falta: 'error', error: 'demasiados_horarios' });
    expect(MAX_HORARIOS).toBe(6);
  });

  it('"todos los días" no ensucia el nombre', () => {
    expect(horarios('Enalapril todos los días a las 08:00').datos).toEqual({ nombre: 'Enalapril', horarios: ['08:00'] });
  });

  it('el resultado pasa la misma validación que el formulario', () => {
    const { datos } = horarios('Losartán a las 8 de la mañana y a las 8 de la noche');
    expect(validarMedicamento({ nombre: datos.nombre, horarios: datos.horarios })).toEqual({});
  });

  it('interpretarNombre limpia la respuesta a "¿cómo se llama?"', () => {
    expect(interpretarNombre('se llama Enalapril')).toBe('Enalapril');
  });
});

describe('interpretarCita', () => {
  it('título, día de la semana (el próximo) y hora ambigua', () => {
    const b = interpretarCita('dentista el martes a las 10', AHORA);
    expect(b).toEqual({ titulo: 'Dentista', categoria: 'consulta', fecha: '2026-12-01', hora: hora(10, 0, true) });
    expect(completarCita(b, AHORA)).toMatchObject({ falta: 'franja' });
  });

  it('fecha con mes y hora con franja', () => {
    const b = interpretarCita('turno con el cardiólogo el 3 de diciembre a las 9 de la mañana', AHORA);
    expect(completarCita(b, AHORA)).toEqual({
      falta: null,
      datos: { titulo: 'Cardiólogo', categoria: 'consulta', fecha: '2026-12-03', hora: '09:00' },
    });
  });

  it('"mañana a las 8 de la mañana": la primera es el día, la segunda la franja', () => {
    expect(interpretarCita('análisis de sangre mañana a las 8 de la mañana', AHORA))
      .toEqual({ titulo: 'Análisis de sangre', categoria: 'analisis', fecha: '2026-11-26', hora: hora(8) });
  });

  it.each([
    ['ecografía el viernes 16 hs', 'estudio', '2026-11-27'],
    ['control con el clínico pasado mañana a las 17', 'consulta', '2026-11-27'],
    ['oculista el día 2 a las 11 de la mañana', 'consulta', '2026-12-02'],
    ['radiografía el 15/1 a las 9 de la mañana', 'estudio', '2027-01-15'],
    ['traumatólogo hoy a las 18', 'consulta', '2026-11-25'],
  ])('"%s"', (texto, categoria, fecha) => {
    expect(interpretarCita(texto, AHORA)).toMatchObject({ categoria, fecha });
  });

  it('un día que ya pasó este año es del año que viene', () => {
    expect(interpretarFecha('el 3 de marzo', AHORA)).toBe('2027-03-03');
    expect(interpretarFecha('el miércoles', AHORA)).toBe('2026-12-02');
  });

  it('pide lo que falta, en orden', () => {
    expect(completarCita(interpretarCita('un turno', AHORA), AHORA)).toEqual({ falta: 'titulo' });
    expect(completarCita(interpretarCita('dentista', AHORA), AHORA)).toEqual({ falta: 'fecha' });
    expect(completarCita(interpretarCita('dentista el martes', AHORA), AHORA)).toEqual({ falta: 'hora' });
  });

  it('las respuestas se suman a lo que ya había', () => {
    let b = interpretarCita('dentista', AHORA);
    b = combinarCita(b, interpretarCita('el martes', AHORA));
    b = combinarCita(b, interpretarCita('a las 10 de la mañana', AHORA));
    expect(completarCita(b, AHORA).datos).toEqual({ titulo: 'Dentista', categoria: 'consulta', fecha: '2026-12-01', hora: '10:00' });
  });

  it('una fecha y hora que ya pasaron no se agendan', () => {
    expect(completarCita(interpretarCita('dentista hoy a las 8 de la mañana', AHORA), AHORA)).toEqual({ falta: 'fecha_pasada' });
  });

  it('el resultado pasa la misma validación que el formulario', () => {
    const { datos } = completarCita(interpretarCita('dentista el martes a las 10 de la mañana', AHORA), AHORA);
    expect(validarCita({ titulo: datos.titulo, fecha: datos.fecha, hora: datos.hora })).toEqual({});
    expect(fechaHoraLocalAISO(datos.fecha, datos.hora)).toBe(new Date(2026, 11, 1, 10, 0).toISOString());
  });
});

describe('interpretarConfirmacion', () => {
  it.each(['sí', 'Sí, está bien', 'dale', 'está bien', 'correcto', 'sí, guardalo', 'perfecto'])('"%s" confirma', (t) => {
    expect(interpretarConfirmacion(t)).toBe('confirmar');
  });
  it.each(['no', 'no, está mal', 'pará', 'no es así'])('"%s" niega', (t) => {
    expect(interpretarConfirmacion(t)).toBe('negar');
  });
  it('ante la duda o el silencio, no se guarda', () => {
    expect(interpretarConfirmacion('no sé')).toBe('no_entendido');
    expect(interpretarConfirmacion('creo que sí')).toBe('no_entendido');
    expect(interpretarConfirmacion('')).toBe('no_entendido');
    expect(interpretarConfirmacion(['sí', 'no'])).toBe('no_entendido');
  });
});

describe('lectura en voz alta', () => {
  it.each([
    ['08:00', 'las 8 de la mañana'], ['13:30', 'la 1 y media de la tarde'], ['00:00', 'las 12 de la noche'],
    ['12:00', 'las 12 del mediodía'], ['21:15', 'las 9 y cuarto de la noche'], ['03:00', 'las 3 de la madrugada'],
    ['16:45', 'las 4 y 45 de la tarde'],
  ])('%s → "%s"', (hhmm, texto) => {
    expect(horaHablada(hhmm)).toBe(texto);
  });

  it('describe el remedio con todos sus horarios y pide confirmación', () => {
    expect(describirMedicacion({ nombre: 'Enalapril', horarios: ['08:00', '16:00', '00:00'] }))
      .toBe('Vas a agendar Enalapril, todos los días, a las 8 de la mañana, a las 4 de la tarde y a las 12 de la noche. ¿Está bien?');
  });

  it('lee la dosis dicha en la confirmación', () => {
    expect(describirMedicacion({ nombre: 'Enalapril', dosis: 'una pastilla', horarios: ['08:00'] }))
      .toBe('Vas a agendar Enalapril, una pastilla, todos los días, a las 8 de la mañana. ¿Está bien?');
  });

  it('describe la cita con su día', () => {
    expect(describirCita({ titulo: 'Dentista', categoria: 'consulta', fecha: '2026-12-01', hora: '10:00' }, AHORA))
      .toBe('Vas a agendar Dentista, el martes 1 de diciembre, a las 10 de la mañana. ¿Está bien?');
    expect(describirCita({ titulo: 'Ecografía', categoria: 'estudio', fecha: '2026-11-26', hora: '16:00' }, AHORA))
      .toBe('Vas a agendar el estudio: Ecografía, mañana, jueves 26 de noviembre, a las 4 de la tarde. ¿Está bien?');
    expect(describirCita({ titulo: 'Análisis de sangre', categoria: 'analisis', fecha: '2026-11-26', hora: '08:00' }, AHORA))
      .toMatch(/^Vas a agendar Análisis de sangre,/);
  });

  it('pregunta la franja de la hora ambigua', () => {
    expect(preguntaFranja({ h: 8, m: 0 })).toBe('Las 8, ¿son de la mañana, de la tarde o de la noche?');
    expect(preguntaFranja({ h: 12, m: 30 })).toBe('Las 12 y media, ¿del mediodía o de la noche?');
  });
});

describe('textos (regla 7.1)', () => {
  it('incluyen las frases pedidas y no dan indicaciones médicas', () => {
    expect(TEXTOS_AGENDA.preguntaTipo).toBe('¿Querés agendar un turno o una medicación?');
    expect(TEXTOS_AGENDA.pedirMedicacion).toBe('Para agendar una nueva medicación, decí el nombre de la medicación y la hora de consumo.');
    for (const texto of Object.values(TEXTOS_AGENDA)) {
      expect(texto).not.toMatch(/\b(dosis|deberías|te conviene|recomiendo|miligramos)\b/i);
    }
  });
});

// Falla de dispositivo de la 5b (2026-11-25): en el teléfono (Hermes, release)
// una RegExp armada en tiempo de ejecución devolvía `groups` vacío. El
// intérprete no usa grupos con nombre; los tests en Node no lo detectaban.
describe('compatibilidad con el motor del teléfono', () => {
  it('agenda.js no usa grupos de captura con nombre', () => {
    const fuente = readFileSync(fileURLToPath(new URL('../src/voz/agenda.js', import.meta.url)), 'utf8');
    expect(fuente).not.toMatch(/\(\?<[A-Za-z]/);
    expect(fuente).not.toMatch(/\.groups\b/);
  });

  it('las horas se leen igual sin grupos con nombre', () => {
    expect(interpretarHoras('a las 8 y media de la noche')).toEqual([{ h: 20, m: 30, ambigua: false }]);
    expect(interpretarHoras('a las 9 menos cuarto')).toEqual([{ h: 8, m: 45, ambigua: true }]);
    expect(interpretarHoras('20 hs')).toEqual([{ h: 20, m: 0, ambigua: false }]);
  });
});

// Fase 5c: tratamientos por un tiempo. AHORA es el miércoles 25 de noviembre de 2026.
describe('duración del tratamiento (5c)', () => {
  const datos = (texto) => completarMedicacion(interpretarMedicacion(texto, AHORA), AHORA);

  it('"por dos semanas": empieza hoy y termina el día 14 contando hoy', () => {
    expect(datos('Omeprazol, una pastilla, a las 8 de la mañana por dos semanas')).toEqual({
      falta: null,
      datos: { nombre: 'Omeprazol', dosis: 'una pastilla', horarios: ['08:00'], fecha_inicio: '2026-11-25', fecha_fin: '2026-12-08' },
    });
  });

  it.each([
    ['Amoxicilina cada 8 horas desde las 8 de la mañana durante 10 días', '2026-12-04', ['08:00', '16:00', '00:00']],
    ['Ibuprofeno a las 9 de la noche por una semana', '2026-12-01', ['21:00']],
    ['agregá Omeprazol a las 8 de la mañana durante los próximos 15 días', '2026-12-09', ['08:00']],
    ['Omeprazol a las 8 de la mañana 14 días', '2026-12-08', ['08:00']],
    ['Omeprazol a las 8 de la mañana por 2 semanas', '2026-12-08', ['08:00']],
    ['Omeprazol a las 8 de la mañana hasta el 15 de diciembre', '2026-12-15', ['08:00']],
    ['Omeprazol hasta el viernes a las 8 de la mañana', '2026-11-27', ['08:00']],
  ])('%s', (texto, fin, hs) => {
    const r = datos(texto);
    expect(r.falta).toBeNull();
    expect(r.datos).toMatchObject({ fecha_inicio: '2026-11-25', fecha_fin: fin, horarios: hs });
    expect(r.datos.nombre).not.toMatch(/d[ií]as|semana|hasta|durante/i);
  });

  it('el número de la duración no se toma como hora ni entra en el nombre', () => {
    const b = interpretarMedicacion('Losartán 50 mg a las 9 de la mañana por 10 días', AHORA);
    expect(b.nombre).toBe('Losartán 50 mg');
    expect(b.horas).toEqual([hora(9)]);
    expect(b.duracion).toEqual({ cantidad: 10, unidad: 'dias' });
  });

  it('sin duración, todo sigue como antes (sin fechas)', () => {
    expect(datos('Omeprazol a las 8 de la mañana todos los días').datos)
      .toEqual({ nombre: 'Omeprazol', horarios: ['08:00'] });
    expect(datos('Enalapril dos veces por día desde las 8 de la mañana').datos).not.toHaveProperty('fecha_fin');
  });

  it('D5: "por un mes" no se admite y se pide en días o semanas', () => {
    for (const t of ['Omeprazol a las 8 de la mañana por un mes', 'Omeprazol a las 8 de la mañana durante 2 meses', 'Omeprazol a las 8 de la mañana por un año']) {
      const r = datos(t);
      expect(r).toEqual({ falta: 'error', error: 'duracion_mes' });
    }
    expect(TEXTOS_AGENDA.duracionMes).toMatch(/días o en semanas/);
  });

  it('una duración fuera de rango pide revisarla', () => {
    expect(datos('Omeprazol a las 8 de la mañana por 400 días')).toEqual({ falta: 'error', error: 'duracion_invalida' });
    expect(datos('Omeprazol a las 8 de la mañana por 0 días')).toEqual({ falta: 'error', error: 'duracion_invalida' });
  });

  it('"cada 2 días" sigue siendo una frecuencia no admitida, no una duración', () => {
    expect(interpretarMedicacion('Omeprazol cada 2 días a las 8', AHORA)).toMatchObject({ error: 'frecuencia_dias', duracion: null });
  });

  it('la duración se puede decir en una respuesta aparte y se combina', () => {
    let b = interpretarMedicacion('Omeprazol a las 8 de la mañana por un mes', AHORA);
    b = combinarMedicacion({ ...b, duracion: null }, interpretarMedicacion('dos semanas', AHORA));
    expect(completarMedicacion(b, AHORA).datos).toMatchObject({ nombre: 'Omeprazol', fecha_fin: '2026-12-08' });
  });

  it('D2: la lectura nombra el último día, no la cuenta', () => {
    expect(describirMedicacion({ nombre: 'Omeprazol', dosis: 'una pastilla', horarios: ['08:00'], fecha_inicio: '2026-11-25', fecha_fin: '2026-12-08' }, AHORA))
      .toBe('Vas a agendar Omeprazol, una pastilla, todos los días hasta el martes 8 de diciembre, a las 8 de la mañana. ¿Está bien?');
    expect(describirMedicacion({ nombre: 'Omeprazol', horarios: ['20:00'], fecha_inicio: '2026-11-25', fecha_fin: '2026-11-25' }, AHORA))
      .toBe('Vas a agendar Omeprazol, solo por hoy, a las 8 de la noche. ¿Está bien?');
  });

  it('los datos pasan la validación del formulario y del servidor', () => {
    const { datos: d } = datos('Omeprazol a las 8 de la mañana por dos semanas');
    expect(validarMedicamento({ nombre: d.nombre, horarios: d.horarios })).toEqual({});
    expect(d.fecha_fin >= d.fecha_inicio).toBe(true);
  });
});
