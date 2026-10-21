import { crearDbDePrueba } from '../../testing/sqlJsDb';
import { MIGRACIONES, migrar, SYNC } from '../schema';
import * as caidasRepo from '../caidasRepo';
import * as colaRepo from '../colaRepo';
import * as metricasVozRepo from '../metricasVozRepo';
import { createMotor } from '../../sync/motor';
import { ApiError } from '@rv/client';

const AHORA = new Date('2026-10-15T12:00:00.000Z');
const SIN_RED = () => new ApiError(0, 'NETWORK', 'sin red');

describe('migración local v2 → v3', () => {
  it('un teléfono con la base de la Fase 5 suma caidas_pendientes sin perder datos', async () => {
    const db = await crearDbDePrueba({ sinMigrar: true });
    await db.execAsync(MIGRACIONES[0]);
    await db.execAsync(MIGRACIONES[1]);
    await db.execAsync('PRAGMA user_version = 2');
    await colaRepo.encolar(db, { instancia_id: 'i1', confirmado_en: 'x', creado_en: 'x' });
    await metricasVozRepo.encolar(db, { intencion: 'confirmar', exito: true, intentos: 1, reconocido_en: 'x', creado_en: 'x' });

    await migrar(db);

    expect((await db.getFirstAsync('PRAGMA user_version')).user_version).toBe(MIGRACIONES.length);
    expect(await colaRepo.contarPendientes(db)).toBe(1);
    expect(await metricasVozRepo.contarPendientes(db)).toBe(1);
    expect(await caidasRepo.contarPendientes(db)).toBe(0);
  });

  it('caidas_pendientes tiene exactamente las columnas del plan', async () => {
    const db = await crearDbDePrueba();
    const cols = (await db.getAllAsync('PRAGMA table_info(caidas_pendientes)')).map((c) => [c.name, c.type, c.notnull, c.dflt_value]);
    expect(cols).toEqual([
      ['id', 'INTEGER', 0, null],
      ['detectado_en', 'TEXT', 1, null],
      ['lat', 'REAL', 0, null],
      ['lon', 'REAL', 0, null],
      ['sincronizado', 'INTEGER', 1, '0'],
      ['intentos_sync', 'INTEGER', 1, '0'],
      ['ultimo_error', 'TEXT', 0, null],
      ['creado_en', 'TEXT', 1, null],
    ]);
    const indices = (await db.getAllAsync('PRAGMA index_list(caidas_pendientes)')).map((i) => i.name);
    expect(indices).toContain('idx_caidas_pend_sync');
  });
});

function setup({ online = true, registrarCaida, relationships } = {}) {
  let db;
  const getDb = async () => { db ??= await crearDbDePrueba(); return db; };
  const backend = { online, caidas: [], llamadas: [] };
  const anotar = (nombre, fn) => async (...args) => { backend.llamadas.push(nombre); return fn(...args); };
  const endpoints = {
    registrarCaida: jest.fn(anotar('caida', registrarCaida ?? (async (detectado_en, ubicacion) => {
      if (!backend.online) throw SIN_RED();
      backend.caidas.push({ detectado_en, ubicacion });
      return { id: 'f1', estado: 'notificado' };
    }))),
    confirm: jest.fn(anotar('confirmacion', async (u, id, body) => {
      if (!backend.online) throw SIN_RED();
      return { id, canal_confirmacion: body.canal, confirmado_en: body.confirmado_en };
    })),
    registrarInteraccionVoz: jest.fn(anotar('voz', async () => { if (!backend.online) throw SIN_RED(); })),
    feed: jest.fn(anotar('feed', async () => { if (!backend.online) throw SIN_RED(); return []; })),
    relationships: jest.fn(relationships ?? (async () => [])),
  };
  const motor = createMotor({
    getDb,
    endpoints,
    alarmas: { reprogramar: async () => 0, cancelar: async () => {}, cancelarTodas: async () => {} },
    getUsuario: async () => ({ id: 'u1', rol: 'adulto_mayor' }),
    ahora: () => AHORA,
    logger: { warn() {} },
  });
  return { motor, backend, endpoints, getDb };
}

