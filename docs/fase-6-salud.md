<!-- Plan aprobado de la Fase 6. Fuente de verdad de las tablas y del criterio de cifrado del esquema health. -->

> **Rediseño 6R (2026-11-08):** la ruta Samsung Health Monitor + Health Connect de este plan (etapa 6.3b y la lectura de presión desde el reloj) quedó **reemplazada** por [`docs/decision-fase6.md`](decision-fase6.md): presión por carga manual con fuente agnóstica, y pulso y caídas desde una app propia de Wear OS. Las tablas de abajo cambiaron en la 6R.0: `fuente` amplió su vocabulario, `hc_record_id` pasó a `id_origen` y la presión admite NULL. Lo demás (servicio, cifrado, caídas y panel) sigue vigente.

# Plan de la Fase 6: Módulo de salud (versión final, con tablas y cifrado definidos por Ignacio)

## Contexto
El anteproyecto promete monitorear la presión arterial y detectar caídas con un wearable. El servicio `health` (Python/FastAPI, puerto 8002) hoy es un esqueleto. Esta fase construye:
- la **ingesta de presión** desde el Galaxy Watch, vía Health Connect, solo en Android;
- el **registro de caídas** con aviso inmediato a los cuidadores;
- el **esquema `health` aislado y cifrado**.

La IA de tendencia de presión (`health.tendencia_pa_riesgo`) es de la **Fase 7**.

**Decisiones confirmadas**
- **Caídas: botón de ayuda + API lista.** Health Connect no tiene ningún tipo de dato para caídas y el SOS de Samsung es cerrado.
- **Cifrado en la aplicación (AES-GCM) + rol de base propio para health.**
- **Tablas y criterio de cifrado definidos por Ignacio** (ver 6.1 y 6.3). **Se usan estas tablas y este criterio; no se inventan columnas.**

**Hechos verificados**
- Health Connect tiene `BloodPressureRecord` (permiso `READ_BLOOD_PRESSURE`).
- La presión de un Galaxy Watch 4 o posterior con Samsung Health Monitor aparece en Health Connect.
- No existe un tipo de dato de caídas.
- Paquete: `react-native-health-connect` 4.x con config plugin para Expo.

## Principios
- **Una etapa = un commit**, con sus tests en verde. 🚩 marca un punto de freno; antes de cada etapa se propone el enfoque.
- **Regla 7.1:** la presión se muestra como dato con la leyenda "estimación del reloj, no reemplaza un tensiómetro ni la consulta médica", sin umbrales clínicos. `nivel_riesgo` es una categoría para priorizar avisos, no un diagnóstico.
- **Regla 7.4:** se cifra el dato clínico en reposo; en claro queda solo lo necesario para operar.
- **Regla 7.5:** la presión llega solo por Health Connect (`fuente = 'health_connect_samsung'`), nunca por BLE.
- **Regla 7.7:** las funciones de salud son solo Android; en iOS no se muestran.
- **Regla 3:** referencias por `user_id`; las caídas se comunican por el bus (`health.caida_detectada`, que notifications ya consume desde la Fase 2).

## Decisiones técnicas
| Necesidad | Elección | Alternativa | Por qué |
|---|---|---|---|
| Base de datos (Python) | `psycopg` 3 | SQLAlchemy | SQL explícito, como el resto del proyecto |
| JWT | `PyJWT`, mismo emisor y secreto que auth | `python-jose` | Verifica el mismo token que los servicios Node |
| Bus | `redis` (redis-py) con el mismo sobre del bus Node | Celery | Mismo Redis Streams que consume notifications |
| Cifrado | `cryptography` (AES-GCM); cada valor en `BYTEA` como `nonce \|\| version_clave \|\| texto_cifrado` | pgcrypto | La clave nunca viaja a la base; se puede rotar |
| Tests | `pytest` + `TestClient`, contra Postgres real | — | Mismo criterio que los servicios Node |
| Migraciones | SQL en `services/health/migrations`, corridas por el job `migrate` | Alembic | Un solo mecanismo de migraciones |
| Ruta pública | `/salud/...` en el gateway | `/health/...` | `/health` ya es el chequeo de vida de cada servicio |
| Ubicación (opcional) | `expo-location` | sin ubicación | `fall_events.ubicacion_enc` lo prevé; si no hay permiso, se envía sin ubicación |

---

## Etapa 6.0: Base del servicio health
- Dependencias de Python (psycopg, PyJWT, redis, cryptography, pytest) y estructura `app/routers`, `app/models`, `app/seguridad`, `app/bus`.
- Verificación del JWT de auth y errores en el formato uniforme `{ error: { code, message } }`.
- Publicación en el bus con el mismo sobre que el bus Node.
- **Cifrado AES-GCM:**
  - clave de 256 bits desde `HEALTH_ENCRYPTION_KEY`;
  - versión de clave incluida en cada valor;
  - tests de ida y vuelta, de manipulación detectada y de la clave equivocada.
