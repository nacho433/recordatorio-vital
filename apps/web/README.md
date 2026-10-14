# Panel web del cuidador — Recordatorio Vital

SPA en React + Vite. Habla solo con el gateway.

**Reutiliza el mismo código que la app móvil:** el cliente API con refresh automático, los endpoints, la sesión, el controlador de auth, el contexto de React (`@rv/client/react`), las validaciones y los mapeos vienen de `packages/client` (`@rv/client`). No hay una segunda implementación.

## Desarrollo

```bash
docker compose up -d        # backend (en la raíz)
npm run dev -w @rv/web      # http://localhost:5173
```

En desarrollo, `/api/*` y `/socket.io` pasan por el proxy de Vite al gateway (`localhost:3000`), así que no hace falta CORS.

## Sesión
- Se usa la sesión de `@rv/client` sobre **`sessionStorage`** (`src/almacenamiento.js`): se borra al cerrar la pestaña.
- Una cookie `httpOnly` protegería mejor contra XSS, pero requiere cambiar el servicio auth; queda como mejora.

## Producción
- `VITE_API_URL=https://<gateway> npm run build -w @rv/web` genera `apps/web/dist`, que son archivos estáticos.
- El gateway tiene que permitir el origen del panel en `CORS_ORIGIN`.

## Tests

```bash
npm test -w @rv/web   # Vitest + Testing Library (jsdom)
```
