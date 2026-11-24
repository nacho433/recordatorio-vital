import { createConversacion, MAX_INTENTOS } from '../conversacion';
import { evaluarDisponibilidad } from '../disponibilidad';
import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { createMotor } from '../../sync/motor';
import * as colaRepo from '../../db/colaRepo';
import * as feedRepo from '../../db/feedRepo';
import { ApiError, TEXTOS_VOZ } from '@rv/client';

const FILA = { id: 'i1', titulo: 'Enalapril 10 mg', tipo_origen: 'medicacion' };

// Dobles: el reconocedor devuelve las respuestas guionadas, en orden
function dobles({ respuestas = [], disponibilidad = { disponible: true, idioma: 'es-AR' }, permiso = true } = {}) {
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

function reloj() {
  let t = new Date('2026-10-10T11:00:00.000Z').getTime();
  return () => { t += 1000; return new Date(t); };
}

function crear(d, extra = {}) {
  const confirmar = jest.fn(async () => true);
  const registrarMetrica = jest.fn(async () => {});
  const conv = createConversacion({ tts: d.tts, stt: d.stt, confirmar, registrarMetrica, ahora: reloj(), ...extra });
  return { conv, confirmar, registrarMetrica };
}

describe('conversación de voz', () => {
  it('"sí, ya la tomé": confirma con canal voz y lo dice', async () => {
    const d = dobles({ respuestas: [{ alternativas: ['sí ya la tomé'] }] });
    const { conv, confirmar, registrarMetrica } = crear(d);
    const fin = await conv.iniciar(FILA);
    expect(fin.fase).toBe('confirmado');
    expect(confirmar).toHaveBeenCalledWith('i1', 'voz');
    expect(d.dicho).toEqual([TEXTOS_VOZ.pregunta('Enalapril 10 mg'), TEXTOS_VOZ.confirmado]);
    const metrica = registrarMetrica.mock.calls[0][0];
    expect(metrica).toEqual({ intencion: 'confirmar', exito: true, intentos: 1, duracion_ms: expect.any(Number), reconocido_en: expect.any(String) });
    expect(Object.keys(metrica)).not.toContain('frase'); // nunca lo dicho
  });

  it('escucha en el español que tiene instalado el teléfono, no en uno fijo', async () => {
    // A52 de la línea base: solo es-US instalado; pedir es-AR cortaba al instante
    const d = dobles({ respuestas: [{ alternativas: ['sí'] }], disponibilidad: { disponible: true, idioma: 'es-US' } });
    const { conv } = crear(d);
    await conv.iniciar(FILA);
    expect(d.stt.escuchar).toHaveBeenCalledWith(expect.objectContaining({ idioma: 'es-US' }));
  });

  it('"todavía no": no confirma nada', async () => {
    const d = dobles({ respuestas: [{ alternativas: ['todavía no'] }] });
    const { conv, confirmar, registrarMetrica } = crear(d);
    expect((await conv.iniciar(FILA)).fase).toBe('negado');
    expect(confirmar).not.toHaveBeenCalled();
    expect(d.dicho.at(-1)).toBe(TEXTOS_VOZ.negado);
    expect(registrarMetrica.mock.calls[0][0]).toMatchObject({ intencion: 'negar', exito: false, intentos: 1 });
  });

  it('no entendió: vuelve a preguntar una vez y después confirma', async () => {
    const d = dobles({ respuestas: [{ alternativas: ['creo que sí'] }, { alternativas: ['sí'] }] });
    const { conv, confirmar, registrarMetrica } = crear(d);
    expect((await conv.iniciar(FILA)).fase).toBe('confirmado');
    expect(d.dicho[1]).toBe(TEXTOS_VOZ.reintento('Enalapril 10 mg'));
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(registrarMetrica.mock.calls[0][0].intentos).toBe(2);
  });

  it('dos veces sin entender: ofrece los botones, sin insistir más', async () => {
    const d = dobles({ respuestas: [{ alternativas: ['banana'] }, { alternativas: [] }] });
    const { conv, confirmar, registrarMetrica } = crear(d);
    expect((await conv.iniciar(FILA)).fase).toBe('alternativa');
    expect(d.stt.escuchar).toHaveBeenCalledTimes(MAX_INTENTOS);
    expect(confirmar).not.toHaveBeenCalled();
    expect(d.dicho.at(-1)).toBe(TEXTOS_VOZ.alternativa);
    expect(registrarMetrica.mock.calls[0][0]).toMatchObject({ intencion: 'no_entendido', exito: false, intentos: 2 });
  });

  it('una pregunta médica no se responde: deriva y vuelve a preguntar (regla 7.1)', async () => {
    const d = dobles({ respuestas: [{ alternativas: ['¿cuánto tengo que tomar?'] }, { alternativas: ['no'] }] });
    const { conv } = crear(d);
    expect((await conv.iniciar(FILA)).fase).toBe('negado');
    expect(d.dicho[1]).toBe(TEXTOS_VOZ.derivarPregunta('Enalapril 10 mg'));
  });

  it('voz no disponible (Android viejo o sin idioma): no habla ni escucha, ofrece botones', async () => {
    const d = dobles({ disponibilidad: { disponible: false, motivo: 'idioma_no_descargado', idioma: 'es-AR' } });
    const { conv, registrarMetrica } = crear(d);
    const fin = await conv.iniciar(FILA);
    expect(fin).toMatchObject({ fase: 'no_disponible', motivo: 'idioma_no_descargado', idioma: 'es-AR' });
    expect(d.tts.hablar).not.toHaveBeenCalled();
    expect(registrarMetrica).not.toHaveBeenCalled();
  });

  it('permiso de micrófono denegado: ofrece botones', async () => {
    const d = dobles({ permiso: false });
    const { conv } = crear(d);
    expect(await conv.iniciar(FILA)).toMatchObject({ fase: 'no_disponible', motivo: 'permiso' });
    expect(d.stt.escuchar).not.toHaveBeenCalled();
  });

  it('error del reconocedor durante la escucha: ofrece botones', async () => {
    const d = dobles({ respuestas: [{ error: 'audio-capture' }] });
    const { conv, confirmar } = crear(d);
    expect((await conv.iniciar(FILA)).fase).toBe('no_disponible');
    expect(confirmar).not.toHaveBeenCalled();
  });

  it('cancelar a mitad (salir de la pantalla) detiene voz y micrófono y no confirma', async () => {
    let soltar;
    const d = dobles();
    d.stt.escuchar = jest.fn(() => new Promise((r) => { soltar = r; }));
    const { conv, confirmar } = crear(d);
    const corrida = conv.iniciar(FILA);
    await new Promise((r) => setTimeout(r, 0));
    expect(conv.getEstado().fase).toBe('escuchando');
    conv.cancelar();
    soltar({ alternativas: ['sí'] });
    expect((await corrida).fase).toBe('cancelada');
    expect(confirmar).not.toHaveBeenCalled();
    expect(d.tts.detener).toHaveBeenCalled();
    expect(d.stt.cancelar).toHaveBeenCalled();
  });

  it('notifica los cambios de fase a la pantalla', async () => {
    const d = dobles({ respuestas: [{ alternativas: ['listo'] }] });
    const { conv } = crear(d);
    const fases = [];
    conv.suscribir((e) => fases.push(e.fase));
    await conv.iniciar(FILA);
    expect([...new Set(fases)]).toEqual(['preparando', 'hablando', 'escuchando', 'interpretando', 'confirmado']);
  });

  it('sin red: la confirmación por voz entra en la cola offline con canal voz', async () => {
    let db;
    const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
    const sinRed = () => { throw new ApiError(0, 'NETWORK', 'sin red'); };
    const motor = createMotor({
      getDb,
      endpoints: { feed: sinRed, confirm: sinRed },
      alarmas: { reprogramar: async () => 0, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => ({ id: 'u1', rol: 'adulto_mayor' }),
      logger: { warn() {} },
    });
    await feedRepo.guardarVentana(await getDb(), 'u1', [{
      id: 'i1', user_id: 'u1', tipo_origen: 'medicacion', origen_id: 'm1', titulo: 'Enalapril 10 mg',
      programado_para: '2026-10-10T11:00:00.000Z', estado: 'pendiente', canal_confirmacion: null, confirmado_en: null, sincronizado_en: null,
    }], { desde: '2026-10-10T00:00:00.000Z', hasta: '2026-10-12T00:00:00.000Z', limpiarAntesDe: '2026-10-01T00:00:00.000Z' });

    const d = dobles({ respuestas: [{ alternativas: ['sí'] }] });
    const conv = createConversacion({ tts: d.tts, stt: d.stt, confirmar: (id, canal) => motor.confirmar(id, canal) });
    expect((await conv.iniciar(FILA)).fase).toBe('confirmado');

    const [pendiente] = await colaRepo.pendientes(db);
    expect(pendiente).toMatchObject({ instancia_id: 'i1', canal: 'voz' });
    expect(await feedRepo.obtener(db, 'i1')).toMatchObject({ estado: 'confirmado', canal_confirmacion: 'voz' });
  });
});

describe('disponibilidad de la voz', () => {
  const base = { plataforma: 'android', version: 34, reconocimientoDisponible: true, enDispositivo: true };

  it('Android 13+ con español descargado: disponible', () => {
    expect(evaluarDisponibilidad({ ...base, locales: ['es-AR', 'en-US'], instalados: ['es-AR'] })).toEqual({ disponible: true, idioma: 'es-AR' });
    expect(evaluarDisponibilidad({ ...base, locales: ['es-ES'], instalados: ['es-ES'] }).idioma).toBe('es-ES');
  });

  it('español disponible pero sin descargar: ofrece descargarlo', () => {
    expect(evaluarDisponibilidad({ ...base, locales: ['es-AR'], instalados: ['en-US'] }))
      .toEqual({ disponible: false, motivo: 'idioma_no_descargado', idioma: 'es-AR' });
  });

  it('Android 12 o anterior, iOS, sin reconocedor o sin español: no disponible', () => {
    expect(evaluarDisponibilidad({ ...base, version: 32 }).motivo).toBe('version');
    expect(evaluarDisponibilidad({ ...base, plataforma: 'ios' }).motivo).toBe('version');
    expect(evaluarDisponibilidad({ ...base, enDispositivo: false }).motivo).toBe('sin_reconocedor');
    expect(evaluarDisponibilidad({ ...base, locales: ['en-US'], instalados: ['en-US'] }).motivo).toBe('sin_idioma');
  });
});
