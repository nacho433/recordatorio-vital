// Presión automática (Fase 6R.5b): migración local v6, paso "recibir de Samsung
// Health" del motor (con un adaptador falso) y la pantalla "Presión con el reloj".
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { MIGRACIONES, migrar } from '../../db/schema';
import * as lecturasRepo from '../../db/lecturasRepo';
import * as metaRepo from '../../db/metaRepo';
import { createMotor } from '../../sync/motor';
import { ApiError } from '@rv/client';
import { PresionReloj, TEXTOS_ESTADO } from '../PresionReloj';

const AHORA = new Date('2026-11-12T18:00:00.000Z');
const DIA = 24 * 3600 * 1000;
const SIN_RED = () => new ApiError(0, 'NETWORK', 'sin red');

// Forma de lo que entrega el módulo nativo (Medicion.aMapa), como en la prueba del 2026-11-12
const punto = (n, cambio = {}) => ({
  uid: `b9d6d5bb-1be0-448b-87a4-af8e389a55${String(n).padStart(2, '0')}`,
  sistolica: 113.0,
  diastolica: 72.0,
  pulso: 86,
  medido_en: new Date(AHORA.getTime() - n * 3600 * 1000).toISOString(),
  ...cambio,
});

function samsungFalso({ estado = 'listo', puntos = [punto(1)] } = {}) {
  const s = {
    estado: jest.fn(async () => s.estadoActual),
    estadoActual: estado,
    puntos,
    falla: null,
    leerPresion: jest.fn(async () => {
      if (s.falla) throw s.falla;
      return s.puntos.map((p) => ({ ...p }));
    }),
    pedirPermiso: jest.fn(async () => { s.estadoActual = 'listo'; return 'listo'; }),
  };
  return s;
}

function setup({ samsung = samsungFalso(), online = true, ahora = () => AHORA } = {}) {
  let db;
  const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
  const backend = { online, recibidas: [] };
  const endpoints = {
    registrarLecturas: jest.fn(async (lote) => {
      if (!backend.online) throw SIN_RED();
      backend.recibidas.push(...lote);
      return { recibidas: lote.length, nuevas: lote.length, repetidas: 0 };
    }),
    registrarCaida: jest.fn(),
    confirm: jest.fn(),
    registrarInteraccionVoz: jest.fn(),
    feed: jest.fn(async () => { if (!backend.online) throw SIN_RED(); return []; }),
    relationships: jest.fn(async () => []),
    accessibilityProfile: jest.fn(async () => ({ nivel_ui: 'estandar', ajuste_manual: false })),
  };
  const motor = createMotor({
    getDb,
    endpoints,
    alarmas: { reprogramar: async (f) => f.length, cancelar: async () => {}, cancelarTodas: async () => {} },
    getUsuario: async () => ({ id: 'u1', rol: 'adulto_mayor' }),
    generarId: () => 'no-se-usa',
    samsung,
    ahora,
    logger: { warn: () => {}, error: () => {} },
  });
  return { motor, backend, endpoints, samsung, db: () => getDb() };
}

describe('migración local v5 → v6', () => {
  it('amplía el CHECK de fuente sin perder las lecturas que esperaban la red', async () => {
    const db = await crearDbDePrueba({ sinMigrar: true });
    for (let i = 0; i < 5; i++) await db.execAsync(MIGRACIONES[i]);
    await db.execAsync('PRAGMA user_version = 5');
    await lecturasRepo.encolar(db, { id_origen: 'manual-1', fuente: 'carga_manual', sistolica: 120, diastolica: 80, medido_en: 'x', creado_en: 'x' });

    await migrar(db);

    expect((await db.getFirstAsync('PRAGMA user_version')).user_version).toBe(6);
    expect((await lecturasRepo.pendientes(db)).map((l) => [l.id_origen, l.fuente])).toEqual([['manual-1', 'carga_manual']]);
    await lecturasRepo.encolar(db, { id_origen: 'shm-1', fuente: 'samsung_health_monitor', sistolica: 113, diastolica: 72, medido_en: 'x', creado_en: 'x' });
    await expect(lecturasRepo.encolar(db, { id_origen: 'x-1', fuente: 'samsung_health', sistolica: 1, diastolica: 1, medido_en: 'x', creado_en: 'x' }))
      .rejects.toThrow(/CHECK/);
    await expect(lecturasRepo.encolar(db, { id_origen: 'shm-1', fuente: 'samsung_health_monitor', sistolica: 113, diastolica: 72, medido_en: 'x', creado_en: 'x' }))
      .rejects.toThrow(/UNIQUE/);
    expect((await db.getAllAsync('PRAGMA index_list(lecturas_pendientes)')).map((i) => i.name)).toContain('idx_lecturas_pend_sync');
  });
});

