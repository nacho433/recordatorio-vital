// confirmaciones_pendientes: cola de confirmaciones hechas en el teléfono que
// esperan subir al backend (que es idempotente: reenviar nunca duplica).
import { SYNC } from './schema';

// Devuelve true si se encoló; false si esa instancia ya estaba en la cola
// (doble toque sin conexión: lo absorbe el índice único por instancia_id)
export async function encolar(db, { instancia_id, canal = 'toque', confirmado_en, creado_en }) {
  const res = await db.runAsync(
    `INSERT OR IGNORE INTO confirmaciones_pendientes (instancia_id, canal, confirmado_en, creado_en)
     VALUES (?, ?, ?, ?)`,
    [instancia_id, canal, confirmado_en, creado_en],
  );
  return res.changes > 0;
}

export function pendientes(db) {
  return db.getAllAsync(
    `SELECT id, instancia_id, canal, confirmado_en, intentos, sincronizado, ultimo_error, creado_en
       FROM confirmaciones_pendientes WHERE sincronizado = ? ORDER BY id`,
    [SYNC.PENDIENTE],
  );
}

export async function contarPendientes(db) {
  const row = await db.getFirstAsync(
    'SELECT COUNT(*) AS n FROM confirmaciones_pendientes WHERE sincronizado = ?',
    [SYNC.PENDIENTE],
  );
  return row.n;
}

export async function marcarSubida(db, id) {
  await db.runAsync(
    'UPDATE confirmaciones_pendientes SET sincronizado = ?, intentos = intentos + 1, ultimo_error = NULL WHERE id = ?',
    [SYNC.SUBIDA, id],
  );
}

// Falla transitoria (sin red, servidor caído): se reintenta en la próxima corrida
export async function marcarFallo(db, id, error) {
  await db.runAsync(
    'UPDATE confirmaciones_pendientes SET intentos = intentos + 1, ultimo_error = ? WHERE id = ?',
    [String(error).slice(0, 500), id],
  );
}

// Rechazo permanente del backend (instancia inexistente, conflicto, datos
// inválidos): no se reintenta para siempre
export async function marcarRechazada(db, id, error) {
  await db.runAsync(
    'UPDATE confirmaciones_pendientes SET sincronizado = ?, intentos = intentos + 1, ultimo_error = ? WHERE id = ?',
    [SYNC.RECHAZADA, String(error).slice(0, 500), id],
  );
}

export async function vaciar(db) {
  await db.runAsync('DELETE FROM confirmaciones_pendientes');
}
