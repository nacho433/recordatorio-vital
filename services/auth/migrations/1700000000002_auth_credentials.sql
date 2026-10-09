-- Up Migration

-- Credencial de acceso (hash bcrypt; nunca se guarda la contraseña en claro)
ALTER TABLE auth.users ADD COLUMN password_hash VARCHAR(255) NOT NULL;

-- Zona horaria IANA del usuario: reminders la usa para convertir los horarios
-- locales de medicación (TIME) a instantes concretos (TIMESTAMPTZ)
ALTER TABLE auth.users ADD COLUMN zona_horaria VARCHAR(64) NOT NULL DEFAULT 'America/Argentina/Buenos_Aires';

-- Búsqueda del refresh token por su hash
CREATE UNIQUE INDEX idx_auth_sessions_token_hash ON auth.auth_sessions (token_hash);

-- Down Migration

DROP INDEX IF EXISTS auth.idx_auth_sessions_token_hash;
ALTER TABLE auth.users DROP COLUMN IF EXISTS zona_horaria;
ALTER TABLE auth.users DROP COLUMN IF EXISTS password_hash;
