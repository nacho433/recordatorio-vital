# Servicio health (puerto 8002, Python/FastAPI)

Presión arterial (carga manual desde un tensiómetro, rediseño 6R: ver `docs/decision-fase6.md`) y caídas. Esquema `health` **aislado y cifrado** (regla 7.4). **No diagnostica** (regla 7.1).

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

## Endpoints (a través del gateway, prefijo `/salud`)
Todos requieren JWT. En las rutas `/salud/users/:userId/...` el gateway exige vínculo: `lectura` para GET y `gestion_completa` para escribir (o que sea la propia persona). Errores en el formato `{ error: { code, message } }`.

| Método y ruta | Quién | Qué hace |
|---|---|---|
| `POST /salud/lecturas` | adulto mayor (`user_id` del JWT) | Lote de 1 a 500 lecturas `{id_origen, fuente, sistolica, diastolica, frecuencia_cardiaca?, medido_en}` (desde la 6R.1). `id_origen` es un **UUID** que el cliente genera una sola vez al crear la lectura y reenvía igual en cada reintento: la ingesta es idempotente por `(user_id, id_origen, medido_en)`. `fuente` admite `carga_manual` (presión completa obligatoria, pulso opcional), `samsung_health_monitor` (desde la 6R.5a: presión del Galaxy Watch con Samsung Health Monitor, leída con el Samsung Health Data SDK; presión completa obligatoria, pulso opcional, y `id_origen` = el `uid` estable de Samsung Health) y `reloj_wear_os` (desde la 6R.2b: **solo el pulso**; si trae presión se rechaza). `health_connect_samsung` es histórico y ningún cliente lo escribe. En una lectura de solo pulso, `sistolica_enc` y `diastolica_enc` quedan en **NULL SQL real**: nunca se cifra un vacío. Rangos técnicos, no clínicos: sistólica 40–300, diastólica 20–200 y menor que la sistólica, pulso 20–250; los mismos que `RANGOS_LECTURA` de `@rv/client`, verificado por el contrato. Se cifran y se insertan con `ON CONFLICT DO NOTHING`. Responde `{recibidas, nuevas, repetidas}` |
| `GET /salud/users/:userId/lecturas?desde&hasta` | con vínculo de lectura | Lecturas descifradas (por defecto 30 días, máximo 92) con su `fuente` (en las de solo pulso, la presión viene en `null`) y la leyenda neutra "Mediciones registradas con su origen (tensiómetro cargado a mano o reloj con Samsung Health Monitor); no reemplazan la consulta médica". La tendencia de presión usa **solo fuentes con brazalete** (`carga_manual`, `ble_estandar`; C1, Consenso Argentino de HTA 2025: "registro sí, evaluación no" para el reloj) y, dentro de ellas, la serie continua de la fuente más reciente (6R.5, D2) |
| `GET /salud/users/:userId/referencia-presion` | con vínculo de lectura | Referencia de brazalete (6R.6b): medianas de 30 días de sistólica y diastólica de las lecturas **con brazalete** (`carga_manual`, `ble_estandar`), `{sistolica, diastolica, lecturas, desde, hasta}`; con menos de 3 lecturas, `sistolica` y `diastolica` en `null`. La app la cachea en `sync_meta` y la usa sin red en `verificarLecturaReloj` (criterio a). Es un parámetro de **calidad del dato** del reloj, no de salud: no se compara con umbrales clínicos (regla 7.1) |
| `POST /salud/caidas` | adulto mayor | Botón de ayuda `{detectado_en, ubicacion?: {lat, lon}}`. 201 si es nueva, 200 si es un reintento del mismo instante. 503 si no se pudo avisar (la caída queda guardada; reintentar). **Fase 6U.2:** si la caída llega sin ubicación (la del reloj, o el botón sin GPS), **después de avisar** crea un pedido automático (uno por caída) y publica `health.ubicacion_solicitada`; la respuesta del teléfono completa la ubicación de la caída. Si ese pedido falla, la caída igual queda avisada. **Fase 6U.4b (U8):** en ese caso la respuesta trae `pedido_ubicacion_id` (el nuevo o el que ya existía, aunque el push no haya salido), para que la app abierta lo responda en primer plano |

