// Acceso a datos: auth.auth_sessions (refresh tokens guardados como hash)
const { getPool } = require('@rv/shared');

async function insertSession(client, { user_id, token_hash, expira_en }) {
  await client.query(
    'INSERT INTO auth.auth_sessions (user_id, token_hash, expira_en) VALUES ($1, $2, $3)',
    [user_id, token_hash, expira_en],
  );
}

// Consume la sesión (la borra) y devuelve sus datos: base de la rotación
async function consumeSession(client, token_hash) {
  const { rows } = await client.query(
    'DELETE FROM auth.auth_sessions WHERE token_hash = $1 RETURNING user_id, expira_en',
    [token_hash],
  );
  return rows[0];
}

async function deleteSession(token_hash) {
  await getPool().query('DELETE FROM auth.auth_sessions WHERE token_hash = $1', [token_hash]);
}

module.exports = { insertSession, consumeSession, deleteSession };