describe('paso "recibir de Samsung Health" del motor', () => {
  it('trae la medición, la sube con su fuente y el uid como id_origen, y la borra del teléfono', async () => {
    const { motor, backend, db } = setup();
    const r = await motor.sincronizar();
    expect(r.presionSamsung).toBe(1);
    expect(backend.recibidas).toEqual([{
      id_origen: 'b9d6d5bb-1be0-448b-87a4-af8e389a5501', fuente: 'samsung_health_monitor',
      sistolica: 113, diastolica: 72, frecuencia_cardiaca: 86, medido_en: punto(1).medido_en,
    }]);
    expect(await lecturasRepo.contarPendientes(await db())).toBe(0);
  });

  it('la primera vez lee 30 días; después, 7 días antes de la última lectura', async () => {
    let t = AHORA;
    const { motor, samsung } = setup({ ahora: () => t });
    await motor.sincronizar();
    expect(samsung.leerPresion).toHaveBeenLastCalledWith(new Date(AHORA.getTime() - 30 * DIA).toISOString());
    t = new Date(AHORA.getTime() + 2 * DIA);
    await motor.sincronizar();
    expect(samsung.leerPresion).toHaveBeenLastCalledWith(new Date(AHORA.getTime() - 7 * DIA).toISOString());
  });

  it('releer la ventana no reenvía lo que ya subió (uid recordado, sin valores de salud)', async () => {
    const { motor, backend, db } = setup();
    await motor.sincronizar();
    const r = await motor.sincronizar();
    expect(r.presionSamsung).toBe(0);
    expect(backend.recibidas).toHaveLength(1);
    const vistos = JSON.parse(await metaRepo.leer(await db(), metaRepo.CLAVES.SAMSUNG_VISTOS));
    expect(vistos).toEqual({ 'b9d6d5bb-1be0-448b-87a4-af8e389a5501': punto(1).medido_en }); // uid y fecha, nada más
  });

  it('una medición que llega tarde a Samsung Health entra en la próxima lectura', async () => {
    let t = AHORA;
    const { motor, backend, samsung } = setup({ ahora: () => t });
    await motor.sincronizar();
    samsung.puntos = [punto(1), punto(30)]; // medida antes, sincronizada después
    t = new Date(AHORA.getTime() + 3600 * 1000);
    await motor.sincronizar();
    expect(backend.recibidas.map((l) => l.id_origen)).toEqual([punto(1).uid, punto(30).uid]);
  });

  it('sin internet: la lee igual, la deja en la cola y la sube cuando vuelve la red', async () => {
    const { motor, backend, db } = setup({ online: false });
    const r = await motor.sincronizar();
    expect(r).toMatchObject({ presionSamsung: 1, error: 'sin_conexion' });
    expect(await lecturasRepo.contarPendientes(await db())).toBe(1);
    backend.online = true;
    await motor.sincronizar();
    expect(backend.recibidas).toHaveLength(1);
    expect(await lecturasRepo.contarPendientes(await db())).toBe(0);
  });

  it('descarta lo que no se puede enviar tal cual, sin frenar las demás', async () => {
    const samsung = samsungFalso({ puntos: [punto(1, { sistolica: null }), punto(2, { uid: 'no-uuid' }), punto(3)] });
    const { motor, backend } = setup({ samsung });
    expect((await motor.sincronizar()).presionSamsung).toBe(1);
    expect(backend.recibidas.map((l) => l.id_origen)).toEqual([punto(3).uid]);
  });

  it.each(['sin_permiso', 'modo_desarrollador', 'no_instalado', 'sin_sdk'])(
    'si Samsung Health no está listo (%s), no lee ni muestra pantallas', async (estado) => {
      const { motor, samsung } = setup({ samsung: samsungFalso({ estado }) });
      const r = await motor.sincronizar();
      expect(r.presionSamsung).toBe(0);
      expect(samsung.leerPresion).not.toHaveBeenCalled();
      expect(samsung.pedirPermiso).not.toHaveBeenCalled();
    },
  );

  it('si la lectura falla, el resto del sync sigue y la marca no avanza', async () => {
    const samsung = samsungFalso();
    samsung.falla = new Error('Samsung Health desconectado');
    const { motor, endpoints, db } = setup({ samsung });
    const r = await motor.sincronizar();
    expect(r).toMatchObject({ presionSamsung: 0, feedActualizado: true, error: null });
    expect(endpoints.feed).toHaveBeenCalled();
    expect(await metaRepo.leer(await db(), metaRepo.CLAVES.SAMSUNG_MARCA)).toBeNull();
  });

  it('sin módulo (iOS o tests): el motor lo saltea y el estado es no_disponible', async () => {
    const { motor } = setup({ samsung: null });
    expect((await motor.sincronizar()).presionSamsung).toBe(0);
    expect(await motor.estadoSamsung()).toBe('no_disponible');
  });

  it('"Ya me medí" responde si llegó una medición desde que se abrió la pantalla', async () => {
    const { motor } = setup();
    const desde = new Date(AHORA.getTime() - 2 * 3600 * 1000).toISOString();
    expect(await motor.buscarPresionDelReloj({ desde })).toEqual({ llego: true, sinConexion: false });
    expect(await motor.buscarPresionDelReloj({ desde: AHORA.toISOString() })).toEqual({ llego: false, sinConexion: false });
  });

  it('cerrar sesión borra la marca y los uid recordados', async () => {
    const { motor, db } = setup();
    await motor.sincronizar();
    await motor.borrarTodo();
    expect(await metaRepo.leer(await db(), metaRepo.CLAVES.SAMSUNG_VISTOS)).toBeNull();
    expect(await metaRepo.leer(await db(), metaRepo.CLAVES.SAMSUNG_MARCA)).toBeNull();
  });
});

