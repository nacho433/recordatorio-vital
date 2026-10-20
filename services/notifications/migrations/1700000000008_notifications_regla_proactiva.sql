-- Up Migration

-- Fase 7.4 (docs/fase-7-ia.md): regla global de la alerta proactiva de
-- prediction. Solo DATOS: escalation_rules no cambia (condicion es VARCHAR y
-- el vocabulario se valida en la aplicación). Avisa solo a la persona, en el
-- momento, para preservar su autonomía; los acompañantes siguen enterándose
-- si la toma se omite (regla toma_omitida).
INSERT INTO notifications.escalation_rules (user_id, condicion, demora_minutos, accion)
SELECT NULL, 'riesgo_adherencia', 0, 'notificar_usuario'
 WHERE NOT EXISTS (
   SELECT 1 FROM notifications.escalation_rules WHERE user_id IS NULL AND condicion = 'riesgo_adherencia'
 );

-- Down Migration

DELETE FROM notifications.escalation_rules WHERE user_id IS NULL AND condicion = 'riesgo_adherencia';
