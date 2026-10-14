// Acceso a datos: notifications.escalation_rules
const { getPool } = require('@rv/shared');

// Reglas aplicables a un usuario para una condición: las propias si tiene,
// si no las globales (user_id NULL). Ordenadas por demora → nivel de escalada.
async function forUser(userId, condicion) {
  const { rows } = await getPool().query(
    `WITH propias AS (
       SELECT id, condicion, demora_minutos, accion FROM notifications.escalation_rules
        WHERE user_id = $1 AND condicion = $2
     )
     SELECT * FROM propias
     UNION ALL
     SELECT id, condicion, demora_minutos, accion FROM notifications.escalation_rules
      WHERE user_id IS NULL AND condicion = $2 AND NOT EXISTS (SELECT 1 FROM propias)
     ORDER BY demora_minutos, id`,
    [userId, condicion],
  );
  return rows;
}

// --- Administración desde el panel (tabla de la Fase 2.5; sin columnas nuevas) ---
const COLUMNS = 'id, user_id, condicion, demora_minutos, accion';

async function listForUser(userId) {
  const { rows } = await getPool().query(
    `SELECT ${COLUMNS} FROM notifications.escalation_rules WHERE user_id = $1 ORDER BY condicion, demora_minutos, id`,
    [userId],
  );
  return rows;
}

async function listGlobal() {
  const { rows } = await getPool().query(
    `SELECT ${COLUMNS} FROM notifications.escalation_rules WHERE user_id IS NULL ORDER BY condicion, demora_minutos, id`,
  );
  return rows;
}

async function insert(userId, { condicion, demora_minutos, accion }) {
  const { rows } = await getPool().query(
    `INSERT INTO notifications.escalation_rules (user_id, condicion, demora_minutos, accion)
     VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
    [userId, condicion, demora_minutos, accion],
  );
  return rows[0];
}

// Solo reglas propias del usuario: las globales (user_id NULL) nunca se modifican desde acá
async function update(userId, id, { condicion, demora_minutos, accion }) {
  const { rows } = await getPool().query(
    `UPDATE notifications.escalation_rules SET condicion = $3, demora_minutos = $4, accion = $5
      WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
    [id, userId, condicion, demora_minutos, accion],
  );
  return rows[0];
}

async function remove(userId, id) {
  const { rowCount } = await getPool().query(
    'DELETE FROM notifications.escalation_rules WHERE id = $1 AND user_id = $2',
    [id, userId],
  );
  return rowCount > 0;
}

module.exports = { forUser, listForUser, listGlobal, insert, update, remove };
