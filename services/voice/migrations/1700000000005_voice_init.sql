-- Up Migration

-- Interacciones de confirmación por voz: SOLO metadatos para evaluar el uso de
-- la voz (nunca audio ni texto dicho). user_id referencia a auth.users por ID
-- (sin FK entre esquemas). Columnas definidas en el plan de la Fase 5.
CREATE TABLE IF NOT EXISTS voice.voice_interactions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL,
  intencion      VARCHAR(20) NOT NULL CHECK (intencion IN ('confirmar','negar','no_entendido')),
  exito          BOOLEAN NOT NULL,              -- si la interacción terminó confirmando la toma
  intentos       SMALLINT NOT NULL DEFAULT 1,   -- cuántas veces hubo que preguntar (1 o 2)
  duracion_ms    INTEGER,                       -- duración de la interacción
  reconocido_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_voice_interactions_user ON voice.voice_interactions (user_id);

-- Down Migration

DROP TABLE IF EXISTS voice.voice_interactions;
