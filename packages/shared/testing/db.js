// Utilidades de test: base de datos real (PostgreSQL) separada de la de desarrollo.
// Se usa una base real y no un simulador porque el particionado y
// gen_random_uuid() no se reproducen bien en memoria.
// No se exporta desde el índice del paquete: solo la usan los tests.
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'postgres://rv_user:rv_pass@localhost:5432/recordatorio_vital_test';
const INIT_SQL = path.resolve(__dirname, '../../../db/init/01-schemas.sql');

async function ensureDatabase() {
  const url = new URL(TEST_DATABASE_URL);
  const dbName = url.pathname.slice(1);
  url.pathname = '/postgres';
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (!rowCount) await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, '')}"`);
  } finally {
    await admin.end();
  }
  // Mismos esquemas y extensiones que crea el contenedor al inicializarse
  const client = new Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  try {
    await client.query(fs.readFileSync(INIT_SQL, 'utf8'));
  } finally {
    await client.end();
  }
}

// Prepara la base de test y aplica las migraciones de los servicios indicados.
// services: [{ schema: 'auth', dir: '<ruta a migrations>' }, ...]
async function setupTestDb(services) {
  const { runner } = require('node-pg-migrate');
  await ensureDatabase();
  for (const { schema, dir } of services) {
    await runner({
      databaseUrl: TEST_DATABASE_URL,
      dir,
      direction: 'up',
      migrationsTable: 'pgmigrations',
      migrationsSchema: schema,
      count: Infinity,
      log: () => {},
    });
  }
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  return TEST_DATABASE_URL;
}

async function truncate(pool, tables) {
  await pool.query(`TRUNCATE ${tables.join(', ')} CASCADE`);
}

module.exports = { TEST_DATABASE_URL, setupTestDb, truncate };
