// Acceso a datos: reminders.medications y reminders.medication_schedules.
// Toda consulta filtra por user_id: un medicamento solo existe bajo su dueño.
const { getPool } = require('@rv/shared');

const MED_FIELDS = ['nombre', 'dosis', 'instrucciones', 'fecha_inicio', 'fecha_fin'];

// Medicamento con sus horarios agregados (hora en formato HH:MM)
const SELECT_WITH_SCHEDULES = `
  SELECT m.id, m.user_id, m.nombre, m.dosis, m.instrucciones, m.activo,
         m.fecha_inicio, m.fecha_fin, m.created_at,
         COALESCE(
           json_agg(json_build_object('id', s.id, 'hora', to_char(s.hora, 'HH24:MI'), 'dias_semana', s.dias_semana)
                    ORDER BY s.hora) FILTER (WHERE s.id IS NOT NULL),
           '[]'
         ) AS horarios
    FROM reminders.medications m
    LEFT JOIN reminders.medication_schedules s ON s.medication_id = m.id`;

async function insert(client, userId, med) {
  const { rows } = await client.query(
    `INSERT INTO reminders.medications (user_id, nombre, dosis, instrucciones, fecha_inicio, fecha_fin)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [userId, med.nombre, med.dosis ?? null, med.instrucciones ?? null, med.fecha_inicio ?? null, med.fecha_fin ?? null],
  );
  return rows[0].id;
}

async function update(client, userId, id, fields) {
  const keys = MED_FIELDS.filter((k) => fields[k] !== undefined);
  if (!keys.length) return;
  const sets = keys.map((k, i) => `${k} = $${i + 3}`);
  await client.query(
    `UPDATE reminders.medications SET ${sets.join(', ')} WHERE id = $1 AND user_id = $2`,
    [id, userId, ...keys.map((k) => fields[k])],
  );
}

async function replaceSchedules(client, medicationId, horarios) {
  await client.query('DELETE FROM reminders.medication_schedules WHERE medication_id = $1', [medicationId]);
  for (const h of horarios) {
    await client.query(
      'INSERT INTO reminders.medication_schedules (medication_id, hora, dias_semana) VALUES ($1, $2, $3)',
      [medicationId, h.hora, h.dias_semana],
    );
  }
}

async function setActive(userId, id, activo) {
  const { rowCount } = await getPool().query(
    'UPDATE reminders.medications SET activo = $3 WHERE id = $1 AND user_id = $2',
    [id, userId, activo],
  );
  return rowCount > 0;
}

async function findById(userId, id, db = getPool()) {
  const { rows } = await db.query(
    `${SELECT_WITH_SCHEDULES} WHERE m.id = $1 AND m.user_id = $2 GROUP BY m.id`,
    [id, userId],
  );
  return rows[0];
}

async function listByUser(userId, { incluirInactivos = false } = {}) {
  const { rows } = await getPool().query(
    `${SELECT_WITH_SCHEDULES} WHERE m.user_id = $1 ${incluirInactivos ? '' : 'AND m.activo'}
     GROUP BY m.id ORDER BY m.nombre`,
    [userId],
  );
  return rows;
}

// Horarios de los medicamentos activos de un usuario (para generar instancias)
async function activeSchedulesByUser(userId) {
  const { rows } = await getPool().query(
    `SELECT m.id AS medication_id, m.fecha_inicio, m.fecha_fin,
            to_char(s.hora, 'HH24:MI') AS hora, s.dias_semana
       FROM reminders.medications m
       JOIN reminders.medication_schedules s ON s.medication_id = m.id
      WHERE m.user_id = $1 AND m.activo`,
    [userId],
  );
  return rows;
}

async function usersWithActiveMedication() {
  const { rows } = await getPool().query('SELECT DISTINCT user_id FROM reminders.medications WHERE activo');
  return rows.map((r) => r.user_id);
}

module.exports = {
  insert, update, replaceSchedules, setActive, findById, listByUser, activeSchedulesByUser, usersWithActiveMedication,
};
