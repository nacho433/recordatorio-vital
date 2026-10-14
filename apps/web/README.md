# Panel web del cuidador — Recordatorio Vital

SPA en React + Vite. Habla solo con el gateway.

**Reutiliza el mismo código que la app móvil:** el cliente API con refresh automático, los endpoints, la sesión, el controlador de auth, el contexto de React (`@rv/client/react`), las validaciones y los mapeos vienen de `packages/client` (`@rv/client`). No hay una segunda implementación.

## Qué hace
- **Personas:** resumen de hoy de cada persona acompañada (tomadas, pendientes, sin confirmar, próxima toma) e invitación por email.
- **Detalle de una persona:** su día, sus remedios con horarios y días, y sus próximas citas.
- **Gestión remota** (solo con permiso `gestion_completa`; con `lectura` no se ofrecen acciones y el gateway igual las rechaza): alta, edición y baja de remedios; alta, edición y cancelación de citas.
- **Avisos:** reglas de escalamiento propias de la persona sobre la tabla `escalation_rules` de la Fase 2.5 (`condicion`, `demora_minutos`, `accion`). Las reglas del sistema se muestran sin edición; las caídas no se personalizan.
- **Alertas:** historial de 7 días.
- **Reporte de tomas** de cada persona:
  - porcentaje de 7 y 30 días con su base ("9 de 11 tomas confirmadas");
  - gráfico diario de tomadas y sin confirmar, con leyenda, tooltip y tabla como alternativa accesible;
  - aclara que no es una evaluación médica;
  - la librería de gráficos (recharts) se carga recién al abrir el reporte.
- **En vivo:** el panel se conecta por Socket.IO al gateway.
  - El dashboard, el detalle de una persona y las alertas se actualizan solos.
  - Un anuncio accesible informa la novedad; si es una posible caída, el anuncio es urgente y queda fijo hasta cerrarlo.
  - El indicador del encabezado muestra "En vivo" o "Reconectando…".

Los cambios llegan al teléfono de la persona en su próxima sincronización.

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
