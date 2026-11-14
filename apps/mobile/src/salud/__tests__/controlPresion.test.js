// Recordatorio de medición de presión en la app (Fase 6R.6b): cumplido
// automático en el teléfono, alarma, respuesta a la notificación, tarjeta y guía.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { crearDbDePrueba } from '../../testing/sqlJsDb';
import * as colaRepo from '../../db/colaRepo';
import * as feedRepo from '../../db/feedRepo';
import { createMotor } from '../../sync/motor';
import { textoDeAlarma } from '../../sync/alarmas';
import { ACCION_TOCAR, manejarRespuesta, rutaDeRespuesta } from '../../sync/respuestas';
import { ApiError } from '@rv/client';
import { TarjetaRecordatorio } from '../../feed/TarjetaRecordatorio';
import { DESCANSO_S, FUENTE_GUIA, GuiaPresion, PASOS_PREPARACION } from '../GuiaPresion';

const AHORA = new Date('2026-11-14T20:10:00.000Z'); // 17:10 en Buenos Aires
const SIN_RED = () => new ApiError(0, 'NETWORK', 'sin red');
const USUARIO = { id: 'u1', rol: 'adulto_mayor' };

const item = (id, iso, cambio = {}) => ({
  id, tipo_origen: 'medicion_presion', origen_id: 'c1', programado_para: iso, estado: 'pendiente',
  confirmado_en: null, canal_confirmacion: null, detalle: { hora: '17:00' }, ...cambio,
});

function setup({ feed = [item('i17', '2026-11-14T20:00:00.000Z')], online = true, samsung = null } = {}) {
  let db;
  const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
  const backend = { online, confirmadas: [], lecturas: [] };
  const endpoints = {
    // Como el servidor real: el feed refleja lo que ya se confirmó
    feed: jest.fn(async () => {
      if (!backend.online) throw SIN_RED();
      return feed.map((i) => {
        const c = backend.confirmadas.find((x) => x.id === i.id);
        return c ? { ...i, estado: 'confirmado', canal_confirmacion: c.canal, confirmado_en: c.confirmado_en } : i;
      });
    }),
    confirm: jest.fn(async (_u, id, body) => {
      if (!backend.online) throw SIN_RED();
      backend.confirmadas.push({ id, ...body });
      return { id, estado: 'confirmado', canal_confirmacion: body.canal, confirmado_en: body.confirmado_en };
    }),
    registrarLecturas: jest.fn(async (lote) => {
      if (!backend.online) throw SIN_RED();
      backend.lecturas.push(...lote);
      return { recibidas: lote.length, nuevas: lote.length, repetidas: 0 };
    }),
    registrarCaida: jest.fn(), registrarInteraccionVoz: jest.fn(), relationships: jest.fn(async () => []),
  };
  const alarmas = { reprogramar: jest.fn(async (f) => f.length), cancelar: jest.fn(async () => {}), cancelarTodas: async () => {} };
  let n = 0;
  const motor = createMotor({
    getDb, endpoints, alarmas, getUsuario: async () => USUARIO, generarId: () => `uuid-${(n += 1)}`,
    samsung, ahora: () => AHORA, logger: { warn: () => {}, error: () => {} },
  });
  return { motor, backend, endpoints, alarmas, db: () => getDb() };
}

const PRESION = { sistolica: '128', diastolica: '82', frecuencia_cardiaca: '' };

