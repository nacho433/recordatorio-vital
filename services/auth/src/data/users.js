// Acceso a datos: auth.users
const { getPool } = require('@rv/shared');

// Columnas que pueden salir del servicio (nunca password_hash)
const PUBLIC_COLUMNS = `id, nombre_completo, fecha_nacimiento, rol, telefono, email, zona_horaria, created_at, updated_at`;

const UPDATABLE = ['nombre_completo', 'fecha_nacimiento', 'telefono', 'zona_horaria'];

async function insertUser(client, u) {
  const { rows } = await client.query(
    `INSERT INTO auth.users (nombre_completo, fecha_nacimiento, rol, telefono, email, password_hash, zona_horaria)
     VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, 'America/Argentina/Buenos_Aires'))
     RETURNING ${PUBLIC_COLUMNS}`,
    [u.nombre_completo, u.fecha_nacimiento ?? null, u.rol, u.telefono ?? null, u.email, u.password_hash, u.zona_horaria ?? null],
  );
  return rows[0];
}

async function findByEmailWithHash(email) {
  const { rows } = await getPool().query(
    `SELECT ${PUBLIC_COLUMNS}, password_hash FROM auth.users WHERE email = $1`,
    [email],
  );
  return rows[0];
}

async function findById(id) {
  const { rows } = await getPool().query(`SELECT ${PUBLIC_COLUMNS} FROM auth.users WHERE id = $1`, [id]);
  return rows[0];
}

async function updateUser(id, fields) {
  const keys = UPDATABLE.filter((k) => fields[k] !== undefined);
  if (!keys.length) return findById(id);
  const sets = keys.map((k, i) => `${k} = $${i + 2}`);
  const { rows } = await getPool().query(
    `UPDATE auth.users SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`,
    [id, ...keys.map((k) => fields[k])],
  );
  return rows[0];
}

module.exports = { insertUser, findByEmailWithHash, findById, updateUser };
