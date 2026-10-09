// Acceso a datos: notifications.device_tokens
const { getPool } = require('@rv/shared');

const COLUMNS = 'id, user_id, plataforma, activo, updated_at';

// Registrar un token existente lo reasigna al usuario actual y lo reactiva
// (p. ej., otra persona inicia sesión en el mismo teléfono)
async function upsert(userId, { plataforma, push_token }) {
  const { rows } = await getPool().query(
    `INSERT INTO notifications.device_tokens (user_id, plataforma, push_token)
     VALUES ($1, $2, $3)
     ON CONFLICT (push_token) DO UPDATE
       SET user_id = EXCLUDED.user_id, plataforma = EXCLUDED.plataforma, activo = true, updated_at = now()
     RETURNING ${COLUMNS}`,
    [userId, plataforma, push_token],
  );
  return rows[0];
}

async function deactivate(userId, id) {
  const { rowCount } = await getPool().query(
    'UPDATE notifications.device_tokens SET activo = false, updated_at = now() WHERE id = $1 AND user_id = $2',
    [id, userId],
  );
  return rowCount > 0;
}

async function listByUser(userId) {
  const { rows } = await getPool().query(
    `SELECT ${COLUMNS} FROM notifications.device_tokens WHERE user_id = $1 AND activo ORDER BY updated_at DESC`,
    [userId],
  );
  return rows;
}

// Tokens activos para enviar (incluye el token; nunca sale por la API)
async function activeTokens(userId) {
  const { rows } = await getPool().query(
    'SELECT plataforma, push_token FROM notifications.device_tokens WHERE user_id = $1 AND activo',
    [userId],
  );
  return rows;
}

// Tokens que el proveedor push rechazó (app desinstalada, token vencido)
async function deactivateByPushTokens(pushTokens) {
  await getPool().query(
    'UPDATE notifications.device_tokens SET activo = false, updated_at = now() WHERE push_token = ANY($1)',
    [pushTokens],
  );
}

module.exports = { upsert, deactivate, listByUser, activeTokens, deactivateByPushTokens };
