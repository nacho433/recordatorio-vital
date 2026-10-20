# Servicio prediction (puerto 8001, Python/FastAPI)

IA de adherencia: estima la probabilidad de que una toma se olvide, para avisar a la persona **antes** de la hora (alerta proactiva). **No diagnostica** (regla 7.1) y **no reemplaza las alarmas locales** del teléfono (regla 7.2): el aviso es un extra que requiere conexión.

El plan completo (tablas, variables del modelo, datos sintéticos y etapas) está en [`docs/fase-7-ia.md`](../../docs/fase-7-ia.md).

## Estado
- **7.0 (hecha), base del servicio:**
  - JWT de auth reverificado (HS256, emisor `rv-auth`);
  - errores uniformes `{ error: { code, message } }`;
  - pool de PostgreSQL (`psycopg` 3);
  - bus de eventos para publicar y consumir.
- Las etapas 7.1 a 7.4 suman el esquema `prediction`, los datos sintéticos, el modelo y la alerta proactiva.

## Bus de eventos (`app/bus.py`)
Compatible con el bus Node (`packages/shared/src/bus.js`): mismo stream por tipo (`rv:events:<tipo>`), mismo campo `data` y mismo sobre `{ id, type, occurredAt, source, payload }`.

El consumidor (`Consumidor`) replica la semántica del Node:
- **grupo propio** (`prediction`): los eventos publicados con el servicio caído se procesan al volver;
- **ack solo si el handler terminó bien**; si falla, el mensaje queda pendiente;
- **reproceso:** cada 15 s se reclaman (`XPENDING` + `XCLAIM`) los pendientes con más de 30 s sin ack;
- **descarte:** tras 5 entregas, el mensaje va a `rv:dead:<tipo>`;
- **idempotencia:** marca `rv:processed:prediction:<id>` (7 días);
- corre en un hilo, iniciado por el ciclo de vida de FastAPI solo si hay suscripciones.

## Tests
No hace falta Python instalado: corren dentro de la imagen del servicio.
```bash
npm run test:prediction     # docker compose run --rm --build prediction-test
```

## Variables de entorno
`DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `INTERNAL_TOKEN` y `REMINDERS_URL` (REST interno con reminders, etapa 7.4).
