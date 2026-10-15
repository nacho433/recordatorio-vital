// Usuario de base propio del servicio health (regla 7.4: acceso restringido).
// Lo corre el job migrate después de las migraciones. Es idempotente: crea el
// usuario si no existe y, si existe, actualiza su contraseña y permisos.
//
// La contraseña viene de HEALTH_DB_PASSWORD (nunca de un archivo versionado).
// Permisos: SOLO el esquema health (leer, insertar, actualizar). Sin borrar,
// sin crear objetos, sin acceso a los esquemas de los demás servicios.
const { Client } = require('pg');

const ROL = 'health';
const OTROS_ESQUEMAS = ['auth', 'reminders', 'notifications', 'prediction', 'voice'];

async function aplicarRolHealth(client, { password, database }) {
  if (!password) throw new Error('HEALTH_DB_PASSWORD no está definida');
  await client.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${ROL}') THEN
        CREATE ROLE ${ROL} LOGIN;
      END IF;
    END $$;`);
  await client.query(
    `ALTER ROLE ${ROL} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD ${client.escapeLiteral(password)}`,
  );
  await client.query(`GRANT CONNECT ON DATABASE ${client.escapeIdentifier(database)} TO ${ROL}`);
  await client.query(`GRANT USAGE ON SCHEMA health TO ${ROL}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA health TO ${ROL}`);
  // Tablas futuras del esquema (por ejemplo, nuevas particiones) también
  await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA health GRANT SELECT, INSERT, UPDATE ON TABLES TO ${ROL}`);
  // Explícito para la defensa: ningún acceso a los esquemas de otros servicios
  for (const esquema of OTROS_ESQUEMAS) {
    await client.query(`REVOKE ALL ON SCHEMA ${esquema} FROM ${ROL}`).catch(() => {});
  }
}

async function main() {
  const url = new URL(process.env.DATABASE_URL);
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await aplicarRolHealth(client, { password: process.env.HEALTH_DB_PASSWORD, database: url.pathname.slice(1) });
    console.log('[migrate] usuario de base "health" listo (solo esquema health)');
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[migrate] error configurando el usuario health:', err.message);
    process.exit(1);
  });
}

module.exports = { aplicarRolHealth };
