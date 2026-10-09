// Acceso a datos: reminders.appointments (consultas, estudios y análisis)
const { getPool } = require('@rv/shared');

const COLUMNS = `id, user_id, categoria, titulo, profesional_especialidad, lugar, fecha_hora, notas, estado, created_at`;
const FIELDS = ['categoria', 'titulo', 'profesional_especialidad', 'lugar', 'fecha_hora', 'notas', 'estado'];

// Estados en los que la cita todavía debe recordarse
const VIGENTES = ['agendada', 'confirmada'];

async function insert(userId, a) {
  const { rows } = await getPool().query(
    `INSERT INTO reminders.appointments (user_id, categoria, titulo, profesional_especialidad, lugar, fecha_hora, notas)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLUMNS}`,
    [userId, a.categoria, a.titulo, a.profesional_especialidad ?? null, a.lugar ?? null, a.fecha_hora, a.notas ?? null],
  );
  return rows[0];
}

async function update(userId, id, fields) {
  const keys = FIELDS.filter((k) => fields[k] !== undefined);
  if (!keys.length) return findById(userId, id);
  const sets = keys.map((k, i) => `${k} = $${i + 3}`);
  const { rows } = await getPool().query(
    `UPDATE reminders.appointments SET ${sets.join(', ')} WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
    [id, userId, ...keys.map((k) => fields[k])],
  );
  return rows[0];
}

async function findById(userId, id) {
  const { rows } = await getPool().query(
    `SELECT ${COLUMNS} FROM reminders.appointments WHERE id = $1 AND user_id = $2`,
    [id, userId],
  );
  return rows[0];
}

async function listByUser(userId, { from, to }) {
  const { rows } = await getPool().query(
    `SELECT ${COLUMNS} FROM reminders.appointments
      WHERE user_id = $1 AND ($2::timestamptz IS NULL OR fecha_hora >= $2) AND ($3::timestamptz IS NULL OR fecha_hora <= $3)
      ORDER BY fecha_hora`,
    [userId, from ?? null, to ?? null],
  );
  return rows;
}

// Citas vigentes de un usuario dentro de una ventana (para generar instancias)
async function upcomingByUser(userId, from, to) {
  const { rows } = await getPool().query(
    `SELECT id, fecha_hora FROM reminders.appointments
      WHERE user_id = $1 AND estado = ANY($2) AND fecha_hora > $3 AND fecha_hora <= $4`,
    [userId, VIGENTES, from, to],
  );
  return rows;
}

async function usersWithUpcoming(from) {
  const { rows } = await getPool().query(
    'SELECT DISTINCT user_id FROM reminders.appointments WHERE estado = ANY($1) AND fecha_hora > $2',
    [VIGENTES, from],
  );
  return rows.map((r) => r.user_id);
}

module.exports = { insert, update, findById, listByUser, upcomingByUser, usersWithUpcoming, VIGENTES };
