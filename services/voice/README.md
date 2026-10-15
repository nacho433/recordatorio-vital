# Servicio voice (puerto 3004)

Registra métricas de las **confirmaciones por voz** para evaluar el uso de la voz en la tesina.

El reconocimiento ocurre **en el teléfono** (Android, en el dispositivo): a este servicio **nunca llega audio ni texto dicho**, solo metadatos.

## Tabla `voice.voice_interactions` (Fase 5)

| Columna | Tipo | Nota |
|---|---|---|
| `id` | UUID PK | `gen_random_uuid()` |
| `user_id` | UUID | referencia a `auth.users` por ID (sin FK entre esquemas) |
| `intencion` | VARCHAR(20) | `confirmar` \| `negar` \| `no_entendido` (los del intérprete de `@rv/client`) |
| `exito` | BOOLEAN | si la interacción terminó confirmando la toma |
| `intentos` | SMALLINT | cuántas veces hubo que preguntar |
| `duracion_ms` | INTEGER | duración de la interacción |
| `reconocido_en` | TIMESTAMPTZ | instante del teléfono |

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/voice/interactions` | Solo un adulto mayor. `user_id` sale del JWT. Body `{ intencion, exito, intentos, duracion_ms?, reconocido_en }`; rechaza cualquier campo extra (por ejemplo, texto) |
| GET | `/voice/users/:userId/resumen?dias=30` | Métricas propias de voice. El gateway exige permiso de lectura sobre esa persona |

Respuesta del resumen:
```json
{ "dias": 30, "interacciones": 4, "reconocidas": 3, "tasa_reconocimiento": 75,
  "exitosas": 2, "tasa_exito": 50, "negadas": 1, "intentos_promedio": 1.5, "duracion_promedio_ms": 8000 }
```
- **Tasa de reconocimiento:** proporción de interacciones que no quedaron como `no_entendido`.
- **Tasa de éxito:** proporción que terminó confirmando la toma.
- Sin interacciones, los porcentajes son `null`.
- La **comparación voz frente a toque** no se calcula acá: esos datos son de reminders (regla 3) y los integra reports.

## En el teléfono
- Cada conversación encola su métrica en la tabla local `interacciones_voz_pendientes`.
- El motor de sync la sube **después** de las confirmaciones, con el mismo manejo de errores: red o 5xx se reintenta; 4xx permanente queda rechazada.
- Si el servicio voice falla, no bloquea el resto de la sincronización.

## Variables de entorno
`DATABASE_URL`, `JWT_SECRET`.
