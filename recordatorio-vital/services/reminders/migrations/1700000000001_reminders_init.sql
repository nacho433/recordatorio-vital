-- Up Migration

-- Medicamentos del adulto mayor. user_id referencia a auth.users por ID (sin FK entre esquemas).
CREATE TABLE reminders.medications (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL,
  nombre        VARCHAR(200) NOT NULL,
  dosis         VARCHAR(100),
  instrucciones TEXT,
  activo        BOOLEAN NOT NULL DEFAULT true,
  fecha_inicio  DATE,
  fecha_fin     DATE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_medications_user ON reminders.medications (user_id);

-- Horarios de toma de cada medicamento (FK real dentro del mismo esquema)
CREATE TABLE reminders.medication_schedules (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  medication_id UUID NOT NULL REFERENCES reminders.medications(id) ON DELETE CASCADE,
  hora          TIME NOT NULL,
  dias_semana   SMALLINT[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_med_schedules_med ON reminders.medication_schedules (medication_id);

-- Eventos de salud agendados: consultas, estudios y análisis
CREATE TABLE reminders.appointments (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  UUID NOT NULL,
  categoria                VARCHAR(20) NOT NULL CHECK (categoria IN ('consulta', 'estudio', 'analisis')),
  titulo                   VARCHAR(200) NOT NULL,
  profesional_especialidad VARCHAR(200),
  lugar                    VARCHAR(255),
  fecha_hora               TIMESTAMPTZ NOT NULL,
  notas                    TEXT,
  estado                   VARCHAR(20) NOT NULL DEFAULT 'agendada' CHECK (estado IN ('agendada', 'confirmada', 'realizada', 'cancelada')),
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_appointments_user ON reminders.appointments (user_id);
CREATE INDEX idx_appointments_fecha ON reminders.appointments (fecha_hora);

-- Instancias de recordatorio: feed unificado (medicación y citas) y base del registro de adherencia.
-- Serie temporal particionada por rango de fecha. La clave primaria incluye la columna de partición.
CREATE TABLE reminders.reminder_instances (
  id                 UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL,
  tipo_origen        VARCHAR(20) NOT NULL CHECK (tipo_origen IN ('medicacion', 'cita')),
  origen_id          UUID NOT NULL,
  programado_para    TIMESTAMPTZ NOT NULL,
  estado             VARCHAR(20) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'notificado', 'confirmado', 'omitido')),
  confirmado_en      TIMESTAMPTZ,
  canal_confirmacion VARCHAR(20) CHECK (canal_confirmacion IN ('toque', 'voz')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id, programado_para)
) PARTITION BY RANGE (programado_para);

CREATE INDEX idx_reminder_instances_user_time ON reminders.reminder_instances (user_id, programado_para);

-- Particiones anuales (en producción pueden crearse por mes de forma automatizada)
CREATE TABLE reminders.reminder_instances_2026 PARTITION OF reminders.reminder_instances
  FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
CREATE TABLE reminders.reminder_instances_2027 PARTITION OF reminders.reminder_instances
  FOR VALUES FROM ('2027-01-01') TO ('2028-01-01');

-- Down Migration

DROP TABLE IF EXISTS reminders.reminder_instances;
DROP TABLE IF EXISTS reminders.appointments;
DROP TABLE IF EXISTS reminders.medication_schedules;
DROP TABLE IF EXISTS reminders.medications;
