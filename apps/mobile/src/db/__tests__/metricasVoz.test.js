import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { MIGRACIONES, migrar, SYNC } from '../schema';
import * as metricasVozRepo from '../metricasVozRepo';
import * as colaRepo from '../colaRepo';
import { createMotor } from '../../sync/motor';
import { ApiError } from '@rv/client';

const METRICA = { intencion: 'confirmar', exito: true, intentos: 1, duracion_ms: 5400, reconocido_en: '2026-10-15T11:30:00.000Z' };

describe('migración local v1 → v2', () => {
  it('un teléfono con la base de la Fase 3 suma la cola de voz sin perder datos', async () => {
    const db = await crearDbDePrueba({ sinMigrar: true });
    await db.execAsync(MIGRACIONES[0]);
    await db.execAsync('PRAGMA user_version = 1');
    await colaRepo.encolar(db, { instancia_id: 'i1', confirmado_en: 'x', creado_en: 'x' });

    await migrar(db);

    expect((await db.getFirstAsync('PRAGMA user_version')).user_version).toBe(MIGRACIONES.length);
    const tablas = (await db.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'table'")).map((r) => r.name);
    expect(tablas).toContain('interacciones_voz_pendientes');
    expect(await colaRepo.contarPendientes(db)).toBe(1); // la confirmación pendiente sigue ahí
  });

  it('migrar dos veces no hace nada la segunda', async () => {
    const db = await crearDbDePrueba();
    await migrar(db);
    expect((await db.getFirstAsync('PRAGMA user_version')).user_version).toBe(MIGRACIONES.length);
  });
});

describe('cola de métricas de voz', () => {
  it('guarda solo metadatos, con las columnas del modelo', async () => {
    const db = await crearDbDePrueba();
    await metricasVozRepo.encolar(db, { ...METRICA, creado_en: '2026-10-15T11:30:01.000Z' });
    const fila = await db.getFirstAsync('SELECT * FROM interacciones_voz_pendientes');
    expect(Object.keys(fila).sort()).toEqual([
      'creado_en', 'duracion_ms', 'exito', 'id', 'intencion', 'intentos', 'intentos_sync', 'reconocido_en', 'sincronizado', 'ultimo_error',
    ]);
    expect(fila).toMatchObject({ intencion: 'confirmar', exito: 1, sincronizado: SYNC.PENDIENTE });
  });
});

describe('subida de métricas en el motor de sync', () => {
  function setup({ registrar }) {
    let db;
    const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
    const endpoints = {
      confirm: jest.fn(),
      feed: jest.fn(async () => []),
      registrarInteraccionVoz: jest.fn(registrar),
    };
    const motor = createMotor({
      getDb,
      endpoints,
      alarmas: { reprogramar: async () => 0, cancelar: async () => {}, cancelarTodas: async () => {} },
      getUsuario: async () => ({ id: 'u1', rol: 'adulto_mayor' }),
      ahora: () => new Date('2026-10-15T12:00:00.000Z'),
      logger: { warn() {} },
    });
    return { motor, endpoints, getDb };
  }

  it('con red: sube la métrica con su forma exacta y la marca subida', async () => {
    const { motor, endpoints, getDb } = setup({ registrar: async () => ({}) });
    await motor.registrarMetricaVoz(METRICA);
    await motor.sincronizar();
    expect(endpoints.registrarInteraccionVoz).toHaveBeenCalledWith(METRICA);
    expect(await metricasVozRepo.contarPendientes(await getDb())).toBe(0);
  });

  it('sin red: queda en la cola con el intento registrado y sube al volver la red', async () => {
    let online = false;
    const { motor, endpoints, getDb } = setup({
      registrar: async () => { if (!online) throw new ApiError(0, 'NETWORK', 'sin red'); return {}; },
    });
    endpoints.feed.mockImplementation(async () => { if (!online) throw new ApiError(0, 'NETWORK', 'sin red'); return []; });
    await motor.registrarMetricaVoz(METRICA);
    await motor.sincronizar();
    const db = await getDb();
    const [p] = await metricasVozRepo.pendientes(db);
    expect(p).toMatchObject({ intentos_sync: expect.any(Number), ultimo_error: 'sin conexión' });

    online = true;
    await motor.sincronizar();
    expect(await metricasVozRepo.contarPendientes(db)).toBe(0);
  });

  it('un rechazo permanente no se reintenta para siempre', async () => {
    const { motor, getDb } = setup({ registrar: async () => { throw new ApiError(400, 'VALIDATION_ERROR', 'x'); } });
    await motor.registrarMetricaVoz(METRICA);
    await motor.sincronizar();
    const db = await getDb();
    expect(await metricasVozRepo.contarPendientes(db)).toBe(0);
    expect((await db.getFirstAsync('SELECT sincronizado FROM interacciones_voz_pendientes')).sincronizado).toBe(SYNC.RECHAZADA);
  });

  it('si el servicio voice falla, el feed y las alarmas se actualizan igual', async () => {
    const { motor, endpoints, getDb } = setup({ registrar: async () => { throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'x'); } });
    await motor.registrarMetricaVoz(METRICA);
    const res = await motor.sincronizar();
    expect(res.feedActualizado).toBe(true);
    expect(endpoints.feed).toHaveBeenCalled();
    expect(await metricasVozRepo.contarPendientes(await getDb())).toBe(1); // se reintenta después
  });

  it('dentro de una corrida, las confirmaciones se suben antes que las métricas', async () => {
    const orden = [];
    const { motor, endpoints, getDb } = setup({ registrar: async () => { orden.push('metrica'); return {}; } });
    endpoints.confirm.mockImplementation(async (u, id, b) => { orden.push('confirmacion'); return { confirmado_en: b.confirmado_en, canal_confirmacion: b.canal }; });
    // las dos esperando a la vez (p. ej. después de estar sin red)
    const db = await getDb();
    await metricasVozRepo.encolar(db, { ...METRICA, creado_en: 'x' });
    await colaRepo.encolar(db, { instancia_id: 'i1', canal: 'voz', confirmado_en: '2026-10-15T11:30:00.000Z', creado_en: 'x' });
    await motor.sincronizar();
    expect(orden).toEqual(['confirmacion', 'metrica']);
  });

  it('cerrar sesión vacía también la cola de métricas', async () => {
    const { motor, getDb } = setup({ registrar: async () => { throw new ApiError(0, 'NETWORK', 'x'); } });
    await motor.registrarMetricaVoz(METRICA);
    await motor.borrarTodo();
    expect(await metricasVozRepo.contarPendientes(await getDb())).toBe(0);
  });
});
