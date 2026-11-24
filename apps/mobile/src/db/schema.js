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
  // v4 (Fase 8.2b): instrumentación del piloto, anónima (tablas definidas por
  // Ignacio en docs/fase-8-accesibilidad.md). No forman parte del modelo de
  // datos del sistema: son un instrumento de medición. NO se borran al cerrar
  // sesión; solo después de exportarlas o a mano.
  `
  -- Local SQLite del teléfono (migración v4). Instrumentación del piloto, anónima.

  CREATE TABLE IF NOT EXISTS estudio_sesiones (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo_participante TEXT NOT NULL,          -- código anónimo; nunca nombre ni user_id
    fase               TEXT NOT NULL CHECK (fase IN ('linea_base','sistema')),
    iniciada_en        TEXT NOT NULL,           -- ISO 8601
    cerrada_en         TEXT,                     -- ISO 8601, null mientras está abierta
    exportada_en       TEXT,                     -- ISO 8601, cuándo se exportó (para borrar luego)
    creado_en          TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS estudio_eventos (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    sesion_id           INTEGER NOT NULL REFERENCES estudio_sesiones(id) ON DELETE CASCADE,
    tipo_evento         TEXT NOT NULL CHECK (tipo_evento IN ('tarea','toque_fallido','toque_accidental')),
    tarea               TEXT,                    -- confirmar_toma | cargar_remedio | pedir_ayuda | cancelar_ayuda | responder_voz; null si no es 'tarea'
    inicio              TEXT,                    -- ISO 8601 (para 'tarea', el inicio; para toques, el instante)
    fin                 TEXT,                    -- ISO 8601 (solo 'tarea')
    duracion_ms         INTEGER,                 -- solo 'tarea'
    exito               INTEGER,                 -- 0/1, si la tarea se completó (solo 'tarea')
    nivel_accesibilidad TEXT NOT NULL CHECK (nivel_accesibilidad IN ('estandar','asistido','maximo')),
    creado_en           TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_estudio_eventos_sesion ON estudio_eventos (sesion_id);
  `,
  // v5 (Fase 6R.1b): cola offline de lecturas de presión cargadas a mano (y, en
  // la 6R.2, del pulso del reloj). Tabla definida por Ignacio en
  // docs/decision-fase6.md. Privacidad: la fila se BORRA apenas el servidor
  // confirma; mientras espera la red queda en claro en el almacenamiento
  // privado de la app (Android lo cifra en reposo) y se cifra en el servidor.
  `
  CREATE TABLE IF NOT EXISTS lecturas_pendientes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    id_origen TEXT NOT NULL UNIQUE,       -- UUID generado una sola vez
    fuente TEXT NOT NULL CHECK (fuente IN ('carga_manual','reloj_wear_os')),
    sistolica INTEGER, diastolica INTEGER, frecuencia_cardiaca INTEGER,
    medido_en TEXT NOT NULL,
    sincronizado INTEGER NOT NULL DEFAULT 0,
    intentos_sync INTEGER NOT NULL DEFAULT 0,
    ultimo_error TEXT,
    creado_en TEXT NOT NULL,
    CHECK ((sistolica IS NOT NULL AND diastolica IS NOT NULL) OR frecuencia_cardiaca IS NOT NULL)
  );
  CREATE INDEX IF NOT EXISTS idx_lecturas_pend_sync ON lecturas_pendientes (sincronizado);
  `,
  // v6 (Fase 6R.5b, D6 en docs/decision-fase6.md §13): la presión automática
  // (Galaxy Watch con Samsung Health Monitor) entra por la misma cola. Solo se
  // amplía el vocabulario del CHECK de fuente; las columnas son las de la v5.
  // SQLite no modifica un CHECK: se recrea la tabla y se copian las filas.
  `
  CREATE TABLE lecturas_pendientes_v6 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    id_origen TEXT NOT NULL UNIQUE,
    fuente TEXT NOT NULL CHECK (fuente IN ('carga_manual','reloj_wear_os','samsung_health_monitor')),
    sistolica INTEGER, diastolica INTEGER, frecuencia_cardiaca INTEGER,
    medido_en TEXT NOT NULL,
    sincronizado INTEGER NOT NULL DEFAULT 0,
    intentos_sync INTEGER NOT NULL DEFAULT 0,
    ultimo_error TEXT,
    creado_en TEXT NOT NULL,
    CHECK ((sistolica IS NOT NULL AND diastolica IS NOT NULL) OR frecuencia_cardiaca IS NOT NULL)
  );
  INSERT INTO lecturas_pendientes_v6
    (id, id_origen, fuente, sistolica, diastolica, frecuencia_cardiaca, medido_en, sincronizado, intentos_sync, ultimo_error, creado_en)
    SELECT id, id_origen, fuente, sistolica, diastolica, frecuencia_cardiaca, medido_en, sincronizado, intentos_sync, ultimo_error, creado_en
    FROM lecturas_pendientes;
  DROP TABLE lecturas_pendientes;
  ALTER TABLE lecturas_pendientes_v6 RENAME TO lecturas_pendientes;
  CREATE INDEX IF NOT EXISTS idx_lecturas_pend_sync ON lecturas_pendientes (sincronizado);
  `,
  // v7: texto del aviso de cita, calculado al bajar el feed (notificación local
  // sin red; el servidor ya no le manda el push de la cita a la persona)
  `ALTER TABLE feed_cache ADD COLUMN aviso TEXT;`,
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
