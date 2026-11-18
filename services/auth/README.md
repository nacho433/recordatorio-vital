# Servicio auth (puerto 3001)

Usuarios, sesiones, vínculos cuidador–adulto mayor y perfil de accesibilidad.
Errores con formato `{ error: { code, message } }`.

## Endpoints

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | `/auth/register` | — | Alta (`adulto_mayor` o `cuidador`). Devuelve `{ user, accessToken, refreshToken }` |
| POST | `/auth/login` | — | `{ email, password }` → tokens |
| POST | `/auth/refresh` | — | `{ refreshToken }` → tokens nuevos; el anterior queda invalidado (rotación) |
| POST | `/auth/logout` | — | `{ refreshToken }` → 204 |
| GET/PATCH | `/users/me` | JWT | Datos propios (`nombre_completo`, `fecha_nacimiento`, `telefono`, `zona_horaria`) |
| GET/PUT | `/accessibility-profile` | JWT | Perfil de accesibilidad propio. Desde la Fase 8, con vocabulario cerrado (validación, sin migración): `nivel_soporte` ∈ `estandar`, `asistido`, `maximo`; `nivel_contraste` ∈ `normal`, `alto`; `densidad` ∈ `normal`, `amplia`; `escala_fuente` de 0,8 a 3. Los valores de cada nivel están en `@rv/client` (`accesibilidad/niveles.js`) |
| GET/PUT | `/accessibility-profile/users/:userId` | JWT + vínculo | Perfil de otra persona (Fase 8.3, panel). GET exige `lectura` y PUT `gestion_completa` (se reverifica acá además del gateway). Un PUT de otra persona **siempre guarda `ajuste_manual = true`**, así el motor del teléfono no lo pisa. La persona siempre puede volver a cambiarlo desde su teléfono con `PUT /accessibility-profile` |
| POST | `/auth/token-caidas` | JWT (solo adulto mayor, token normal) | **Token de caídas** (Fase 6R.4a): JWT de **alcance limitado** (`alcance: "caidas"`), que vence a los **7 días**, para que el teléfono avise una caída del reloj con la app cerrada. Responde `{ token, vence_en }`. Solo sirve en `POST /salud/caidas`: el gateway y **todos** los servicios lo rechazan (403) en cualquier otra ruta, incluidas las lecturas y este mismo endpoint, así no se renueva solo. Límite: la verificación es sin estado, así que no se revoca antes de vencer; al cerrar sesión, el teléfono lo borra |
| GET | `/relationships` | JWT | Vínculos donde participa el usuario. Incluye `cuidador_telefono` / `adulto_mayor_telefono` del **otro** participante solo si el vínculo está activo (para llamarlo sin datos desde el botón de ayuda) |
| POST | `/relationships` | cuidador | Invita: `{ adulto_mayor_email, nivel_permiso? }` |
| POST | `/relationships/:id/accept` | adulto_mayor | Acepta y puede fijar `nivel_permiso` |
| PATCH | `/relationships/:id` | adulto_mayor | Cambia `nivel_permiso` |
| PUT | `/relationships/:id/ubicacion` | la persona, o un acompañante suyo con `gestion_completa` | Fase 6U.1: `{ puede_ver_ubicacion }`. El permiso "Puede ver mi ubicación" es por acompañante e independiente de `nivel_permiso`. Registra la procedencia (`consentimiento_por`, tomado del JWT, y `consentimiento_en`). La persona **siempre** puede revocarlo (política de autonomía primero, `docs/fase-6u-ubicacion.md` §4). Un acompañante con solo lectura recibe 403; uno ajeno, 404. El vínculo tiene que estar activo (409 si no) |
| POST | `/relationships/:id/revoke` | JWT (parte) | Revoca. Si tenía el permiso de ubicación, lo apaga con la procedencia de quien revocó; un vínculo reabierto nunca lo hereda |
| GET | `/internal/access?actor&target&need` | interno | `{ allowed, motivo }`. Lo usa el gateway. `need` puede ser `lectura`, `gestion_completa` o `ubicacion` |
| GET | `/internal/users/:id` | interno | `{ id, nombre_completo, rol, zona_horaria, cuidadores[] }`. Lo usan reminders y notifications |

Los endpoints `/internal/*` requieren el header `X-Internal-Token` y el gateway los bloquea.

## Reglas de acceso
- Cada usuario accede a sus propios datos.
- Un cuidador accede a los de un adulto mayor solo con vínculo `activo`; para escribir necesita `gestion_completa`.
- El adulto mayor decide el nivel de permiso (autonomía).

## Tokens
- Access: JWT HS256, 15 min, claims `sub` y `rol`, emisor `rv-auth`.
- Refresh: aleatorio de 256 bits, 30 días; en la base solo se guarda su SHA-256.

## Variables de entorno
`DATABASE_URL`, `JWT_SECRET`, `INTERNAL_TOKEN`; opcionales `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL_DAYS`, `BCRYPT_ROUNDS`.

## Tests
`npm test -w @rv/auth`. Necesitan el Postgres del compose (`localhost:5432`); usan la base `recordatorio_vital_test`, que se crea sola.
