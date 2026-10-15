// interacciones_voz_pendientes: cola de métricas de voz que esperan subir al
// servicio voice. Solo metadatos (intención, éxito, intentos, duración, instante).
// No son críticas como las confirmaciones, pero se encolan para no perder datos
// de evaluación de la tesina cuando la conversación ocurre sin red.
import { SYNC } from './schema';

export async function encolar(db, { intencion, exito, intentos, duracion_ms, reconocido_en, creado_en }) {
  await db.runAsync(
    `INSERT INTO interacciones_voz_pendientes (intencion, exito, intentos, duracion_ms, reconocido_en, creado_en)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [intencion, exito ? 1 : 0, intentos, duracion_ms ?? null, reconocido_en, creado_en],
  );
}

export function pendientes(db) {
  return db.getAllAsync(
    `SELECT id, intencion, exito, intentos, duracion_ms, reconocido_en, intentos_sync, ultimo_error
       FROM interacciones_voz_pendientes WHERE sincronizado = ? ORDER BY id`,
    [SYNC.PENDIENTE],
  );
}

export async function contarPendientes(db) {
  const row = await db.getFirstAsync('SELECT COUNT(*) AS n FROM interacciones_voz_pendientes WHERE sincronizado = ?', [SYNC.PENDIENTE]);
  return row.n;
}

export async function marcarSubida(db, id) {
  await db.runAsync(
    'UPDATE interacciones_voz_pendientes SET sincronizado = ?, intentos_sync = intentos_sync + 1, ultimo_error = NULL WHERE id = ?',
    [SYNC.SUBIDA, id],
  );
}

export async function marcarFallo(db, id, error) {
  await db.runAsync(
    'UPDATE interacciones_voz_pendientes SET intentos_sync = intentos_sync + 1, ultimo_error = ? WHERE id = ?',
    [String(error).slice(0, 500), id],
  );
}

export async function marcarRechazada(db, id, error) {
  await db.runAsync(
    'UPDATE interacciones_voz_pendientes SET sincronizado = ?, intentos_sync = intentos_sync + 1, ultimo_error = ? WHERE id = ?',
    [SYNC.RECHAZADA, String(error).slice(0, 500), id],
  );
}

export async function vaciar(db) {
  await db.runAsync('DELETE FROM interacciones_voz_pendientes');
}