describe('pantalla "Presión con el reloj"', () => {
  const props = (cambio = {}) => ({
    estado: 'listo', onConectar: jest.fn(async () => 'listo'), onBuscar: jest.fn(async () => ({ llego: true, sinConexion: false })),
    onCargarAMano: jest.fn(), onVolver: jest.fn(), ...cambio,
  });

  it('lista: explica cómo medirse en el reloj y avisa cuando llegó la medición', async () => {
    const p = props();
    render(<PresionReloj {...p} />);
    expect(screen.getByText(/abrí Samsung Health Monitor/)).toBeTruthy();
    fireEvent.press(screen.getByText('Ya me medí'));
    await waitFor(() => expect(screen.getByText('Listo, recibimos tu medición.')).toBeTruthy());
  });

  it('si todavía no llegó, lo dice y propone volver a intentar', async () => {
    render(<PresionReloj {...props({ onBuscar: jest.fn(async () => ({ llego: false })) })} />);
    fireEvent.press(screen.getByText('Ya me medí'));
    await waitFor(() => expect(screen.getByText(/Todavía no llegó la medición del reloj/)).toBeTruthy());
  });

  it('sin permiso: explica qué se lee y ofrece conectar', async () => {
    const p = props({ estado: 'sin_permiso' });
    render(<PresionReloj {...p} />);
    expect(screen.getByText(TEXTOS_ESTADO.sin_permiso)).toBeTruthy();
    fireEvent.press(screen.getByText('Conectar Samsung Health'));
    await waitFor(() => expect(p.onConectar).toHaveBeenCalled());
  });

  it.each(Object.keys(TEXTOS_ESTADO))('estado %s: siempre ofrece la carga manual (la base)', (estado) => {
    const p = props({ estado });
    render(<PresionReloj {...p} />);
    fireEvent.press(screen.getByText('Cargar mi presión a mano'));
    expect(p.onCargarAMano).toHaveBeenCalled();
  });

  it('no muestra ni juzga valores (regla 7.1)', async () => {
    const { toJSON } = render(<PresionReloj {...props()} />);
    fireEvent.press(screen.getByText('Ya me medí'));
    await waitFor(() => screen.getByText('Listo, recibimos tu medición.'));
    const texto = JSON.stringify(toJSON()).toLowerCase();
    for (const palabra of ['mmhg', 'normal', 'alta', 'baja', 'riesgo', 'hipertens']) expect(texto).not.toContain(palabra);
  });
});