- **Listo cuando:** pasan los tests de pytest y el contenedor responde `/health`.

## Etapa 6.1: Esquema `health` (columnas y cifrado definidos por Ignacio)

### `health.vital_readings` (serie temporal particionada; valores médicos cifrados)
```sql
CREATE TABLE IF NOT EXISTS health.vital_readings (
  id             UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL,
  hc_record_id   VARCHAR(128) NOT NULL,
  sistolica_enc            BYTEA NOT NULL,
  diastolica_enc           BYTEA NOT NULL,
  frecuencia_cardiaca_enc  BYTEA,
  fuente         VARCHAR(30) NOT NULL CHECK (fuente IN ('health_connect_samsung')),
  medido_en      TIMESTAMPTZ NOT NULL,
  ingresado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id, medido_en)
) PARTITION BY RANGE (medido_en);
CREATE INDEX IF NOT EXISTS idx_vital_user_time ON health.vital_readings (user_id, medido_en);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vital_hc_record ON health.vital_readings (user_id, hc_record_id, medido_en);
CREATE TABLE IF NOT EXISTS health.vital_readings_2026 PARTITION OF health.vital_readings
  FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
CREATE TABLE IF NOT EXISTS health.vital_readings_2027 PARTITION OF health.vital_readings
  FOR VALUES FROM ('2027-01-01') TO ('2028-01-01');
```

### `health.fall_events` (solo la ubicación va cifrada)
```sql
CREATE TABLE IF NOT EXISTS health.fall_events (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL,
  origen         VARCHAR(20) NOT NULL DEFAULT 'boton_ayuda' CHECK (origen IN ('boton_ayuda','automatico')),
  ubicacion_enc  BYTEA,
  estado         VARCHAR(20) NOT NULL DEFAULT 'detectado' CHECK (estado IN ('detectado','notificado','resuelto')),
  detectado_en   TIMESTAMPTZ NOT NULL,
  ingresado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fall_user_time ON health.fall_events (user_id, detectado_en);
```

### `health.health_alerts` (metadatos derivados; en claro)
```sql
CREATE TABLE IF NOT EXISTS health.health_alerts (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL,
  tipo           VARCHAR(20) NOT NULL CHECK (tipo IN ('tendencia_pa','caida')),
  nivel_riesgo   VARCHAR(10) NOT NULL CHECK (nivel_riesgo IN ('bajo','medio','alto')),
  ventana_inicio TIMESTAMPTZ,
  ventana_fin    TIMESTAMPTZ,
  notificado     BOOLEAN NOT NULL DEFAULT false,
  generado_en    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_health_alerts_user ON health.health_alerts (user_id, generado_en);
```

### Rol de base propio
- El job `migrate` crea el usuario `health` con contraseña desde `HEALTH_DB_PASSWORD`, con permisos **solo** sobre el esquema `health`, y le quita el acceso al esquema a `PUBLIC`.
- El servicio health se conecta con ese usuario.
- **Límite honesto:** los demás servicios todavía comparten un usuario amplio. Por eso el cifrado es la protección que vale aunque alguien llegue a la base. Separar un rol por servicio en todos queda para la Fase 9.

**Listo cuando:** la migración corre en el job, el usuario `health` no puede leer otros esquemas y las mediciones y la ubicación leídas directo de la base son ilegibles.

## Etapa 6.2: Endpoints de presión y caídas 🚩 FRENO
- **`POST /salud/lecturas`:**
  - solo el adulto mayor, con el `user_id` del JWT;
  - recibe un lote; es idempotente por `(user_id, hc_record_id, medido_en)` con `ON CONFLICT DO NOTHING`;
  - valida rangos técnicos (que sean medibles), no juicios clínicos.
- **`GET /salud/users/:userId/lecturas?desde&hasta`:** requiere permiso de lectura; descifra al responder.
- **`POST /salud/caidas`** (botón de ayuda; `detectado_en` es el instante real del teléfono, aunque llegue tarde):
  - registra en `fall_events` (`origen = 'boton_ayuda'`, `ubicacion_enc` si viene ubicación);
  - registra en `health_alerts` (`tipo = 'caida'`, `nivel_riesgo = 'alto'`);
  - publica **`health.caida_detectada`**;
  - al publicar, `fall_events.estado` pasa a `notificado` y `health_alerts.notificado` a `true`.
