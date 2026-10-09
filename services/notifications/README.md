# Servicio notifications (puerto 3003)

Consume eventos del bus, aplica las reglas de escalamiento, envía avisos push y registra cada envío.

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/notifications/device-tokens` | Dispositivos activos del usuario autenticado (nunca devuelve el token) |
| POST | `/notifications/device-tokens` | `{ plataforma: 'android' \| 'ios' \| 'web', push_token }`. Si el token ya existía, se reasigna al usuario actual |
| DELETE | `/notifications/device-tokens/:id` | Desactiva un dispositivo propio |
| GET | `/notifications/users/:userId/log?from&to` | Avisos recibidos por ese usuario (por defecto los últimos 7 días; máximo 31). El gateway controla el acceso |

## Eventos que consume (grupo `notifications`)

| Evento | Condición | Regla global por defecto |
|---|---|---|
| `reminders.toma_omitida` | `toma_omitida` | `notificar_cuidadores`, sin demora, prioridad alta |
| `reminders.cita_proxima` | `cita_proxima` | `notificar_usuario`, sin demora, prioridad normal |
| `health.caida_detectada` | `caida_detectada` | `notificar_cuidadores`, sin demora, prioridad **máxima** |
| `reminders.toma_confirmada` | — | marca la toma como confirmada y cancela escalamientos pendientes |

Por cada envío publica `notifications.enviada`.

## Reglas de escalamiento (`escalation_rules`)
- Vocabulario:
  - `condicion` ∈ `toma_omitida`, `cita_proxima`, `caida_detectada`;
  - `accion` ∈ `notificar_usuario`, `notificar_cuidadores`.
- Las reglas propias de un usuario para una condición **reemplazan** a las globales (`user_id NULL`).
- Cada regla es un nivel de la escalada, en orden de `demora_minutos`; ese número se guarda en `nivel_escalamiento`.
- Las reglas sin demora se ejecutan al recibir el evento. Las que tienen demora se agendan en Redis (sorted set `rv:notifications:escalations`) y un job las revisa cada 30 s.
- Antes de avisar por una toma omitida se verifica que no se haya confirmado mientras tanto, por ejemplo con una confirmación offline tardía.
- Si el mismo evento se reprocesa, no se repite el aviso: se verifica `(reminder_instance_id, destinatario_id, nivel_escalamiento)` en el log.

Ejemplo de escalada propia: primero avisar al adulto y, 30 min después, a los cuidadores si sigue sin confirmar:
```sql
INSERT INTO notifications.escalation_rules (user_id, condicion, demora_minutos, accion) VALUES
  ('<adulto>', 'toma_omitida', 0,  'notificar_usuario'),
  ('<adulto>', 'toma_omitida', 30, 'notificar_cuidadores');
```

## Push
- La interfaz es `send({ tokens, titulo, cuerpo, prioridad }) → { estado_entrega }`.
- En Fase 2 hay un **stub**: no envía nada real y registra `enviado`, o `fallido` si el destinatario no tiene dispositivos. FCM se agrega en Fase 3 con la misma interfaz.
- El contenido de los avisos no se registra en logs.
- Los textos informan hechos y sugieren contactar a la persona; nunca interpretan clínicamente (regla 7.1).

## Variables de entorno
`DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `INTERNAL_TOKEN`, `AUTH_URL`.

## Límites conocidos
- `estado_entrega = 'entregado'` requiere el acuse del proveedor real (Fase 3).
- Una caída reprocesada después de un fallo parcial puede repetir el aviso a algún cuidador, porque no tiene instancia para deduplicar. Para una caída es preferible avisar de más que de menos.
- Si un adulto mayor no tiene cuidadores activos, los avisos para cuidadores no tienen destinatario (queda en el log del servicio).
