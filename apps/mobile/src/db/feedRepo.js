// feed_cache: espejo local de las instancias de recordatorio
import { SYNC } from './schema';

const COLS = 'id, user_id, tipo_origen, origen_id, titulo, programado_para, estado, canal_confirmacion, confirmado_en, sincronizado_en, aviso';

// Instancias con una confirmación local que todavía no subió
const CON_PENDIENTE = `SELECT instancia_id FROM confirmaciones_pendientes WHERE sincronizado = ${SYNC.PENDIENTE}`;

// Guarda el feed recibido para la ventana [desde, hasta].
// Regla: la confirmación local manda. Si una instancia tiene una confirmación
// en la cola sin subir, sigue figurando 'confirmado' aunque el backend todavía
// diga 'pendiente' u 'omitido'.
// Las instancias de la ventana que el backend ya no devuelve (p. ej. un remedio
// dado de baja) se borran, salvo que tengan una confirmación sin subir.
export async function guardarVentana(db, userId, filas, { desde, hasta, limpiarAntesDe }) {
  await db.withTransactionAsync(async () => {
    for (const f of filas) {
      await db.runAsync(
        `INSERT INTO feed_cache (${COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           user_id = excluded.user_id, tipo_origen = excluded.tipo_origen, origen_id = excluded.origen_id,
           titulo = excluded.titulo, programado_para = excluded.programado_para,
           estado = excluded.estado, canal_confirmacion = excluded.canal_confirmacion,
           confirmado_en = excluded.confirmado_en, sincronizado_en = excluded.sincronizado_en,
           aviso = excluded.aviso
         WHERE feed_cache.id NOT IN (${CON_PENDIENTE})`,
        [f.id, f.user_id, f.tipo_origen, f.origen_id, f.titulo, f.programado_para, f.estado,
          f.canal_confirmacion, f.confirmado_en, f.sincronizado_en, f.aviso ?? null],
      );
    }
    const ids = filas.map((f) => f.id);
    await db.runAsync(
      `DELETE FROM feed_cache
        WHERE user_id = ? AND programado_para >= ? AND programado_para <= ?
          AND id NOT IN (${ids.map(() => '?').join(',') || "''"})
          AND id NOT IN (${CON_PENDIENTE})`,
      [userId, desde, hasta, ...ids],
    );
    // Limpieza: lo viejo ya no se muestra ni se programa
    await db.runAsync(
      `DELETE FROM feed_cache WHERE programado_para < ? AND id NOT IN (${CON_PENDIENTE})`,
      [limpiarAntesDe],
    );
  });
}

export function delRango(db, userId, desde, hasta) {
  return db.getAllAsync(
    `SELECT ${COLS} FROM feed_cache WHERE user_id = ? AND programado_para >= ? AND programado_para < ?
     ORDER BY programado_para`,
    [userId, desde, hasta],
  );
}

export function obtener(db, id) {
  return db.getFirstAsync(`SELECT ${COLS} FROM feed_cache WHERE id = ?`, [id]);
}

export async function marcarConfirmado(db, id, { canal, confirmado_en }) {
  await db.runAsync(
    "UPDATE feed_cache SET estado = 'confirmado', canal_confirmacion = ?, confirmado_en = ? WHERE id = ?",
    [canal, confirmado_en, id],
  );
}

// Lo que corresponde programar como alarma: futuro y sin resolver
export function programables(db, userId, ahoraISO, limite = 60) {
  return db.getAllAsync(
    `SELECT ${COLS} FROM feed_cache
      WHERE user_id = ? AND programado_para > ? AND estado IN ('pendiente', 'notificado')
      ORDER BY programado_para LIMIT ?`,
    [userId, ahoraISO, limite],
  );
}

// Controles de presión todavía sin cumplir (6R.6b), incluidos los ya omitidos:
// una lectura tardía con medido_en en su ventana igual los cumple
export function controlesSinCumplir(db, userId) {
  return db.getAllAsync(
    `SELECT ${COLS} FROM feed_cache
      WHERE user_id = ? AND tipo_origen = 'medicion_presion' AND estado IN ('pendiente', 'notificado', 'omitido')
      ORDER BY programado_para`,
    [userId],
  );
}

export async function vaciar(db) {
  await db.runAsync('DELETE FROM feed_cache');
}
