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

## Asistente conversacional (Fase 7.6, `src/asistente/`)
`POST /voice/asistente` (solo el adulto mayor). Es un proxy a la API de Claude: **la clave vive solo en este servicio**.

```json
{ "nombre": "Rosa", "tomas_hoy": [{ "titulo": "Enalapril 10 mg", "hora": "20:00", "estado": "pendiente" }],
  "mensajes": [{ "rol": "persona", "texto": "¿Qué tomo hoy?" }] }
```
Respuesta: `{ "respuesta": "…", "origen": "modelo" | "derivacion" | "limite" | "sin_servicio" }`.

- **Defensa en dos capas:**
  1. el **filtro por reglas** (`filtro.js`) responde emergencias ("tocá «Necesito ayuda»") y consultas médicas ("lo tiene que responder tu médico") **sin llamar al modelo**;
  2. el **prompt de sistema** prohíbe diagnosticar, sugerir dosis o decir que hizo acciones, y deriva siempre.
- **Modelo:** `claude-haiku-5-5` con esfuerzo bajo y como máximo 400 tokens. Ante un rechazo o una respuesta cortada, devuelve un mensaje seguro que deriva al acompañante.
- **Privacidad:**
  - **no se guarda el texto** de las conversaciones, ni en la base ni en los logs: solo un contador diario en Redis;
  - a Claude viajan el nombre de pila y las tomas de hoy, nunca el ID ni datos de salud;
  - Anthropic conserva lo que recibe según su política de retención: por eso se envía lo mínimo.
- **Límite:** 50 mensajes por persona por día. Las derivaciones del filtro no cuentan.
- **Sin `ANTHROPIC_API_KEY`**, responde "no disponible" (`sin_servicio`); el filtro sigue funcionando.

### Probar con la clave real
1. Crear la clave en console.anthropic.com (requiere crédito).
2. Ponerla en un archivo `.env` **en la raíz del repo** (está en `.gitignore`): `ANTHROPIC_API_KEY=sk-ant-...`. **Nunca** en `.env.example` ni en un archivo versionado.
3. `docker compose up -d voice`. El log deja de decir "ANTHROPIC_API_KEY no configurada".
4. Desde la app, "Hablar con el asistente", o con `curl` por el gateway con un token de adulto mayor.

## Variables de entorno
`DATABASE_URL`, `JWT_SECRET`, `REDIS_URL` (límite diario del asistente) y `ANTHROPIC_API_KEY` (solo en el entorno, nunca en el repo).
