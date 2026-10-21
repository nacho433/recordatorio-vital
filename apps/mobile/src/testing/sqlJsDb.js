// Base SQLite en memoria para tests (sql.js, SQLite compilado a WebAssembly).
// Imita el subconjunto de la API de expo-sqlite que usa la app, así los
// repositorios corren las mismas consultas que en el teléfono.
import initSqlJs from 'sql.js';
import { migrar } from '../db/schema';

const params = (p) => (p.length === 1 && Array.isArray(p[0]) ? p[0] : p).map((v) => (v === undefined ? null : v));

// sinMigrar: devuelve la base vacía (para probar migraciones de versión)
export async function crearDbDePrueba({ sinMigrar = false } = {}) {
  const SQL = await initSqlJs();
  const raw = new SQL.Database();
  raw.exec('PRAGMA foreign_keys = ON'); // igual que database.js
  const db = {
    raw,
    async execAsync(sql) { raw.exec(sql); },
    async runAsync(sql, ...p) {
      raw.run(sql, params(p));
      const changes = raw.getRowsModified();
      const lastInsertRowId = raw.exec('SELECT last_insert_rowid()')[0].values[0][0];
      return { changes, lastInsertRowId };
    },
    async getAllAsync(sql, ...p) {
      const st = raw.prepare(sql);
      st.bind(params(p));
      const rows = [];
      while (st.step()) rows.push(st.getAsObject());
      st.free();
      return rows;
    },
    async getFirstAsync(sql, ...p) {
      return (await db.getAllAsync(sql, ...p))[0] ?? null;
    },
    async withTransactionAsync(fn) {
      raw.exec('BEGIN');
      try {
        await fn();
        raw.exec('COMMIT');
      } catch (err) {
        raw.exec('ROLLBACK');
        throw err;
      }
    },
  };
  if (!sinMigrar) await migrar(db);
  return db;
}