- **`POST /salud/users/:userId/caidas/:id/resolver`:** el cuidador marca la caída como atendida (`estado = 'resuelto'`). Por la regla del gateway, una escritura exige `gestion_completa`.
- **`GET /salud/users/:userId/caidas`** y **`.../alertas`**.
- El gateway rutea `/salud` y suma `salud` al control de acceso por usuario.
- **Listo cuando:** pasan los tests (cifrado en reposo verificado leyendo la base, idempotencia, aislamiento por usuario, transición de estados, evento publicado) y el test de contrato registra una caída por el gateway y el aviso llega a `notification_log`.

## Etapa 6.3: App: Health Connect y botón de ayuda
- **Lecturas de presión:**
  - `react-native-health-connect` con su config plugin (módulo nativo: hay que recompilar);
  - el permiso `READ_BLOOD_PRESSURE` se explica en lenguaje simple; si Health Connect no está, la app guía a instalarlo;
  - lectura incremental de `BloodPressureRecord` desde la última marca en `sync_meta`, subida por lotes;
  - Health Connect es el almacén local de las lecturas: **no hay tabla local nueva para ellas**.
- **Botón "Necesito ayuda":** grande y siempre a mano en "Hoy". Pide confirmación (mantener presionado o un segundo toque) para evitar disparos accidentales.
  - Con red, la caída se envía **en el momento**, sin esperar al sync.
  - Sin red, o si falla el envío, queda en la cola local y la app muestra enseguida **"Llamar a mi acompañante"**, una llamada telefónica que no necesita datos.
- **Teléfono del acompañante offline:**
  - auth suma el `telefono` del otro participante al listado de vínculos (la columna existe en `auth.users`; **no hay migración**);
  - la app lo guarda en `sync_meta` al sincronizar, para tenerlo sin red.
- **Ubicación opcional:** el permiso se pide en la explicación inicial del botón, nunca en el momento de la emergencia; sin permiso, la caída se envía sin ubicación.

### Tabla local `caidas_pendientes` (SQLite, definida por Ignacio)
```sql
CREATE TABLE IF NOT EXISTS caidas_pendientes (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  detectado_en   TEXT NOT NULL,
  lat            REAL,
  lon            REAL,
  sincronizado   INTEGER NOT NULL DEFAULT 0,    -- 0 pendiente, 1 subida, 2 rechazada permanente
  intentos_sync  INTEGER NOT NULL DEFAULT 0,
  ultimo_error   TEXT,
  creado_en      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_caidas_pend_sync ON caidas_pendientes (sincronizado);
```
- Va como **migración local v3**, sin perder datos de las versiones anteriores.
- **Orden del motor de sync:** caídas (prioridad máxima) → confirmaciones → métricas de voz → lecturas de presión.
- Mismo manejo de errores que las otras colas.
- La ubicación se guarda en claro en el teléfono y se cifra en el servidor (`ubicacion_enc`).
- Todo lo de salud se oculta en iOS (regla 7.7).
- **Listo cuando:** pasan los tests de la lectura incremental (con dobles de Health Connect), de la cola de caídas (con red, sin red, orden de prioridad, migración v2→v3) y del botón (confirmación, disparo accidental cancelado, llamada sin red), el bundle compila y el test de contrato verifica lecturas y caída de punta a punta.

### Ajustes aprobados al empezar la 6.3 (2026-10-15)
- **Se parte en dos commits:**
  - **6.3a:** botón de ayuda, cola `caidas_pendientes`, teléfono del acompañante offline y ubicación opcional;
  - **6.3b:** lecturas de Health Connect.
  Así el código nativo de Health Connect, que no se puede probar sin reloj, queda aislado.
- **Confirmación del botón con un segundo toque.** Al tocar "Necesito ayuda" se abre una pantalla grande "¿Pedir ayuda?" con *Sí, pedir ayuda* / *No, fue sin querer*, que se cancela sola a los 10 s. Se descartó mantener presionado: le cuesta más a una persona con temblor o poca fuerza en las manos.
- **Envío:** la caída se guarda primero en la cola local y se intenta enviar en el momento. Si falla, se muestra "Llamar a mi acompañante" (`tel:`). El 503 del servidor no es un error permanente: se reintenta.
- **Ubicación:** si no hay permiso o no se obtiene en 3 s, la caída sale sin ubicación. Nunca se demora el aviso esperando el GPS.
- **Lecturas (6.3b):** solo se aceptan las de Samsung Health (`dataOrigin`), así `fuente = 'health_connect_samsung'` es fiel al origen. La app valida con las mismas reglas que el servidor y descarta lo inválido, para que una lectura rara no trabe la cola.
- **Decisiones de privacidad (mínimo de permisos):** solo se pide `READ_BLOOD_PRESSURE`.
  - **No se pide `READ_HEALTH_DATA_IN_BACKGROUND`:** las lecturas se sincronizan con la app abierta. Health Connect las conserva, así que no se pierden; solo llegan más tarde.
  - **No se pide `READ_HEART_RATE`:** `frecuencia_cardiaca_enc` queda vacía, porque el registro de presión de Health Connect no trae pulso. La columna admite null; el esquema no cambia.

