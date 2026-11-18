-- Up Migration

-- Fase 6U.2 (docs/fase-6u-ubicacion.md): ubicación del TELÉFONO de la persona.
-- Nunca viaja por el bus; se guarda cifrada (como fall_events.ubicacion_enc).

-- Última posición conocida: UNA fila por persona (U6), sin historial. Se
-- reemplaza solo por una posición más reciente.
CREATE TABLE IF NOT EXISTS health.ultima_ubicacion (
  user_id        UUID PRIMARY KEY,
  ubicacion_enc  BYTEA NOT NULL,
  obtenida_en    TIMESTAMPTZ NOT NULL,
  origen         VARCHAR(20) NOT NULL CHECK (origen IN ('pedido','caida','sync','boton_ayuda')),
  actualizada_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Pedidos de ubicación: la auditoría que ve la persona ("quién consultó tu
-- ubicación"). Sin coordenadas. Uno manual tiene solicitado_por (un acompañante
-- con el permiso); uno automático, la caída que lo originó (fall_event_id).
CREATE TABLE IF NOT EXISTS health.pedidos_ubicacion (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL,
  solicitado_por UUID,
  fall_event_id  UUID REFERENCES health.fall_events(id),
  estado         VARCHAR(20) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','respondido','sin_respuesta')),
  solicitado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
  respondido_en  TIMESTAMPTZ,
  -- O lo pidió un acompañante, o lo originó una caída: nunca ambos ni ninguno
  CONSTRAINT pedidos_ubicacion_origen_check CHECK ((solicitado_por IS NULL) <> (fall_event_id IS NULL)),
  CONSTRAINT pedidos_ubicacion_respuesta_check CHECK ((estado = 'respondido') = (respondido_en IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_pedidos_ubicacion_user ON health.pedidos_ubicacion (user_id, solicitado_en DESC);
-- Una caída genera a lo sumo un pedido automático (reintentos idempotentes)
CREATE UNIQUE INDEX IF NOT EXISTS idx_pedidos_ubicacion_caida ON health.pedidos_ubicacion (fall_event_id)
  WHERE fall_event_id IS NOT NULL;

-- Down Migration

DROP TABLE IF EXISTS health.pedidos_ubicacion;
DROP TABLE IF EXISTS health.ultima_ubicacion;
