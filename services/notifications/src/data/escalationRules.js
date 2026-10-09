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

module.exports = { forUser };
