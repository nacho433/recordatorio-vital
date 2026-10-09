// Acceso a datos: auth.accessibility_profiles (uno por usuario)
const { getPool } = require('@rv/shared');

const COLUMNS = 'nivel_soporte, escala_fuente, nivel_contraste, densidad, ajuste_manual, updated_at';

async function insertDefault(client, userId) {
  await client.query(
    'INSERT INTO auth.accessibility_profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING',
    [userId],
  );
}

async function findByUser(userId) {
  const { rows } = await getPool().query(
    `SELECT ${COLUMNS} FROM auth.accessibility_profiles WHERE user_id = $1`,
    [userId],
  );
  return rows[0];
}

async function upsert(userId, p) {
  const { rows } = await getPool().query(
    `INSERT INTO auth.accessibility_profiles
       (user_id, nivel_soporte, escala_fuente, nivel_contraste, densidad, ajuste_manual, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (user_id) DO UPDATE SET
       nivel_soporte = EXCLUDED.nivel_soporte, escala_fuente = EXCLUDED.escala_fuente,
       nivel_contraste = EXCLUDED.nivel_contraste, densidad = EXCLUDED.densidad,
       ajuste_manual = EXCLUDED.ajuste_manual, updated_at = now()
     RETURNING ${COLUMNS}`,
    [userId, p.nivel_soporte, p.escala_fuente, p.nivel_contraste, p.densidad, p.ajuste_manual],
  );
  return rows[0];
}

module.exports = { insertDefault, findByUser, upsert };
