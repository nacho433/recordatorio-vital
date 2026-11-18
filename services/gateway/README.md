# API Gateway (puerto 3000)

Entrada única de la app y del panel. No tiene lógica de negocio: autentica, autoriza y reenvía.

## Pipeline por request
1. **Bloqueo interno.** Descarta el header `X-Internal-Token` del cliente y responde 404 a cualquier ruta con un segmento `internal` o `..`.
2. **Rate limit.** `POST /auth/login` admite 10 intentos por IP por minuto (contados en Redis). Al superarlo responde 429.
3. **JWT.** Se exige en todo salvo `POST /auth/register|login|refresh|logout`. Los servicios lo vuelven a verificar.
   - **Tokens de alcance limitado** (Fase 6R.4a): un JWT con el claim `alcance` se **rechaza por defecto** (403). La única excepción es la lista blanca `RUTAS_TOKEN_CAIDAS`, que contiene solo `POST /salud/caidas` y acepta el token de caídas. Las variantes de esa ruta (otras mayúsculas, una barra final) no entran. Tampoco sirve para el tiempo real (Socket.IO).
4. **Control de acceso.** En `/(reminders|notifications|reports|voice|salud|accessibility-profile)/users/:userId/...`:
   - el propio usuario siempre pasa;
   - cualquier otro se consulta a `auth /internal/access` y se cachea 30 s en Redis;
   - GET necesita `lectura` y el resto `gestion_completa`;
   - **ubicación** (Fase 6U.1): `/salud/users/:id/ubicacion...` exige el permiso propio `ubicacion` ("Puede ver mi ubicación"), sea cual sea el método. No alcanza con `lectura` ni con `gestion_completa`. Esta respuesta **no se cachea**, para que una revocación valga al instante;
   - si auth no responde, se deniega con 503 (falla cerrado).
5. **Proxy** por prefijo:

| Prefijo | Servicio |
|---|---|
| `/auth`, `/users`, `/relationships`, `/accessibility-profile` | auth (`/accessibility-profile/users/:id` con control por vínculo) |
| `/reminders` | reminders |
| `/notifications` | notifications |
| `/reports` | reports |
| `/voice` | voice |
| `/salud` | health (`/salud` y no `/health`, que es el chequeo de vida) |

Si el servicio destino está caído, responde 502 `BAD_GATEWAY`.

## Tiempo real (Socket.IO)
Mismo puerto que la API. Lo usa el panel del cuidador.
- **Conexión:** con el JWT en `auth.token`; sin token válido se rechaza (`UNAUTHORIZED`).
- **Salas:** cada socket entra a `usuario:<id>`. Con `suscribir { adultoId }` entra a `adulto:<id>`, solo si tiene permiso de **lectura** (mismo `accessService` y cache que la API).
- **Revocación:** cada 60 s se revalidan las suscripciones. Si el vínculo se revocó, el socket deja la sala y recibe `acceso_revocado`.
- **Eventos:** el gateway escucha el bus (grupo `gateway-realtime`) y emite `evento` con datos mínimos:
  - a la sala de la persona: `toma_confirmada`, `toma_omitida`, `cita_proxima` y `caida_detectada`;
  - `ubicacion_lista` (Fase 6U.3, solo `pedido_id`): **solo a los sockets de la sala cuyo usuario tiene hoy el permiso de ubicación** (incluye a quien pidió, si lo conserva), consultado a auth sin caché. Un acompañante de solo lectura no recibe ni el metadato. La ubicación se pide por GET, donde también se exige el permiso;
  - solo al destinatario: `notifications.enviada`.
- **Prueba e2e:** `node scripts/e2e-tiempo-real.mjs` (con el compose levantado).
- **Límite:** con más de una instancia del gateway hace falta el adaptador de Redis de Socket.IO (Fase 9).

## Variables de entorno
`REDIS_URL`, `JWT_SECRET`, `INTERNAL_TOKEN`, `AUTH_URL`, `REMINDERS_URL`, `NOTIFICATIONS_URL`; opcionales `ACCESS_CACHE_TTL_S`, `LOGIN_RATE_LIMIT_MAX`, `LOGIN_RATE_LIMIT_WINDOW_S`.

## Límite conocido
Una revocación de vínculo puede tardar hasta 30 s en aplicarse, por el cache.