describe('cumplido automático en el teléfono (A1, B1, B2)', () => {
  it('cargar la presión a mano cumple el control: automatico, con confirmado_en = medido_en, y apaga su alarma', async () => {
    const { motor, backend, alarmas, db } = setup();
    await motor.sincronizar(); // baja el feed con el control de las 17:00
    await motor.cargarPresion(PRESION);
    await motor.sincronizar();
    expect(backend.confirmadas).toEqual([{ id: 'i17', canal: 'automatico', confirmado_en: AHORA.toISOString() }]);
    expect(backend.lecturas[0].medido_en).toBe(AHORA.toISOString()); // la misma hora: la de la medición
    expect(alarmas.cancelar).toHaveBeenCalledWith('i17');
    expect((await feedRepo.obtener(await db(), 'i17')).estado).toBe('confirmado');
  });

  it('a la misma distancia de dos controles, cumple el más temprano; una lectura cuenta una sola vez', async () => {
    const feed = [item('i18', '2026-11-14T20:40:00.000Z'), item('i16', '2026-11-14T19:40:00.000Z')]; // 30 min a cada lado
    const { motor, backend } = setup({ feed });
    await motor.sincronizar();
    await motor.cargarPresion(PRESION);
    await motor.sincronizar();
    expect(backend.confirmadas.map((c) => c.id)).toEqual(['i16']);
  });

  it('sin red: queda cumplido en el teléfono y sube cuando vuelve la conexión', async () => {
    const { motor, backend, db } = setup();
    await motor.sincronizar();
    backend.online = false;
    await motor.cargarPresion(PRESION);
    expect((await feedRepo.obtener(await db(), 'i17')).estado).toBe('confirmado');
    expect(await colaRepo.contarPendientes(await db())).toBe(1);
    await motor.sincronizar(); // la corrida que disparó la carga, todavía sin red
    backend.online = true;
    await motor.sincronizar();
    expect(backend.confirmadas).toEqual([{ id: 'i17', canal: 'automatico', confirmado_en: AHORA.toISOString() }]);
  });

  it('un control que el servidor ya omitió igual se cumple con una lectura dentro de su ventana', async () => {
    const feed = [item('i14', '2026-11-14T17:00:00.000Z', { estado: 'omitido' })]; // 14:00; la lectura, 3 h 10 min después
    const { motor, backend } = setup({ feed });
    await motor.sincronizar();
    await motor.cargarPresion(PRESION);
    await motor.sincronizar();
    expect(backend.confirmadas).toEqual([{ id: 'i14', canal: 'automatico', confirmado_en: AHORA.toISOString() }]);
  });

  it('fuera de toda ventana no cumple ninguno', async () => {
    const { motor, backend } = setup({ feed: [item('i22', '2026-11-15T01:30:00.000Z')] }); // 5 h 20 min después
    await motor.sincronizar();
    await motor.cargarPresion(PRESION);
    await motor.sincronizar();
    expect(backend.confirmadas).toEqual([]);
  });

  it('una lectura del reloj también lo cumple, con su medido_en', async () => {
    const medido = '2026-11-14T20:05:00.000Z';
    const samsung = {
      puntos: [],
      estado: async () => 'listo',
      leerPresion: async () => samsung.puntos,
      pedirPermiso: async () => 'listo',
    };
    const { motor, backend } = setup({ samsung });
    await motor.sincronizar(); // el control ya está en el teléfono (el feed cubre 48 h)
    samsung.puntos = [{ uid: 'b9d6d5bb-1be0-448b-87a4-af8e389a5501', sistolica: 120, diastolica: 78, pulso: 70, medido_en: medido }];
    await motor.sincronizar(); // llega la medición del reloj
    await motor.sincronizar(); // y sube la confirmación
    expect(backend.confirmadas).toEqual([{ id: 'i17', canal: 'automatico', confirmado_en: medido }]);
  });

  it('"Me medí con otro equipo": canal toque (sin registro), solo para controles de presión', async () => {
    const feed = [item('i17', '2026-11-14T20:00:00.000Z'), { ...item('t1', '2026-11-14T20:00:00.000Z'), tipo_origen: 'medicacion', detalle: { nombre: 'Enalapril' } }];
    const { motor, backend } = setup({ feed });
    await motor.sincronizar();
    expect(await motor.marcarMedidoSinRegistro('t1')).toBe(false); // un remedio no
    expect(await motor.marcarMedidoSinRegistro('i17')).toBe(true);
    await motor.sincronizar();
    expect(backend.confirmadas).toEqual([{ id: 'i17', canal: 'toque', confirmado_en: AHORA.toISOString() }]);
  });
});

describe('alarma y notificación del control', () => {
  it('la alarma dice qué hacer, sin "Ya la tomé"', () => {
    expect(textoDeAlarma({ tipo_origen: 'medicion_presion', titulo: 'Tomarte la presión' }))
      .toEqual({ title: 'Es hora de tomarte la presión', body: 'Tocá para ver cómo prepararte.' });
    expect(textoDeAlarma({ tipo_origen: 'medicacion', titulo: 'Enalapril' }).title).toBe('Hora de tu remedio');
  });

  it('tocar la notificación del control abre la guía; la de un remedio no', async () => {
    const resp = (tipo) => ({ actionIdentifier: ACCION_TOCAR, notification: { request: { content: { data: { instanciaId: 'i17', tipo_origen: tipo } } } } });
    const motor = { confirmar: jest.fn() };
    const accion = await manejarRespuesta(resp('medicion_presion'), motor);
    expect(accion).toBe('abrir_guia');
    expect(rutaDeRespuesta(accion, resp('medicion_presion'))).toBe('/medir-presion/i17');
    expect(await manejarRespuesta(resp('medicacion'), motor)).toBeNull();
    expect(motor.confirmar).not.toHaveBeenCalled();
  });
});

