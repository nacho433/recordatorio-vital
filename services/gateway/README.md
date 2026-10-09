# API Gateway (puerto 3000)

Entrada única de la app y del panel. No tiene lógica de negocio: autentica, autoriza y reenvía.

## Pipeline por request
1. **Bloqueo interno.** Descarta el header `X-Internal-Token` del cliente y responde 404 a cualquier ruta con un segmento `internal` o `..`.
2. **Rate limit.** `POST /auth/login` admite 10 intentos por IP por minuto (contados en Redis). Al superarlo responde 429.
3. **JWT.** Se exige en todo salvo `POST /auth/register|login|refresh|logout`. Los servicios lo vuelven a verificar.
4. **Control de acceso.** En `/(reminders|notifications)/users/:userId/...`:
   - el propio usuario siempre pasa;
   - cualquier otro se consulta a `auth /internal/access` y se cachea 30 s en Redis;
   - GET necesita `lectura` y el resto `gestion_completa`;
   - si auth no responde, se deniega con 503 (falla cerrado).
5. **Proxy** por prefijo:

| Prefijo | Servicio |
|---|---|
| `/auth`, `/users`, `/relationships`, `/accessibility-profile` | auth |
| `/reminders` | reminders |
| `/notifications` | notifications |

Si el servicio destino está caído, responde 502 `BAD_GATEWAY`.

## Variables de entorno
`REDIS_URL`, `JWT_SECRET`, `INTERNAL_TOKEN`, `AUTH_URL`, `REMINDERS_URL`, `NOTIFICATIONS_URL`; opcionales `ACCESS_CACHE_TTL_S`, `LOGIN_RATE_LIMIT_MAX`, `LOGIN_RATE_LIMIT_WINDOW_S`.

## Límite conocido
Una revocación de vínculo puede tardar hasta 30 s en aplicarse, por el cache.
