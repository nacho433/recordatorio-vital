// caidas_pendientes: cola de pedidos de ayuda que esperan llegar al servicio
// health. Es la cola más importante del teléfono: el motor la sube antes que
// cualquier otra. detectado_en es el instante en que la persona confirmó el
// pedido; el servidor lo usa para no registrar dos veces la misma caída.
import { SYNC } from './schema';

export async function encolar(db, { detectado_en, lat, lon, creado_en }) {
  const r = await db.runAsync(
    'INSERT INTO caidas_pendientes (detectado_en, lat, lon, creado_en) VALUES (?, ?, ?, ?)',
    [detectado_en, lat ?? null, lon ?? null, creado_en],
  );
  return r.lastInsertRowId;
}

export function pendientes(db) {
  return db.getAllAsync(
    `SELECT id, detectado_en, lat, lon, intentos_sync, ultimo_error
       FROM caidas_pendientes WHERE sincronizado = ? ORDER BY id`,
    [SYNC.PENDIENTE],
  );
}

export function obtener(db, id) {
  return db.getFirstAsync('SELECT * FROM caidas_pendientes WHERE id = ?', [id]);
}

export async function contarPendientes(db) {
  const row = await db.getFirstAsync('SELECT COUNT(*) AS n FROM caidas_pendientes WHERE sincronizado = ?', [SYNC.PENDIENTE]);
  return row.n;
}

export async function marcarSubida(db, id) {
  await db.runAsync(
    'UPDATE caidas_pendientes SET sincronizado = ?, intentos_sync = intentos_sync + 1, ultimo_error = NULL WHERE id = ?',
    [SYNC.SUBIDA, id],
  );
}

export async function marcarFallo(db, id, error) {
  await db.runAsync(
    'UPDATE caidas_pendientes SET intentos_sync = intentos_sync + 1, ultimo_error = ? WHERE id = ?',
    [String(error).slice(0, 500), id],
  );
}

export async function marcarRechazada(db, id, error) {
  await db.runAsync(
    'UPDATE caidas_pendientes SET sincronizado = ?, intentos_sync = intentos_sync + 1, ultimo_error = ? WHERE id = ?',
    [SYNC.RECHAZADA, String(error).slice(0, 500), id],
  );
}

export async function vaciar(db) {
  await db.runAsync('DELETE FROM caidas_pendientes');
}
