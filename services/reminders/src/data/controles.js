// Acceso a datos: reminders.controles_presion (Fase 6R.6a).
// Toda consulta filtra por user_id: un control solo existe bajo su dueño.
const { getPool } = require('@rv/shared');

const COLUMNS = `id, user_id, to_char(hora, 'HH24:MI') AS hora, frecuencia_tipo, cada_n_dias, dias_semana,
                 fecha_inicio, activo, creado_por, created_at, updated_at`;

async function insert(userId, creadoPor, c) {
  const { rows } = await getPool().query(
    `INSERT INTO reminders.controles_presion
       (user_id, hora, frecuencia_tipo, cada_n_dias, dias_semana, fecha_inicio, creado_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLUMNS}`,
    [userId, c.hora, c.frecuencia_tipo, c.cada_n_dias ?? null, c.dias_semana ?? null, c.fecha_inicio, creadoPor],
  );
  return rows[0];
}

// Campos editables. La frecuencia se reemplaza completa (tipo y su parámetro):
// el servicio deja en NULL el parámetro del otro tipo, como exige el CHECK.
const EDITABLES = ['hora', 'frecuencia_tipo', 'cada_n_dias', 'dias_semana', 'fecha_inicio', 'activo'];

async function update(userId, id, fields) {
  const keys = EDITABLES.filter((k) => fields[k] !== undefined);
  const sets = [...keys.map((k, i) => `${k} = $${i + 3}`), 'updated_at = now()'];
  const { rows } = await getPool().query(
    `UPDATE reminders.controles_presion SET ${sets.join(', ')} WHERE id = $1 AND user_id = $2 RETURNING ${COLUMNS}`,
    [id, userId, ...keys.map((k) => fields[k])],
  );
  return rows[0];
}

async function findById(userId, id) {
  const { rows } = await getPool().query(
    `SELECT ${COLUMNS} FROM reminders.controles_presion WHERE id = $1 AND user_id = $2`,
    [id, userId],
  );
  return rows[0];
}

async function listByUser(userId, { incluirInactivos = false } = {}) {
  const { rows } = await getPool().query(
    `SELECT ${COLUMNS} FROM reminders.controles_presion
      WHERE user_id = $1 ${incluirInactivos ? '' : 'AND activo'} ORDER BY hora, created_at`,
    [userId],
  );
  return rows;
}

// Controles activos de un usuario (para generar instancias)
async function activeByUser(userId) {
  const { rows } = await getPool().query(
    `SELECT id, to_char(hora, 'HH24:MI') AS hora, frecuencia_tipo, cada_n_dias, dias_semana, fecha_inicio
       FROM reminders.controles_presion WHERE user_id = $1 AND activo`,
    [userId],
  );
  return rows;
}

async function usersWithActiveControl() {
  const { rows } = await getPool().query('SELECT DISTINCT user_id FROM reminders.controles_presion WHERE activo');
  return rows.map((r) => r.user_id);
}

module.exports = { insert, update, findById, listByUser, activeByUser, usersWithActiveControl };