describe('tarjeta del control en "Hoy"', () => {
  const fila = (cambio = {}) => ({
    id: 'i17', tipo_origen: 'medicion_presion', titulo: 'Tomarte la presión', estado: 'pendiente',
    canal_confirmacion: null, programado_para: '2026-11-14T20:00:00.000Z', ...cambio,
  });

  it('pendiente: "Cómo prepararme", nunca "Ya la tomé"', () => {
    const onGuia = jest.fn();
    render(<TarjetaRecordatorio fila={fila()} onConfirmar={jest.fn()} onVoz={jest.fn()} onGuia={onGuia} />);
    expect(screen.queryByText('Ya la tomé')).toBeNull();
    expect(screen.getByText('Presión')).toBeTruthy();
    fireEvent.press(screen.getByText('Cómo prepararme'));
    expect(onGuia).toHaveBeenCalled();
  });

  it.each([
    [{ estado: 'confirmado', canal_confirmacion: 'automatico' }, 'Hecho ✓'],
    [{ estado: 'confirmado', canal_confirmacion: 'toque' }, 'Hecho ✓ (otro equipo)'],
    [{ estado: 'omitido' }, 'No se midió'],
  ])('estado %o → "%s"', (cambio, texto) => {
    render(<TarjetaRecordatorio fila={fila(cambio)} onGuia={jest.fn()} />);
    expect(screen.getByText(texto)).toBeTruthy();
  });
});

describe('guía de preparación (B3, B4, C2)', () => {
  const props = (cambio = {}) => ({
    relojDisponible: true, onTensiometro: jest.fn(), onReloj: jest.fn(), onOtroEquipo: jest.fn(async () => true),
    hablar: jest.fn(async () => {}), detener: jest.fn(), ...cambio,
  });

  it('muestra los 6 pasos de la SAHA y cita la fuente', () => {
    render(<GuiaPresion {...props()} />);
    expect(PASOS_PREPARACION).toHaveLength(6);
    for (const paso of PASOS_PREPARACION) expect(screen.getByText(new RegExp(paso.slice(0, 25)))).toBeTruthy();
    expect(screen.getByText(FUENTE_GUIA)).toBeTruthy();
    expect(FUENTE_GUIA).toMatch(/Consenso Argentino de Hipertensión Arterial 2025/);
  });

  it('"Escuchar los pasos" los lee en voz alta', async () => {
    const p = props();
    render(<GuiaPresion {...p} />);
    fireEvent.press(screen.getByText('Escuchar los pasos'));
    await waitFor(() => expect(p.hablar).toHaveBeenCalledWith(expect.stringContaining(PASOS_PREPARACION[2])));
  });

  it('el descanso de 5 minutos se cuenta por la hora real y termina solo', () => {
    jest.useFakeTimers();
    let t = 0;
    render(<GuiaPresion {...props({ ahora: () => t })} />);
    fireEvent.press(screen.getByText('Empezar los 5 minutos'));
    expect(screen.getByText('Faltan 5:00')).toBeTruthy();
    t = 61 * 1000;
    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.getByText('Faltan 3:59')).toBeTruthy();
    t = DESCANSO_S * 1000; // por ejemplo, la app estuvo en segundo plano
    act(() => { jest.advanceTimersByTime(1000); });
    expect(screen.getByText('Listo, ya podés medirte.')).toBeTruthy();
    jest.useRealTimers();
  });

  it('el descanso se puede saltear y no bloquea medirse (B4)', () => {
    const p = props();
    render(<GuiaPresion {...p} />);
    fireEvent.press(screen.getByText('Con el tensiómetro de brazo')); // se puede medir sin descansar
    expect(p.onTensiometro).toHaveBeenCalled();
    fireEvent.press(screen.getByText('Saltear el descanso'));
    expect(screen.getByText('Listo, ya podés medirte.')).toBeTruthy();
  });

  it('el reloj es una opción de primera, con su aviso de medición aproximada (C2)', () => {
    const p = props();
    render(<GuiaPresion {...p} />);
    expect(screen.getByText('Es la medición de referencia, la más precisa.')).toBeTruthy();
    expect(screen.getByText('Medición aproximada del reloj; para mayor precisión usá un tensiómetro de brazo.')).toBeTruthy();
    fireEvent.press(screen.getByText('Con el reloj'));
    expect(p.onReloj).toHaveBeenCalled();
  });

  it('sin Samsung Health no ofrece el reloj', () => {
    render(<GuiaPresion {...props({ relojDisponible: false })} />);
    expect(screen.queryByText('Con el reloj')).toBeNull();
  });

  it('"Me medí con otro equipo" lo anota', async () => {
    const p = props();
    render(<GuiaPresion {...p} />);
    fireEvent.press(screen.getByText('Me medí con otro equipo'));
    await waitFor(() => expect(screen.getByText('Listo, quedó anotado que te mediste.')).toBeTruthy());
    expect(p.onOtroEquipo).toHaveBeenCalled();
  });

  it('nunca menciona valores ni juzga (regla 7.1) y la referencia es de brazo, no de muñeca', () => {
    const { toJSON } = render(<GuiaPresion {...props()} />);
    const texto = JSON.stringify(toJSON()).toLowerCase();
    for (const palabra of ['mmhg', 'normal', 'alta', 'riesgo', 'hipertens', 'muñeca']) {
      if (palabra === 'hipertens') continue; // la fuente se llama "Consenso ... de Hipertensión"
      expect(texto).not.toContain(palabra);
    }
  });
});