**Desde la 6R.4a:** `POST /salud/caidas` acepta `origen` (`boton_ayuda` por defecto, o `automatico` para la caída que detectó el reloj) y es la **única** ruta que acepta el **token de caídas** (alcance limitado, `POST /auth/token-caidas`). En todas las demás, incluidas las lecturas, ese token se rechaza (403); `tests/test_token_caidas.py` recorre todas las rutas de la app para verificarlo. `detectado_en` llega tal cual lo midió el reloj, por los dos caminos de entrega, así que la idempotencia `(user_id, detectado_en)` los une en una sola caída.
| `POST /salud/users/:userId/caidas/:id/resolver` | `gestion_completa` | La caída pasa a `resuelto` |
| `GET /salud/users/:userId/caidas` | con vínculo de lectura | Caídas de los últimos 90 días con la ubicación descifrada |
| `GET /salud/users/:userId/alertas` | con vínculo de lectura | Alertas de salud de los últimos 90 días |
| `POST /salud/users/:userId/ubicacion/pedidos` | con el permiso "Puede ver mi ubicación" (lo exige el gateway, sin caché) | Fase 6U.2: pide la ubicación del teléfono. Registra el pedido (auditoría) y publica `health.ubicacion_solicitada` `{user_id, pedido_id, motivo, solicitado_por}`, sin coordenadas. 201; dentro de los 2 minutos, el mismo acompañante recibe el mismo pedido (200) sin otro aviso a la persona. 503 si el bus falla (el pedido no cuenta y el reintento crea otro). La propia persona no se la pide (400) |
| `POST /salud/ubicacion` | adulto mayor | El teléfono informa su posición `{ubicacion: {lat, lon}, obtenida_en, pedido_id?}`. Con `pedido_id` lo responde (también tarde, si quedó `sin_respuesta`) y publica `health.ubicacion_lista` `{user_id, pedido_id}`; sin pedido, es la actualización de la sincronización. Se guarda cifrada como **la última conocida**, una sola por persona, que solo se reemplaza por una más reciente |
| `GET /salud/users/:userId/ubicacion?pedido_id` | con el permiso de ubicación | Última ubicación conocida `{lat, lon, obtenida_en, origen}` (o `null`) y, si se indica, el estado del pedido. Un pedido pendiente por más de 60 s pasa a `sin_respuesta` |
| `GET /salud/users/:userId/ubicacion/pedidos` | con el permiso de ubicación (o la propia persona) | Auditoría de 30 días: quién pidió la ubicación, por qué (`pedido` o `caida`), cuándo y si se respondió. Sin coordenadas |

**Validación técnica, no clínica:** sistólica 40–300, diastólica 20–200, frecuencia 20–250, sistólica mayor que diastólica, instantes con zona horaria y no futuros, `medido_en` dentro de las particiones (2026–2027). Campos no previstos se rechazan.

**Flujo de una caída:**
1. Se toma un lock por persona (`pg_advisory_xact_lock`), para que dos reintentos simultáneos no creen dos caídas.
2. Se busca por `(user_id, detectado_en)`. Si no existe, se insertan la caída (`origen = 'boton_ayuda'`, ubicación cifrada) y su alerta (`tipo = 'caida'`, `nivel_riesgo = 'alto'`), y se confirma la transacción.
3. Si sigue en `detectado`, se publica `health.caida_detectada` con `{user_id, fall_event_id, origen, detectado_en}`. **La ubicación no viaja por el bus.**
4. Si se publicó, la caída pasa a `notificado` y la alerta a `notificado = true`. La alerta se vincula a su caída porque `generado_en` es igual a `ingresado_en` (mismo `now()` de la transacción), sin columna extra.

## Tendencia de presión (Fase 7.5, `app/tendencia.py` y `app/trabajos.py`)
- **Job cada `TENDENCIA_INTERVALO_H` horas (24 por defecto).** Por persona con lecturas, descifra en memoria y compara la última semana con su propia base de 28 días.
- **Método:**
  - z = cambio de la mediana sobre el desvío robusto de la base (1,4826 × MAD);
  - sostenido: al menos el 70 % de las lecturas recientes del mismo lado;
  - la pendiente de Theil-Sen confirma la dirección;
  - sin umbrales clínicos;
  - detecta subidas y bajadas.
- **Nivel por |z|:** 1,5 a 2 bajo, 2 a 3 medio, 3 o más alto. La evidencia del piso está en `docs/fase-7-ia.md`.
- **Si hay cambio:**
  - registra `health_alerts` (`tendencia_pa`, con la ventana);
  - publica `health.tendencia_pa_riesgo` **sin valores** (`user_id`, ventana y nivel);
  - no repite en 7 días;
  - si el bus falla, reintenta en el job siguiente.
- **`POST /internal/tendencia`** (`X-Internal-Token`) lo corre a demanda. e2e: `bash scripts/e2e-tendencia.sh`.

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
