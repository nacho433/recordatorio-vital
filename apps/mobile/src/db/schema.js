// Tablas locales del teléfono (SQLite). Modelo definido para la Fase 3: espejo
// del feed y cola de confirmaciones offline, con los mismos nombres y valores
// que reminders.reminder_instances. El backend no se modifica.
//
// Las migraciones se aplican en orden y se lleva la versión en PRAGMA user_version.

export const MIGRACIONES = [
  `
  CREATE TABLE IF NOT EXISTS feed_cache (
    id                  TEXT PRIMARY KEY,
    user_id             TEXT NOT NULL,
    tipo_origen         TEXT NOT NULL,
    origen_id           TEXT NOT NULL,
    titulo              TEXT,
    programado_para     TEXT NOT NULL,
    estado              TEXT NOT NULL DEFAULT 'pendiente',
    canal_confirmacion  TEXT,
    confirmado_en       TEXT,
    sincronizado_en     TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_feed_cache_programado ON feed_cache (programado_para);
  CREATE INDEX IF NOT EXISTS idx_feed_cache_estado ON feed_cache (estado);

  CREATE TABLE IF NOT EXISTS confirmaciones_pendientes (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    instancia_id         TEXT NOT NULL,
    canal                TEXT NOT NULL DEFAULT 'toque',
    confirmado_en        TEXT NOT NULL,
    intentos             INTEGER NOT NULL DEFAULT 0,
    sincronizado         INTEGER NOT NULL DEFAULT 0,
    ultimo_error         TEXT,
    creado_en            TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_conf_pend_sync ON confirmaciones_pendientes (sincronizado);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_conf_pend_instancia ON confirmaciones_pendientes (instancia_id);

  CREATE TABLE IF NOT EXISTS sync_meta (
    clave  TEXT PRIMARY KEY,
    valor  TEXT
  );
  `,
  // v2 (Fase 5): cola offline de métricas de voz (solo metadatos, nunca audio
  // ni texto dicho). Mismo patrón que confirmaciones_pendientes.
  `
  CREATE TABLE IF NOT EXISTS interacciones_voz_pendientes (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    intencion      TEXT NOT NULL,
    exito          INTEGER NOT NULL,
    intentos       INTEGER NOT NULL DEFAULT 1,
    duracion_ms    INTEGER,
    reconocido_en  TEXT NOT NULL,
    sincronizado   INTEGER NOT NULL DEFAULT 0,
    intentos_sync  INTEGER NOT NULL DEFAULT 0,
    ultimo_error   TEXT,
    creado_en      TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_interacciones_voz_sync ON interacciones_voz_pendientes (sincronizado);
  `,
  // v3 (Fase 6.3): cola offline de caídas del botón "Necesito ayuda" (tabla
  // definida por Ignacio en docs/fase-6-salud.md). Prioridad máxima en el sync.
  // La ubicación se guarda en claro en el teléfono y se cifra en el servidor.
  `
  CREATE TABLE IF NOT EXISTS caidas_pendientes (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    detectado_en   TEXT NOT NULL,
    lat            REAL,
    lon            REAL,
    sincronizado   INTEGER NOT NULL DEFAULT 0,
    intentos_sync  INTEGER NOT NULL DEFAULT 0,
    ultimo_error   TEXT,
    creado_en      TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_caidas_pend_sync ON caidas_pendientes (sincronizado);
  `,
];

// Valores de confirmaciones_pendientes.sincronizado
export const SYNC = { PENDIENTE: 0, SUBIDA: 1, RECHAZADA: 2 };

export async function migrar(db) {
  const { user_version: version } = await db.getFirstAsync('PRAGMA user_version');
  for (let i = version; i < MIGRACIONES.length; i++) {
    await db.execAsync(MIGRACIONES[i]);
    await db.execAsync(`PRAGMA user_version = ${i + 1}`);
  }
}
