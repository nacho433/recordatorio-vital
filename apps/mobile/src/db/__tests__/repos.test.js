import { crearDbDePrueba } from '../../testing/sqlJsDb';
import * as feedRepo from '../feedRepo';
import * as colaRepo from '../colaRepo';
import * as metaRepo from '../metaRepo';
import { SYNC } from '../schema';

const fila = (id, programado_para, extra = {}) => ({
  id, user_id: 'u1', tipo_origen: 'medicacion', origen_id: 'm1', titulo: 'Enalapril 10 mg',
  programado_para, estado: 'pendiente', canal_confirmacion: null, confirmado_en: null,
  sincronizado_en: '2026-10-10T10:00:00.000Z', ...extra,
});
const VENTANA = { desde: '2026-10-10T03:00:00.000Z', hasta: '2026-10-12T10:00:00.000Z', limpiarAntesDe: '2026-10-08T10:00:00.000Z' };

let db;
beforeEach(async () => { db = await crearDbDePrueba(); });

describe('esquema local', () => {
  it('crea las tablas del modelo con sus índices', async () => {
    const tablas = (await db.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")).map((r) => r.name);
    expect(tablas).toEqual(expect.arrayContaining(['confirmaciones_pendientes', 'feed_cache', 'sync_meta']));
    const indices = (await db.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'index'")).map((r) => r.name);
    expect(indices).toEqual(expect.arrayContaining([
      'idx_feed_cache_programado', 'idx_feed_cache_estado', 'idx_conf_pend_sync', 'idx_conf_pend_instancia',
    ]));
  });
});

describe('cola de confirmaciones', () => {
  it('el doble toque sin conexión no encola dos veces', async () => {
    const c = { instancia_id: 'i1', confirmado_en: '2026-10-10T11:02:00.000Z', creado_en: '2026-10-10T11:02:00.000Z' };
    expect(await colaRepo.encolar(db, c)).toBe(true);
    expect(await colaRepo.encolar(db, { ...c, confirmado_en: '2026-10-10T11:03:00.000Z' })).toBe(false);
    const [p] = await colaRepo.pendientes(db);
    expect(p).toMatchObject({ instancia_id: 'i1', canal: 'toque', confirmado_en: '2026-10-10T11:02:00.000Z', intentos: 0 });
    expect(await colaRepo.contarPendientes(db)).toBe(1);
  });

  it('fallo transitorio: suma intentos y queda pendiente; rechazo: deja de estar pendiente', async () => {
    await colaRepo.encolar(db, { instancia_id: 'i1', confirmado_en: 'x', creado_en: 'x' });
    await colaRepo.encolar(db, { instancia_id: 'i2', confirmado_en: 'x', creado_en: 'x' });
    const [a, b] = await colaRepo.pendientes(db);
    await colaRepo.marcarFallo(db, a.id, 'sin conexión');
    await colaRepo.marcarRechazada(db, b.id, '404 NOT_FOUND');
    const pend = await colaRepo.pendientes(db);
    expect(pend).toHaveLength(1);
    expect(pend[0]).toMatchObject({ instancia_id: 'i1', intentos: 1, ultimo_error: 'sin conexión' });
    const rech = await db.getFirstAsync('SELECT sincronizado FROM confirmaciones_pendientes WHERE instancia_id = ?', ['i2']);
    expect(rech.sincronizado).toBe(SYNC.RECHAZADA);
  });
});

describe('feed_cache', () => {
  it('guarda la ventana y la consulta por día ordenada', async () => {
    await feedRepo.guardarVentana(db, 'u1', [fila('b', '2026-10-10T23:00:00.000Z'), fila('a', '2026-10-10T11:00:00.000Z')], VENTANA);
    const dia = await feedRepo.delRango(db, 'u1', '2026-10-10T03:00:00.000Z', '2026-10-11T03:00:00.000Z');
    expect(dia.map((f) => f.id)).toEqual(['a', 'b']);
  });

  it('guarda el texto del aviso de cita (migración local v7) para avisar sin red', async () => {
    await feedRepo.guardarVentana(db, 'u1', [fila('c', '2026-10-10T21:38:00.000Z', { tipo_origen: 'cita', aviso: 'Cardiólogo en 30 minutos (22:08).' })], VENTANA);
    expect((await feedRepo.obtener(db, 'c')).aviso).toBe('Cardiólogo en 30 minutos (22:08).');
    await feedRepo.guardarVentana(db, 'u1', [fila('a', '2026-10-10T11:00:00.000Z')], VENTANA);
    expect((await feedRepo.obtener(db, 'a')).aviso).toBeNull();
  });

  it('la confirmación local manda sobre lo que diga el backend', async () => {
    await feedRepo.guardarVentana(db, 'u1', [fila('a', '2026-10-10T11:00:00.000Z')], VENTANA);
    await colaRepo.encolar(db, { instancia_id: 'a', confirmado_en: '2026-10-10T11:05:00.000Z', creado_en: 'x' });
    await feedRepo.marcarConfirmado(db, 'a', { canal: 'toque', confirmado_en: '2026-10-10T11:05:00.000Z' });

    // el backend todavía no recibió la confirmación y además ya la marcó omitida
    await feedRepo.guardarVentana(db, 'u1', [fila('a', '2026-10-10T11:00:00.000Z', { estado: 'omitido' })], VENTANA);
    expect((await feedRepo.obtener(db, 'a')).estado).toBe('confirmado');

    // una vez subida, vale lo del backend
    const [c] = await colaRepo.pendientes(db);
    await colaRepo.marcarSubida(db, c.id);
    await feedRepo.guardarVentana(db, 'u1', [fila('a', '2026-10-10T11:00:00.000Z', { estado: 'confirmado', confirmado_en: '2026-10-10T11:05:00.000Z' })], VENTANA);
    expect((await feedRepo.obtener(db, 'a')).estado).toBe('confirmado');
  });

  it('borra lo que el backend ya no devuelve, salvo confirmaciones sin subir', async () => {
    await feedRepo.guardarVentana(db, 'u1', [fila('a', '2026-10-10T11:00:00.000Z'), fila('b', '2026-10-10T23:00:00.000Z'), fila('c', '2026-10-11T11:00:00.000Z')], VENTANA);
    await colaRepo.encolar(db, { instancia_id: 'b', confirmado_en: 'x', creado_en: 'x' });
    await feedRepo.guardarVentana(db, 'u1', [fila('a', '2026-10-10T11:00:00.000Z')], VENTANA);
    const ids = (await db.getAllAsync('SELECT id FROM feed_cache ORDER BY id')).map((r) => r.id);
    expect(ids).toEqual(['a', 'b']);
  });

  it('limpia lo viejo fuera de la retención', async () => {
    await feedRepo.guardarVentana(db, 'u1', [fila('vieja', '2026-10-01T11:00:00.000Z')], { ...VENTANA, limpiarAntesDe: '2026-09-01T00:00:00.000Z' });
    await feedRepo.guardarVentana(db, 'u1', [], VENTANA);
    expect(await feedRepo.obtener(db, 'vieja')).toBeNull();
  });

  it('programables: solo futuras y sin resolver', async () => {
    await feedRepo.guardarVentana(db, 'u1', [
      fila('pasada', '2026-10-10T08:00:00.000Z'),
      fila('futura', '2026-10-10T23:00:00.000Z'),
      fila('notificada', '2026-10-11T08:00:00.000Z', { estado: 'notificado' }),
      fila('confirmada', '2026-10-11T11:00:00.000Z', { estado: 'confirmado' }),
      fila('omitida', '2026-10-11T12:00:00.000Z', { estado: 'omitido' }),
    ], VENTANA);
    const p = await feedRepo.programables(db, 'u1', '2026-10-10T10:00:00.000Z');
    expect(p.map((f) => f.id)).toEqual(['futura', 'notificada']);
  });
});

describe('sync_meta', () => {
  it('guarda y actualiza valores', async () => {
    await metaRepo.escribir(db, metaRepo.CLAVES.ULTIMA_SYNC_OK, 'a');
    await metaRepo.escribir(db, metaRepo.CLAVES.ULTIMA_SYNC_OK, 'b');
    expect(await metaRepo.leer(db, metaRepo.CLAVES.ULTIMA_SYNC_OK)).toBe('b');
    expect(await metaRepo.leer(db, 'inexistente')).toBeNull();
  });
});
