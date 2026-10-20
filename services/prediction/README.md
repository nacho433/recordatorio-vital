# Servicio prediction (puerto 8001, Python/FastAPI)

IA de adherencia: estima la probabilidad de que una toma se olvide, para avisar a la persona **antes** de la hora (alerta proactiva). **No diagnostica** (regla 7.1) y **no reemplaza las alarmas locales** del teléfono (regla 7.2): el aviso es un extra que requiere conexión.

El plan completo (tablas, variables del modelo, datos sintéticos y etapas) está en [`docs/fase-7-ia.md`](../../docs/fase-7-ia.md).

## Estado
- **7.0 (hecha), base del servicio:**
  - JWT de auth reverificado (HS256, emisor `rv-auth`);
  - errores uniformes `{ error: { code, message } }`;
  - pool de PostgreSQL (`psycopg` 3);
  - bus de eventos para publicar y consumir.
- **7.1 (hecha), esquema `prediction`** (`migrations/1700000000007_prediction_init.sql`, lo aplica el job `migrate`). Columnas definidas por Ignacio, idénticas al plan (verificado sentencia por sentencia):
  - `adherence_features`: las 4 variables del modelo por ventana (`adherencia_7d`, `demora_promedio_min`, `dia_semana`, `franja_horaria`);
  - `risk_predictions`: serie temporal particionada por `objetivo_en` (2026 y 2027, como `reminder_instances`), con índice único `(user_id, objetivo_en)` para tener una predicción por toma; `version_modelo` enlaza con `model_registry.version` por valor, sin FK;
  - `model_registry`: versión y métricas (precision, recall, f1); el archivo es `modelos/<nombre_modelo>-<version>.joblib`.
- **7.2 (hecha), datos sintéticos** (`app/ml/sinteticos.py`):
  - 1000 personas (200 por perfil: adherente, nocturno, fin de semana, deterioro y ruido), 90 días cada una, reproducibles con semilla;
  - las 4 variables se calculan con `app/variables.py`, el **mismo código que usa producción**;
  - `docker compose run --rm --no-deps prediction-test python -m app.ml.sinteticos` imprime la tasa de omisión por perfil y franja.
- **7.3 (hecha), modelo de adherencia** (`app/ml/entrenar.py`):
  - regresión logística balanceada y recalibrada con Platt, elegida por F1 en validación entre 3 candidatos;
  - informe en [`docs/fase-7-informe-modelo.md`](../../docs/fase-7-informe-modelo.md), con la comparación, la calibración (Brier) y los coeficientes;
  - entrenar y registrar: `docker compose run --rm prediction python -m app.ml.entrenar [--informe -]`. El archivo queda en el volumen `modelos` y las métricas en `model_registry`.
- **7.4 (hecha), inferencia y alerta proactiva** (`app/inferencia.py`):
  - **job cada `PREDICCION_INTERVALO_MIN` minutos (15 por defecto):** pide a reminders las tomas de los próximos 30 a 90 min y calcula las variables con el historial de 7 días; **sin historia en la franja no hay predicción**;
  - guarda `risk_predictions` (una por persona y toma) y las variables usadas en `adherence_features`;
  - si el riesgo supera el corte, publica `prediction.riesgo_adherencia` una sola vez. Si el bus falla, reintenta en el ciclo siguiente;
  - consume `reminders.toma_confirmada` / `toma_omitida` y recalcula las variables de esa franja;
  - REST interno con reminders (`app/clientes.py`): `/internal/users/:id/tomas-resueltas` y `/internal/tomas-proximas`. prediction no lee el esquema reminders (regla 3);
  - `POST /internal/ciclo` (`X-Internal-Token`) corre un ciclo a demanda;
  - e2e: `bash scripts/e2e-prediccion.sh`.

**Ojo al entrenar:** se entrena con `python -m app.ml.entrenar`. El punto de entrada usa el módulo importado por su nombre (`app.ml.entrenar`) para que el pickle no quede atado a `__main__`; hay un test de regresión.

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
