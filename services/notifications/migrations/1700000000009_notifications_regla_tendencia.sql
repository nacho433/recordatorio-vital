-- Up Migration

-- Fase 7.5 (docs/fase-7-ia.md): reglas globales de la tendencia de presión de
-- health. Solo DATOS: escalation_rules no cambia. Avisa a la persona Y a sus
-- acompañantes en el momento: una tendencia sostenida es una señal de salud
-- que amerita que la red de cuidado se entere (a diferencia de la alerta
-- proactiva de adherencia, que va solo a la persona).
INSERT INTO notifications.escalation_rules (user_id, condicion, demora_minutos, accion)
SELECT NULL, 'tendencia_pa_riesgo', 0, a.accion
  FROM (VALUES ('notificar_usuario'), ('notificar_cuidadores')) AS a(accion)
 WHERE NOT EXISTS (
   SELECT 1 FROM notifications.escalation_rules r
    WHERE r.user_id IS NULL AND r.condicion = 'tendencia_pa_riesgo' AND r.accion = a.accion
 );

-- Down Migration

DELETE FROM notifications.escalation_rules WHERE user_id IS NULL AND condicion = 'tendencia_pa_riesgo';
