# @rv/client

Lógica de cliente compartida por la **app móvil** (`apps/mobile`) y el **panel web** (`apps/web`). Existe una sola implementación del acceso al backend; no hay dos copias que mantener en paralelo.

JavaScript puro (ESM), sin dependencias de plataforma. Lo que cambia entre teléfono y navegador se inyecta:

| Qué | Teléfono | Navegador |
|---|---|---|
| Almacenamiento de la sesión (`createSession(store)`) | `expo-secure-store` | `sessionStorage` (adaptador async) |
| `fetch` (`createApiClient({ fetchImpl })`) | global | global |

## Contenido
- `createApiClient`: JWT en cada pedido y refresh automático ante 401, con un solo refresh concurrente. La sesión vence solo si el servidor rechaza el refresh, nunca por falta de red.
- `createEndpoints`: rutas del gateway.
- `createSession` y `createAuthController`: estado de la sesión independiente de React.
- `mensajeDeError`: errores en lenguaje simple.
- Validaciones de formularios: registro, medicamento, cita.
- Mapeo del feed a filas (`aFilaLocal`, `tituloDe`, `rangoDelDia`, `puedeConfirmarse`).
- Lógica del cuidador (`separarVinculos`, `describirAviso`).

## Tests
```bash
npm test -w @rv/client   # Vitest
```
