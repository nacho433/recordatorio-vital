-- Up Migration

-- Fase 6R.0 (docs/decision-fase6.md): fuente agnóstica en vital_readings.
-- La presión deja de venir de Health Connect: entra por carga manual (y, en el
-- futuro, por un tensiómetro BLE estándar); el pulso viene de la app propia
-- del reloj. Solo se amplía el modelo: no se tocan datos.

-- Vocabulario de la procedencia. 'health_connect_samsung' queda como valor
-- histórico: el código nuevo no lo produce.
ALTER TABLE health.vital_readings DROP CONSTRAINT vital_readings_fuente_check;
ALTER TABLE health.vital_readings ADD CONSTRAINT vital_readings_fuente_check
  CHECK (fuente IN ('carga_manual', 'ble_estandar', 'reloj_wear_os', 'health_connect_samsung'));

-- Clave de idempotencia agnóstica: el UUID que genera el teléfono (o el reloj)
-- al crear la lectura. El índice único (user_id, id_origen, medido_en) se
-- conserva; solo cambia su nombre para no mencionar Health Connect.
ALTER TABLE health.vital_readings RENAME COLUMN hc_record_id TO id_origen;
ALTER INDEX health.idx_vital_hc_record RENAME TO idx_vital_id_origen;

-- Una lectura de solo pulso (el reloj) no trae presión: las columnas de
-- presión admiten NULL, pero ninguna fila queda vacía.
ALTER TABLE health.vital_readings ALTER COLUMN sistolica_enc DROP NOT NULL;
ALTER TABLE health.vital_readings ALTER COLUMN diastolica_enc DROP NOT NULL;
ALTER TABLE health.vital_readings ADD CONSTRAINT vital_readings_contenido_check
  CHECK ((sistolica_enc IS NOT NULL AND diastolica_enc IS NOT NULL) OR frecuencia_cardiaca_enc IS NOT NULL);
