// Base local única de la app (expo-sqlite), migrada al abrirse
import * as SQLite from 'expo-sqlite';
import { migrar } from './schema';

let abriendo = null;

export function getDb() {
  if (!abriendo) {
    abriendo = (async () => {
      const db = await SQLite.openDatabaseAsync('recordatorio_vital.db');
      await db.execAsync('PRAGMA journal_mode = WAL');
      // SQLite aplica las FK (estudio_eventos -> estudio_sesiones, Fase 8.2b) solo con esto activo
      await db.execAsync('PRAGMA foreign_keys = ON');
      await migrar(db);
      return db;
    })();
  }
  return abriendo;
}
