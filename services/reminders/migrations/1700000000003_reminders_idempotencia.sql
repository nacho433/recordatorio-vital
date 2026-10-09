-- Up Migration

-- Una sola instancia por origen y momento: hace idempotente la generación
-- (INSERT ... ON CONFLICT DO NOTHING). Incluye la columna de partición, como
-- exige PostgreSQL para índices únicos en tablas particionadas.
CREATE UNIQUE INDEX idx_reminder_instances_origen_unico
  ON reminders.reminder_instances (tipo_origen, origen_id, programado_para);

-- Down Migration

DROP INDEX IF EXISTS reminders.idx_reminder_instances_origen_unico;
