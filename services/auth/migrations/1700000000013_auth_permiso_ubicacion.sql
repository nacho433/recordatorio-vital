-- Up Migration

-- Fase 6U.1 (docs/fase-6u-ubicacion.md): permiso "Puede ver mi ubicación", por
-- acompañante e independiente de nivel_permiso, con la procedencia del último
-- cambio: quién lo activó o desactivó (la persona, o un acompañante con
-- gestion_completa que la asiste) y cuándo. El servidor la toma del JWT.
ALTER TABLE auth.caregiver_relationships
  ADD COLUMN puede_ver_ubicacion BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN consentimiento_por UUID REFERENCES auth.users(id),
  ADD COLUMN consentimiento_en TIMESTAMPTZ;

-- Habilitado implica procedencia completa (nunca un permiso sin quién ni cuándo)
ALTER TABLE auth.caregiver_relationships ADD CONSTRAINT caregiver_relationships_consentimiento_check
  CHECK (NOT puede_ver_ubicacion OR (consentimiento_por IS NOT NULL AND consentimiento_en IS NOT NULL));

-- Down Migration

ALTER TABLE auth.caregiver_relationships DROP CONSTRAINT IF EXISTS caregiver_relationships_consentimiento_check;
ALTER TABLE auth.caregiver_relationships
  DROP COLUMN IF EXISTS consentimiento_en,
  DROP COLUMN IF EXISTS consentimiento_por,
  DROP COLUMN IF EXISTS puede_ver_ubicacion;
