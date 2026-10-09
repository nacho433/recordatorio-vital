// Pool de conexiones a PostgreSQL (uno por proceso)
const { Pool, types } = require('pg');

// DATE (oid 1082) como texto 'YYYY-MM-DD': evita corrimientos por zona horaria
types.setTypeParser(1082, (v) => v);

let pool;

function getPool() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL no configurado');
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
  }
  return pool;
}

async function closePool() {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}

// Ejecuta fn(client) dentro de una transacción
async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Código de PostgreSQL para violación de restricción UNIQUE
const PG_UNIQUE_VIOLATION = '23505';

module.exports = { getPool, closePool, withTransaction, PG_UNIQUE_VIOLATION };