### Decisiones al cerrar la 6.3a (2026-10-15)
- **El botón de ayuda queda solo en Android**, por coherencia con el alcance del piloto: todo se valida en Android y iOS no se puede probar.
  - El botón es **independiente de la plataforma**: no usa el reloj ni Health Connect, solo la cola local, el backend y una llamada telefónica.
  - **Trabajo futuro:** habilitarlo en iOS es cambiar una línea en `apps/mobile/src/salud/plataforma.js`, y después validarlo en un iPhone.
- **No hay integración con servicios de emergencia (107 / 911):** queda **fuera de alcance**, como trabajo futuro. El botón avisa a los acompañantes; si no hay teléfono cargado, la pantalla pide que lo agreguen en su perfil.

## Etapa 6.4: Panel: presión y caídas
- **Gráfico de presión de 30 días:**
  - dos series (sistólica y diastólica) con paleta validada por script, tooltip y tabla accesible;
  - leyenda fija "Estimación del reloj; no reemplaza un tensiómetro ni la consulta médica";
  - sin umbrales ni colores de "riesgo".
- **Caídas registradas:** con su estado (detectada, notificada, atendida) y el botón "Marcar como atendida" si el permiso es `gestion_completa`.
- **Alertas de salud** de la persona.
- **Listo cuando:** pasan los tests del panel y la paleta se valida con el script.

### Decisiones aprobadas al empezar la 6.4 (2026-10-15)
- **Página "Salud"** (`personas/:id/salud`), con carga diferida como el reporte. Tiene tres secciones: presión de 30 días, caídas de 90 días y alertas.
- **Gráfico:**
  - líneas de sistólica y diastólica sobre un eje de tiempo real, con un solo eje en mmHg;
  - colores `--serie-1` / `--serie-2`, validados con el script: CVD ΔE 24,7 y contraste ≥ 3:1 sobre blanco;
  - leyenda, etiqueta directa al final de cada línea, tooltip y tabla;
  - sin umbrales ni colores de riesgo.
- **Ubicación de una caída: enlace "Ver en el mapa" a OpenStreetMap,** que abre en pestaña nueva (`target="_blank"`, `rel="noopener noreferrer"`).
  - **Las coordenadas solo se envían a OpenStreetMap si el cuidador hace clic explícitamente en ese enlace; nunca automáticamente.** El panel no carga mapas, imágenes ni scripts de OSM, ni hace ningún pedido con la ubicación al mostrar la página.
  - Fuera de ese clic, la ubicación solo viaja entre health (donde está cifrada) y el panel del cuidador con permiso.

## Cierre
- **Script e2e de salud** con lecturas simuladas: ingesta, base ilegible sin la clave, caída, aviso al cuidador y caída resuelta.
- **Checklist con el reloj** en `apps/mobile/README.md`: medir en el Galaxy Watch, verlo en Health Connect, sincronizar, verlo en el panel, botón de ayuda con y sin red, llamada al acompañante.
- **CLAUDE.md:** estado y pendientes en dispositivo.
- Commit `Fase 6: módulo de salud completo`.

## Estado del cierre (2026-10-16)
- **Completa en código.** Todas las etapas están commiteadas con sus tests en verde: 6.0, 6.1, 6.2, 6.3a, 6.3b y 6.4.
- **Script e2e:** `bash scripts/e2e-salud.sh`, que verifica cada paso y termina con error si algo falla.
- **Pendiente con hardware:**
  - los checklists de `apps/mobile/README.md` (botón de ayuda y reloj) y de `apps/web/README.md` (panel de salud);
  - primero, verificar que Samsung Health Monitor esté disponible en Argentina para el modelo de reloj.

## Riesgos y límites (para la defensa)
- **Caídas manuales:** no hay detección automática desde el reloj. `origen = 'automatico'` queda reservado para una fuente futura (app Wear OS) sin cambiar el esquema.
- **Presión del reloj:** no es de grado médico. Samsung Health Monitor exige calibrar cada 4 semanas y **su disponibilidad depende del país**: hay que verificarla en Argentina con tu modelo de reloj.
- **Sin SQL sobre valores cifrados:** no se pueden consultar ni ordenar por SQL. El análisis de tendencia de la Fase 7 descifra en memoria dentro de health.
- **Aislamiento parcial:** solo health tiene rol propio; separar el resto es parte de la Fase 9.
- **Solo Android;** sin el reloj, todo se prueba con datos simulados.

## Orden
6.0 → 6.1 → 6.2 (freno) → 6.3 → 6.4 → cierre. Un commit por etapa; sin tests en verde no se avanza.