describe('pedido de ayuda en el motor', () => {
  it('con red: se envía en el momento, con el instante del teléfono y la ubicación', async () => {
    const { motor, backend, getDb } = setup();
    expect(await motor.pedirAyuda({ ubicacion: { lat: -34.6, lon: -58.38 } })).toEqual({ enviada: true });
    expect(backend.caidas).toEqual([{ detectado_en: AHORA.toISOString(), ubicacion: { lat: -34.6, lon: -58.38 } }]);
    const [fila] = await (await getDb()).getAllAsync('SELECT * FROM caidas_pendientes');
    expect(fila).toMatchObject({ sincronizado: SYNC.SUBIDA, lat: -34.6, lon: -58.38 });
  });

  it('sin ubicación no manda el campo', async () => {
    const { motor, endpoints } = setup();
    await motor.pedirAyuda();
    expect(endpoints.registrarCaida).toHaveBeenCalledWith(AHORA.toISOString(), undefined);
  });

  it('sin red: queda en la cola y el sync la sube cuando vuelve la red, una sola vez', async () => {
    const { motor, backend, getDb } = setup({ online: false });
    expect(await motor.pedirAyuda()).toEqual({ enviada: false });
    await motor.sincronizar();
    const db = await getDb();
    const [pend] = await caidasRepo.pendientes(db);
    expect(pend.ultimo_error).toBe('sin conexión');
    expect((await motor.estado()).caidasPendientes).toBe(1);

    backend.online = true;
    await motor.sincronizar();
    expect(backend.caidas).toHaveLength(1);
    expect(backend.caidas[0].detectado_en).toBe(AHORA.toISOString()); // el instante real, aunque llegue tarde
    expect(await caidasRepo.contarPendientes(db)).toBe(0);
  });

  it('un 503 (caída guardada sin aviso) no es permanente: se reintenta', async () => {
    let intentos = 0;
    const { motor, getDb } = setup({
      registrarCaida: async () => {
        intentos += 1;
        if (intentos === 1) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'reintentá');
        return { estado: 'notificado' };
      },
    });
    expect((await motor.pedirAyuda()).enviada).toBe(false);
    await motor.sincronizar();
    expect(intentos).toBe(2);
    expect(await caidasRepo.contarPendientes(await getDb())).toBe(0);
  });

  it('un rechazo permanente (400) no traba la cola', async () => {
    const { motor, getDb } = setup({ registrarCaida: async () => { throw new ApiError(400, 'VALIDATION_ERROR', 'x'); } });
    await motor.pedirAyuda();
    const [fila] = await (await getDb()).getAllAsync('SELECT sincronizado, ultimo_error FROM caidas_pendientes');
    expect(fila.sincronizado).toBe(SYNC.RECHAZADA);
    expect(fila.ultimo_error).toMatch(/VALIDATION_ERROR/);
  });

  it('prioridad: caídas antes que confirmaciones, métricas de voz y feed', async () => {
    const { motor, backend, getDb } = setup({ online: false });
    const db = await getDb();
    await colaRepo.encolar(db, { instancia_id: 'i1', confirmado_en: 'x', creado_en: 'x' });
    await metricasVozRepo.encolar(db, { intencion: 'confirmar', exito: true, intentos: 1, reconocido_en: 'x', creado_en: 'x' });
    await caidasRepo.encolar(db, { detectado_en: AHORA.toISOString(), creado_en: AHORA.toISOString() });

    backend.online = true;
    backend.llamadas.length = 0;
    await motor.sincronizar();
    expect(backend.llamadas).toEqual(['caida', 'confirmacion', 'voz', 'feed']);
  });

  it('sin red en las caídas no intenta el resto (mismo criterio que las otras colas)', async () => {
    const { motor, backend, getDb } = setup({ online: false });
    const db = await getDb();
    await caidasRepo.encolar(db, { detectado_en: 'a', creado_en: 'a' });
    await colaRepo.encolar(db, { instancia_id: 'i1', confirmado_en: 'x', creado_en: 'x' });
    const res = await motor.sincronizar();
    expect(res.error).toBe('sin_conexion');
    expect(backend.llamadas).toEqual(['caida']);
  });

  it('cerrar sesión borra la cola de caídas', async () => {
    const { motor, getDb } = setup({ online: false });
    await motor.pedirAyuda();
    await motor.borrarTodo();
    expect(await caidasRepo.contarPendientes(await getDb())).toBe(0);
  });
});

describe('teléfonos de los acompañantes', () => {
  it('guarda solo vínculos activos con teléfono y los conserva sin red', async () => {
    const { motor, backend } = setup({
      relationships: async () => {
        if (!backend.online) throw SIN_RED();
        return [
          { estado: 'activo', cuidador_nombre: 'Juan', cuidador_telefono: '+54 11 5555-1111' },
          { estado: 'activo', cuidador_nombre: 'Sin teléfono', cuidador_telefono: null },
          { estado: 'pendiente', cuidador_nombre: 'Pendiente', cuidador_telefono: null },
        ];
      },
    });
    await motor.sincronizar();
    expect(await motor.acompanantes()).toEqual([{ nombre: 'Juan', telefono: '+54 11 5555-1111' }]);

    backend.online = false;
    await motor.sincronizar();
    expect(await motor.acompanantes()).toEqual([{ nombre: 'Juan', telefono: '+54 11 5555-1111' }]);
  });

  it('si el listado falla, el sync no falla', async () => {
    const { motor } = setup({ relationships: async () => { throw new ApiError(502, 'BAD_GATEWAY', 'x'); } });
    const res = await motor.sincronizar();
    expect(res).toMatchObject({ feedActualizado: true, error: null });
    expect(await motor.acompanantes()).toEqual([]);
  });

  it('la explicación del botón se muestra una sola vez', async () => {
    const { motor } = setup();
    expect(await motor.ayudaExplicada()).toBe(false);
    await motor.marcarAyudaExplicada();
    expect(await motor.ayudaExplicada()).toBe(true);
  });
});
