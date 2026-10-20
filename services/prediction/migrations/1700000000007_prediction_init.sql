-- Up Migration

-- Esquema prediction (Fase 7, IA de adherencia). Tablas y columnas definidas
-- por Ignacio en el modelo de datos de la tesina (docs/fase-7-ia.md): se usan
-- esas columnas, sin agregar otras.
-- user_id referencia a auth.users por ID (sin FK entre esquemas, regla 3).

-- Variables calculadas por ventana: son exactamente las 4 variables del modelo
-- (adherencia_7d, demora_promedio_min, dia_semana, franja_horaria)
CREATE TABLE IF NOT EXISTS prediction.adherence_features (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL,
  ventana_inicio      TIMESTAMPTZ NOT NULL,
  adherencia_7d       NUMERIC,
  demora_promedio_min NUMERIC,
  dia_semana          SMALLINT,
  franja_horaria      VARCHAR(20),
  calculado_en        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_features_user_time ON prediction.adherence_features (user_id, ventana_inicio);

-- Predicciones: serie temporal particionada por la toma evaluada (objetivo_en),
-- mismo patrón que reminders.reminder_instances. version_modelo enlaza con
-- model_registry.version POR VALOR (referencia de texto, sin FK).
CREATE TABLE IF NOT EXISTS prediction.risk_predictions (
  id               UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL,
  objetivo_en      TIMESTAMPTZ NOT NULL,
  score_riesgo     NUMERIC,
  version_modelo   VARCHAR(50),
  alerta_disparada BOOLEAN NOT NULL DEFAULT false,
  generado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id, objetivo_en)
) PARTITION BY RANGE (objetivo_en);
-- Una predicción por persona y toma (la granularidad es persona + franja): el
-- índice único hace la regla cumplible en la base y no agrega columnas
CREATE UNIQUE INDEX IF NOT EXISTS idx_risk_user_time ON prediction.risk_predictions (user_id, objetivo_en);
CREATE TABLE IF NOT EXISTS prediction.risk_predictions_2026 PARTITION OF prediction.risk_predictions
  FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
CREATE TABLE IF NOT EXISTS prediction.risk_predictions_2027 PARTITION OF prediction.risk_predictions
  FOR VALUES FROM ('2027-01-01') TO ('2028-01-01');

-- Registro de modelos entrenados con sus métricas de validación. El archivo del
-- modelo se guarda como modelos/<nombre_modelo>-<version>.joblib (convención
-- documentada en el plan; no hay columna para la ruta).
CREATE TABLE IF NOT EXISTS prediction.model_registry (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre_modelo VARCHAR(100),
  version       VARCHAR(50),
  precision     NUMERIC,
  recall        NUMERIC,
  f1            NUMERIC,
  entrenado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Down Migration

DROP TABLE IF EXISTS prediction.model_registry;
DROP TABLE IF EXISTS prediction.risk_predictions;
DROP TABLE IF EXISTS prediction.adherence_features;
