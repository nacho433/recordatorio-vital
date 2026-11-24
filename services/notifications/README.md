# Servicio notifications (puerto 3003)

Consume eventos del bus, aplica las reglas de escalamiento, envía avisos push y registra cada envío.

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/notifications/device-tokens` | Dispositivos activos del usuario autenticado (nunca devuelve el token) |
| POST | `/notifications/device-tokens` | `{ plataforma: 'android' \| 'ios' \| 'web', push_token }`. Si el token ya existía, se reasigna al usuario actual |
| DELETE | `/notifications/device-tokens/:id` | Desactiva un dispositivo propio |
| GET | `/notifications/users/:userId/log?from&to` | Avisos recibidos por ese usuario (por defecto los últimos 7 días; máximo 31). El gateway controla el acceso |
| GET | `/notifications/users/:userId/escalation-rules` | `{ propias, globales }` de la tabla `escalation_rules` (Fase 2.5). Requiere permiso de lectura |
| POST | `/notifications/users/:userId/escalation-rules` | Crea una regla propia: `{ condicion, demora_minutos, accion }`. El servidor fija `id` y `user_id`. Requiere `gestion_completa` |
| PUT / DELETE | `/notifications/users/:userId/escalation-rules/:id` | Edita o borra una regla **propia**; las globales (`user_id NULL`) nunca se modifican por esta vía |
| POST | `/notifications/log/:id/ack` | Acuse de recibo desde la app del destinatario: `enviado` → `entregado`. Es idempotente; solo puede hacerlo el destinatario |

## Eventos que consume (grupo `notifications`)

| Evento | Condición | Regla global por defecto |
|---|---|---|
| `reminders.toma_omitida` | `toma_omitida` | `notificar_cuidadores`, sin demora, prioridad alta |
| `reminders.cita_proxima` | `cita_proxima` | **A la persona no se le manda push** (2026-11-23): ya recibe el aviso como notificación local en su teléfono, que funciona sin red ("Cardiólogo en 30 minutos (22:08) — lugar"); el push era un aviso doble. Las reglas `notificar_cuidadores` sí se envían. Avisos 24 h, 2 h y 30 min antes |
| `health.caida_detectada` | `caida_detectada` | `notificar_cuidadores`, sin demora, prioridad **máxima** |
| `prediction.riesgo_adherencia` | `riesgo_adherencia` | `notificar_usuario`, sin demora, prioridad normal. Alerta proactiva (Fase 7.4): "En un rato te toca tu …", **solo a la persona**, con nivel 0; no se envía si la toma ya se confirmó. La siembra la migración de datos `1700000000008` |
| `health.tendencia_pa_riesgo` | `tendencia_pa_riesgo` | `notificar_usuario` (nivel 1) **y** `notificar_cuidadores` (nivel 2), sin demora, prioridad alta. Texto neutro: "Notamos un cambio en las mediciones de presión de … Conviene comentarlo con su médico." (desde la 6R.1 ya no menciona el reloj, porque la presión se carga a mano) Sin valores ni dirección. Lo siembra la migración de datos `1700000000009` |
| `reminders.toma_confirmada` | — | marca la toma como confirmada y cancela escalamientos pendientes |
| `health.ubicacion_solicitada` | — (Fase 6U.3) | No usa reglas de escalamiento. Despierta al teléfono de la persona con un **push solo de datos** `{tipo: pedir_ubicacion, pedido_id, motivo}`. En un pedido manual (`motivo: pedido`), primero verifica que el acompañante siga teniendo el permiso de ubicación (si no, no hace nada) y después le avisa a la persona "Juan consultó tu ubicación". En una caída (`motivo: caida`) no avisa ni exige el permiso: es la excepción de emergencia (`docs/fase-6u-ubicacion.md` §4 bis). No se registra en `notification_log`, y el reproceso del mismo pedido no repite nada |

Por cada envío publica `notifications.enviada`.

## Reglas de escalamiento (`escalation_rules`)
- Vocabulario:
  - `condicion` ∈ `toma_omitida`, `cita_proxima`, `caida_detectada`, `riesgo_adherencia` y `tendencia_pa_riesgo` (estas dos solo como reglas globales; no se editan desde el panel);
  - `accion` ∈ `notificar_usuario`, `notificar_cuidadores`.
- Las reglas propias de un usuario para una condición **reemplazan** a las globales (`user_id NULL`).
- Cada regla es un nivel de la escalada, en orden de `demora_minutos`; ese número se guarda en `nivel_escalamiento`. La alerta proactiva empieza en **0** ("aviso previo"), así no se deduplica contra el aviso de toma omitida de la misma toma, que es nivel 1.
- Las reglas sin demora se ejecutan al recibir el evento. Las que tienen demora se agendan en Redis (sorted set `rv:notifications:escalations`) y un job las revisa cada 30 s.
- Antes de avisar por una toma omitida se verifica que no se haya confirmado mientras tanto, por ejemplo con una confirmación offline tardía.
- Si el mismo evento se reprocesa, no se repite el aviso: se verifica `(reminder_instance_id, destinatario_id, nivel_escalamiento)` en el log.

Ejemplo de escalada propia: primero avisar al adulto y, 30 min después, a los cuidadores si sigue sin confirmar:
```sql
INSERT INTO notifications.escalation_rules (user_id, condicion, demora_minutos, accion) VALUES
  ('<adulto>', 'toma_omitida', 0,  'notificar_usuario'),
  ('<adulto>', 'toma_omitida', 30, 'notificar_cuidadores');
