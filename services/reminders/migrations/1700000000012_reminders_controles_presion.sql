-- Up Migration

-- Fase 6R.6a (docs/fase-6r5-presion-reloj.md, decisiones A1 a A4): recordatorio
-- de medición de presión. Tabla definida por Ignacio, sin cambios. La
-- frecuencia la indica el médico; el sistema nunca la sugiere (regla 7.1).
-- dias_semana sigue la convención de medication_schedules (0 = domingo … 6 = sábado).
CREATE TABLE reminders.controles_presion (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL,                       -- referencia por ID, sin FK cruzada (regla 3)
  hora             TIME NOT NULL,                        -- hora local del control
  frecuencia_tipo  TEXT NOT NULL CHECK (frecuencia_tipo IN ('cada_n_dias','dias_semana')),
  cada_n_dias      SMALLINT,                             -- si frecuencia_tipo='cada_n_dias' (1 = todos los días)
  dias_semana      SMALLINT[],                           -- si frecuencia_tipo='dias_semana' (0=domingo … 6=sábado)
  fecha_inicio     DATE NOT NULL,
  activo           BOOLEAN NOT NULL DEFAULT TRUE,
  creado_por       UUID NOT NULL,                        -- la persona o un cuidador con gestión
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (frecuencia_tipo = 'cada_n_dias'  AND cada_n_dias IS NOT NULL AND cada_n_dias >= 1 AND dias_semana IS NULL) OR
    (frecuencia_tipo = 'dias_semana'  AND dias_semana IS NOT NULL AND cardinality(dias_semana) >= 1 AND cada_n_dias IS NULL)
  )
);
-- cardinality y no array_length: array_length('{}', 1) es NULL, y un CHECK en
-- NULL deja pasar; cardinality('{}') es 0, así la base rechaza el arreglo vacío
-- sin depender solo de la API (corrección de Ignacio, 2026-11-14).
CREATE INDEX idx_controles_presion_user ON reminders.controles_presion (user_id);

-- Las instancias suman el tipo medicion_presion. El canal automatico marca un
-- control cumplido por una lectura de presión registrada (carga manual o reloj);
-- toque y voz quedan como autorreporte sin registro (A3). Solo se amplían los
-- vocabularios: no se tocan datos. Rige en las particiones 2026 y 2027.
ALTER TABLE reminders.reminder_instances DROP CONSTRAINT reminder_instances_tipo_origen_check;
ALTER TABLE reminders.reminder_instances ADD CONSTRAINT reminder_instances_tipo_origen_check
  CHECK (tipo_origen IN ('medicacion', 'cita', 'medicion_presion'));
ALTER TABLE reminders.reminder_instances DROP CONSTRAINT reminder_instances_canal_confirmacion_check;
ALTER TABLE reminders.reminder_instances ADD CONSTRAINT reminder_instances_canal_confirmacion_check
  CHECK (canal_confirmacion IN ('toque', 'voz', 'automatico'));

-- Down Migration

ALTER TABLE reminders.reminder_instances DROP CONSTRAINT reminder_instances_canal_confirmacion_check;
ALTER TABLE reminders.reminder_instances ADD CONSTRAINT reminder_instances_canal_confirmacion_check
  CHECK (canal_confirmacion IN ('toque', 'voz'));
ALTER TABLE reminders.reminder_instances DROP CONSTRAINT reminder_instances_tipo_origen_check;
ALTER TABLE reminders.reminder_instances ADD CONSTRAINT reminder_instances_tipo_origen_check
  CHECK (tipo_origen IN ('medicacion', 'cita'));
DROP TABLE IF EXISTS reminders.controles_presion;
