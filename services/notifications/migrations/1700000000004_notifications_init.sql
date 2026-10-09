-- Up Migration

-- Tokens de dispositivo para push. user_id referencia a auth.users por ID (sin FK entre esquemas).
-- 'ios' se incluye: la restricción de plataforma aplica solo al wearable, no al push.
CREATE TABLE notifications.device_tokens (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL,
  plataforma VARCHAR(20) NOT NULL CHECK (plataforma IN ('android', 'ios', 'web')),
  push_token VARCHAR(512) NOT NULL,
  activo     BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Un token pertenece a un único dispositivo: registrarlo de nuevo lo actualiza
CREATE UNIQUE INDEX idx_device_tokens_push_token ON notifications.device_tokens (push_token);
CREATE INDEX idx_device_tokens_user ON notifications.device_tokens (user_id) WHERE activo;

-- Registro de envíos: serie temporal particionada por fecha (patrón de reminder_instances).
-- reminder_instance_id es NULL cuando el aviso no nace de un recordatorio (p. ej., una caída).
CREATE TABLE notifications.notification_log (
  id                   UUID NOT NULL DEFAULT gen_random_uuid(),
  reminder_instance_id UUID,
  destinatario_id      UUID NOT NULL,
  canal                VARCHAR(20) NOT NULL CHECK (canal IN ('push', 'sms', 'voz')),
  nivel_escalamiento   SMALLINT NOT NULL DEFAULT 1,
  estado_entrega       VARCHAR(20) NOT NULL CHECK (estado_entrega IN ('enviado', 'entregado', 'fallido')),
  enviado_en           TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id, enviado_en)
) PARTITION BY RANGE (enviado_en);

CREATE INDEX idx_notification_log_dest_time ON notifications.notification_log (destinatario_id, enviado_en);
CREATE INDEX idx_notification_log_instance ON notifications.notification_log (reminder_instance_id);

CREATE TABLE notifications.notification_log_2026 PARTITION OF notifications.notification_log
  FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
CREATE TABLE notifications.notification_log_2027 PARTITION OF notifications.notification_log
  FOR VALUES FROM ('2027-01-01') TO ('2028-01-01');

-- Reglas de escalamiento. user_id NULL = regla global; las reglas propias de un
-- usuario para una condición reemplazan a las globales de esa condición.
-- Vocabulario: condicion ∈ {toma_omitida, cita_proxima, caida_detectada};
--              accion    ∈ {notificar_usuario, notificar_cuidadores}.
CREATE TABLE notifications.escalation_rules (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID,
  condicion      VARCHAR(100) NOT NULL,
  demora_minutos INT NOT NULL DEFAULT 0 CHECK (demora_minutos >= 0),
  accion         VARCHAR(100) NOT NULL
);
CREATE INDEX idx_escalation_rules_user_cond ON notifications.escalation_rules (user_id, condicion);

-- Reglas globales por defecto
INSERT INTO notifications.escalation_rules (user_id, condicion, demora_minutos, accion) VALUES
  (NULL, 'toma_omitida',    0, 'notificar_cuidadores'),
  (NULL, 'cita_proxima',    0, 'notificar_usuario'),
  (NULL, 'caida_detectada', 0, 'notificar_cuidadores');

-- Down Migration

DROP TABLE IF EXISTS notifications.escalation_rules;
DROP TABLE IF EXISTS notifications.notification_log;
DROP TABLE IF EXISTS notifications.device_tokens;
