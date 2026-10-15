-- Up Migration

-- Esquema health (regla 7.4): aislado y con los datos clínicos cifrados en la
-- aplicación (AES-256-GCM). Tablas y criterio de cifrado definidos en
-- docs/fase-6-salud.md: se usan esas columnas, sin agregar otras.
-- user_id referencia a auth.users por ID (sin FK entre esquemas, regla 3).

-- Nadie fuera del servicio health accede al esquema (el usuario de base
-- 'health' recibe sus permisos en db/rol-health.js)
REVOKE ALL ON SCHEMA health FROM PUBLIC;

-- Lecturas de presión: serie temporal particionada; valores médicos cifrados
CREATE TABLE IF NOT EXISTS health.vital_readings (
  id             UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL,
  hc_record_id   VARCHAR(128) NOT NULL,
  sistolica_enc            BYTEA NOT NULL,
  diastolica_enc           BYTEA NOT NULL,
  frecuencia_cardiaca_enc  BYTEA,
  fuente         VARCHAR(30) NOT NULL CHECK (fuente IN ('health_connect_samsung')),
  medido_en      TIMESTAMPTZ NOT NULL,
  ingresado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id, medido_en)
) PARTITION BY RANGE (medido_en);
CREATE INDEX IF NOT EXISTS idx_vital_user_time ON health.vital_readings (user_id, medido_en);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vital_hc_record ON health.vital_readings (user_id, hc_record_id, medido_en);
CREATE TABLE IF NOT EXISTS health.vital_readings_2026 PARTITION OF health.vital_readings
  FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
CREATE TABLE IF NOT EXISTS health.vital_readings_2027 PARTITION OF health.vital_readings
  FOR VALUES FROM ('2027-01-01') TO ('2028-01-01');

-- Caídas: solo la ubicación va cifrada
CREATE TABLE IF NOT EXISTS health.fall_events (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL,
  origen         VARCHAR(20) NOT NULL DEFAULT 'boton_ayuda' CHECK (origen IN ('boton_ayuda','automatico')),
  ubicacion_enc  BYTEA,
  estado         VARCHAR(20) NOT NULL DEFAULT 'detectado' CHECK (estado IN ('detectado','notificado','resuelto')),
  detectado_en   TIMESTAMPTZ NOT NULL,
  ingresado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fall_user_time ON health.fall_events (user_id, detectado_en);

-- Alertas de salud: metadatos derivados (en claro); nivel_riesgo es una
-- categoría para priorizar avisos, no un diagnóstico (regla 7.1)
CREATE TABLE IF NOT EXISTS health.health_alerts (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL,
  tipo           VARCHAR(20) NOT NULL CHECK (tipo IN ('tendencia_pa','caida')),
  nivel_riesgo   VARCHAR(10) NOT NULL CHECK (nivel_riesgo IN ('bajo','medio','alto')),
  ventana_inicio TIMESTAMPTZ,
  ventana_fin    TIMESTAMPTZ,
  notificado     BOOLEAN NOT NULL DEFAULT false,
  generado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_health_alerts_user ON health.health_alerts (user_id, generado_en);

-- Down Migration

DROP TABLE IF EXISTS health.health_alerts;
DROP TABLE IF EXISTS health.fall_events;
DROP TABLE IF EXISTS health.vital_readings;
