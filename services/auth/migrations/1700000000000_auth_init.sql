-- Up Migration

-- Tabla de usuarios (adultos mayores, cuidadores, administradores)
CREATE TABLE auth.users (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre_completo  VARCHAR(200) NOT NULL,
  fecha_nacimiento DATE,
  rol              VARCHAR(20) NOT NULL CHECK (rol IN ('adulto_mayor', 'cuidador', 'admin')),
  telefono         VARCHAR(30),
  email            VARCHAR(255) UNIQUE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Vínculo bidireccional entre un adulto mayor y su cuidador, con permisos por rol
CREATE TABLE auth.caregiver_relationships (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  adulto_mayor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  cuidador_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  nivel_permiso   VARCHAR(20) NOT NULL DEFAULT 'lectura' CHECK (nivel_permiso IN ('lectura', 'gestion_completa')),
  estado          VARCHAR(20) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('activo', 'pendiente', 'revocado')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (adulto_mayor_id, cuidador_id)
);
CREATE INDEX idx_caregiver_rel_adulto ON auth.caregiver_relationships (adulto_mayor_id);
CREATE INDEX idx_caregiver_rel_cuidador ON auth.caregiver_relationships (cuidador_id);

-- Perfil de accesibilidad: sustenta el motor de accesibilidad adaptativo (1 por usuario)
CREATE TABLE auth.accessibility_profiles (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  nivel_soporte   VARCHAR(20) NOT NULL DEFAULT 'estandar' CHECK (nivel_soporte IN ('estandar', 'asistido', 'maximo')),
  escala_fuente   NUMERIC(3,2) NOT NULL DEFAULT 1.00,
  nivel_contraste VARCHAR(20) NOT NULL DEFAULT 'normal',
  densidad        VARCHAR(20) NOT NULL DEFAULT 'normal',
  ajuste_manual   BOOLEAN NOT NULL DEFAULT false,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sesiones de autenticación
CREATE TABLE auth.auth_sessions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash VARCHAR(255) NOT NULL,
  expira_en  TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_auth_sessions_user ON auth.auth_sessions (user_id);

-- Down Migration

DROP TABLE IF EXISTS auth.auth_sessions;
DROP TABLE IF EXISTS auth.accessibility_profiles;
DROP TABLE IF EXISTS auth.caregiver_relationships;
DROP TABLE IF EXISTS auth.users;
