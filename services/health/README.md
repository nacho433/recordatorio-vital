# Servicio health (puerto 8002, Python/FastAPI)

Presión arterial (vía Health Connect, solo Android) y caídas. Esquema `health` **aislado y cifrado** (regla 7.4). **No diagnostica** (regla 7.1).

El plan completo, con las tablas y el criterio de cifrado, está en [`docs/fase-6-salud.md`](../../docs/fase-6-salud.md).

## Seguridad
- **JWT:** reverifica el token emitido por auth (HS256, emisor `rv-auth`, mismo `JWT_SECRET`).
- **Cifrado AES-256-GCM en la aplicación** (`app/seguridad/cifrado.py`): la clave nunca viaja a la base. Cada valor se guarda en `BYTEA` como:
  ```
  nonce (12 bytes) || version_clave (1 byte) || texto_cifrado + tag (16 bytes)
  ```
  - nonce aleatorio: el mismo valor cifra distinto cada vez;
  - versión de clave: permite rotar (`HEALTH_ENCRYPTION_KEYS="1:<b64>,2:<b64>"`);
  - contexto autenticado (columna + usuario): un valor cifrado no se puede mover a otra columna ni a otra persona sin que falle el descifrado;
  - cualquier alteración se detecta.
- **Superficie mínima:** sin `/docs` ni esquema OpenAPI públicos; los errores nunca devuelven valores recibidos ni detalles internos.

## Esquema y aislamiento
- **Migración:** `migrations/1700000000006_health_init.sql`, con las tablas `vital_readings` (particionada por `medido_en`), `fall_events` y `health_alerts`, exactamente como en el plan. La aplica el job `migrate`.
- **Usuario de base propio `health`** (`db/rol-health.js`, en el mismo job), con la contraseña de `HEALTH_DB_PASSWORD`.
  - Puede leer, insertar y actualizar **solo** en el esquema `health`.
  - No puede borrar ni crear objetos, y recibe *permission denied* en `auth`, `reminders`, `notifications` y `voice`.
  - El servicio se conecta con este usuario.
- **Límite:** los demás servicios todavía comparten un usuario amplio. Por eso el cifrado protege los datos aunque alguien acceda a la base. Separar un rol por servicio en todos queda para la Fase 9.

## Bus
`app/bus.py` publica en Redis Streams con el mismo stream, campo y sobre que el bus Node, así notifications consume `health.caida_detectada` igual que cualquier evento.

## Tests
No hace falta Python instalado: corren dentro de la imagen del servicio.
```bash
npm run test:health     # docker compose run --rm --build health-test
```

## Variables de entorno
`DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `HEALTH_ENCRYPTION_KEY` (32 bytes en base64) o `HEALTH_ENCRYPTION_KEYS` + `HEALTH_ENCRYPTION_KEY_VERSION`.

La clave de `.env.example` es **solo para desarrollo**.
