-- Up Migration

-- Fase 6R.5a (docs/decision-fase6.md §13): presión automática. La medición del
-- Galaxy Watch con Samsung Health Monitor se lee desde Samsung Health con el
-- Samsung Health Data SDK y se guarda con su procedencia. Solo se amplía el
-- vocabulario de fuente: no se tocan datos ni columnas.
ALTER TABLE health.vital_readings DROP CONSTRAINT vital_readings_fuente_check;
ALTER TABLE health.vital_readings ADD CONSTRAINT vital_readings_fuente_check
  CHECK (fuente IN ('carga_manual', 'ble_estandar', 'reloj_wear_os', 'samsung_health_monitor', 'health_connect_samsung'));
