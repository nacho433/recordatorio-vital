// lecturas_pendientes (Fase 6R.1b): lecturas de presión cargadas a mano que
// esperan llegar al servicio health. id_origen es el UUID que se generó UNA vez
// al crear la lectura: cada reintento reenvía el mismo, y el servidor no la
// registra dos veces. Privacidad: la fila se borra apenas el servidor confirma
// (o la rechaza para siempre); en el teléfono solo quedan las pendientes.
import { SYNC } from './schema';

export async function encolar(db, { id_origen, fuente, sistolica, diastolica, frecuencia_cardiaca, medido_en, creado_en }) {
  const r = await db.runAsync(
    `INSERT INTO lecturas_pendientes
       (id_origen, fuente, sistolica, diastolica, frecuencia_cardiaca, medido_en, creado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id_origen, fuente, sistolica ?? null, diastolica ?? null, frecuencia_cardiaca ?? null, medido_en, creado_en],
  );
  return r.lastInsertRowId;
}

// Pulso del reloj (6R.2b): la Data Layer puede entregar el mismo DataItem más
// de una vez (por ejemplo, si no se llegó a confirmar). id_origen es UNIQUE, así
// que una entrega repetida no duplica. Devuelve true si la fila es nueva.
export async function encolarSiNoExiste(db, { id_origen, fuente, sistolica, diastolica, frecuencia_cardiaca, medido_en, creado_en }) {
  const r = await db.runAsync(
    `INSERT OR IGNORE INTO lecturas_pendientes
       (id_origen, fuente, sistolica, diastolica, frecuencia_cardiaca, medido_en, creado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id_origen, fuente, sistolica ?? null, diastolica ?? null, frecuencia_cardiaca ?? null, medido_en, creado_en],
  );
  return r.changes > 0;
}

export function pendientes(db) {
  return db.getAllAsync(
    `SELECT id, id_origen, fuente, sistolica, diastolica, frecuencia_cardiaca, medido_en, intentos_sync, ultimo_error
       FROM lecturas_pendientes WHERE sincronizado = ? ORDER BY id`,
    [SYNC.PENDIENTE],
  );
}

export async function contarPendientes(db) {
  const row = await db.getFirstAsync('SELECT COUNT(*) AS n FROM lecturas_pendientes WHERE sincronizado = ?', [SYNC.PENDIENTE]);
  return row.n;
}

// El servidor la tiene (nueva o repetida) o la rechazó para siempre: no queda en el teléfono
export async function borrar(db, id) {
  await db.runAsync('DELETE FROM lecturas_pendientes WHERE id = ?', [id]);
}

export async function marcarFallo(db, id, error) {
  await db.runAsync(
    'UPDATE lecturas_pendientes SET intentos_sync = intentos_sync + 1, ultimo_error = ? WHERE id = ?',
    [String(error).slice(0, 500), id],
  );
}

export async function vaciar(db) {
  await db.runAsync('DELETE FROM lecturas_pendientes');
}
