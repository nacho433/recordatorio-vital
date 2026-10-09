// Acceso a datos: notifications.notification_log (serie temporal particionada)
const { getPool } = require('@rv/shared');

const COLUMNS = 'id, reminder_instance_id, destinatario_id, canal, nivel_escalamiento, estado_entrega, enviado_en';

async function insert(entry) {
  const { rows } = await getPool().query(
    `INSERT INTO notifications.notification_log
       (reminder_instance_id, destinatario_id, canal, nivel_escalamiento, estado_entrega, enviado_en)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
    [entry.reminder_instance_id ?? null, entry.destinatario_id, entry.canal, entry.nivel_escalamiento,
      entry.estado_entrega, entry.enviado_en],
  );
  return rows[0];
}

// Evita repetir un aviso ya enviado si un evento se reprocesa
async function exists({ reminder_instance_id, destinatario_id, nivel_escalamiento }) {
  if (!reminder_instance_id) return false;
  const { rowCount } = await getPool().query(
    `SELECT 1 FROM notifications.notification_log
      WHERE reminder_instance_id = $1 AND destinatario_id = $2 AND nivel_escalamiento = $3 LIMIT 1`,
    [reminder_instance_id, destinatario_id, nivel_escalamiento],
  );
  return rowCount > 0;
}

async function listByRecipient(userId, from, to) {
  const { rows } = await getPool().query(
    `SELECT ${COLUMNS} FROM notifications.notification_log
      WHERE destinatario_id = $1 AND enviado_en >= $2 AND enviado_en <= $3
      ORDER BY enviado_en DESC`,
    [userId, from, to],
  );
  return rows;
}

module.exports = { insert, exists, listByRecipient };