```

### Administración desde el panel
- Opera sobre la tabla `escalation_rules` de la Fase 2.5, **sin migración ni columnas nuevas**: `id`, `user_id`, `condicion`, `demora_minutos`, `accion`.
- Solo para adultos mayores.
- `condicion` ∈ `toma_omitida`, `cita_proxima`; `accion` ∈ `notificar_usuario`, `notificar_cuidadores`; `demora_minutos` entre 0 y 1440.
- **Las caídas no se personalizan:** una regla propia reemplazaría a la global y podría demorar o desviar una alerta de emergencia. Siempre se avisa enseguida a quienes acompañan.

## Push
- La interfaz es `send({ tokens, titulo, cuerpo, prioridad, data }) → { estado_entrega, tokensInvalidos }`.
- `sendData({ tokens, data })` (Fase 6U.3): mensaje **solo de datos**, sin bloque visible, que Android entrega a la app. En FCM lleva prioridad alta (para despertar al teléfono en reposo) y vence a los 5 minutos.
- `PUSH_PROVIDER=stub` (por defecto): no envía nada real; registra `enviado`, o `fallido` si no hay dispositivos.
- `PUSH_PROVIDER=fcm`: Firebase Cloud Messaging con `firebase-admin`.
  - Las credenciales de la cuenta de servicio se leen de `GOOGLE_APPLICATION_CREDENTIALS`. En Docker, ese archivo va en `./secrets/firebase-service-account.json` (montado en `/run/secrets`, fuera del repo).
  - Canales de Android: `emergencias` (caídas, prioridad máxima) y `alertas` (el resto).
  - Los tokens que FCM rechaza (app desinstalada, token vencido) se desactivan solos.
  - Si FCM no responde, el evento queda sin ack en el bus y se reintenta.
- El push lleva `data.notification_id` (el id del registro en `notification_log`). La app lo usa para el acuse de recibo y para abrir el detalle.
- El contenido de los avisos no se registra en logs.
- Los textos informan hechos y sugieren contactar a la persona; nunca interpretan clínicamente (regla 7.1).

## Variables de entorno
`DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `INTERNAL_TOKEN`, `AUTH_URL`, `PUSH_PROVIDER`, `GOOGLE_APPLICATION_CREDENTIALS`.

## Límites conocidos
- `entregado` solo se marca cuando la app procesa el push (en primer plano o al tocarlo). Si el sistema la tiene cerrada del todo y el aviso no se toca, queda `enviado`.
- Una caída reprocesada después de un fallo parcial puede repetir el aviso a algún cuidador, porque no tiene instancia para deduplicar. Para una caída es preferible avisar de más que de menos.
- Si un adulto mayor no tiene cuidadores activos, los avisos para cuidadores no tienen destinatario (queda en el log del servicio).
