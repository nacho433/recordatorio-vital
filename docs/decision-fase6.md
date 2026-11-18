# Decisión de arquitectura — Módulo de salud (rediseño 6R)

**Proyecto:** Recordatorio Vital — Tesina Licenciatura en Sistemas de Información
**Autor:** Ignacio Javier Nuñez
**Fecha:** 2026-11-08
**Estado:** Decisión tomada. Rediseño 6R completo en código (6R.0 a 6R.4b); pendiente la prueba en dispositivo.

> Este documento reemplaza la ruta Samsung Health Monitor + Health Connect de [`docs/fase-6-salud.md`](fase-6-salud.md). El resto de ese plan (servicio health, cifrado, caídas, panel) sigue vigente salvo lo indicado en la sección 11.

> **Evolución del 2026-11-18 (sección 14):** la ubicación del teléfono llega al cuidador con las caídas y a pedido. Requiere la ubicación en segundo plano, con consentimiento por acompañante. Modifica la decisión de la Fase 6 original de "nunca en segundo plano".

> **Evolución del 2026-11-12 (sección 13):** se suma la **presión automática** por el Samsung Health Data SDK, como agregado en los Samsung compatibles. La carga manual sigue siendo la base garantizada. Las secciones 1 a 12 se conservan tal como se decidieron el 2026-11-08, como historial. Donde la sección 13 las modifica, manda la sección 13.

---

## 1. Contexto y motivo del cambio

El plan original de la Fase 6 leía los signos vitales desde el **Galaxy Watch 4 a través de Samsung Health Monitor y Health Connect**. La presión arterial, el pulso y las caídas pasaban por la app certificada de Samsung antes de llegar a Recordatorio Vital.

Al preparar la corrida en dispositivo surgió el problema de fondo: **esa ruta ata el proyecto al ecosistema Samsung.**
- La presión arterial solo la produce Samsung Health Monitor, con su algoritmo regulado y una calibración con brazalete que vence cada 28 días.
- Además, **no está expuesta a ninguna app de terceros**, ni siquiera para un trabajo académico. No es un permiso que se pueda pedir: es una API que no existe para terceros (ver sección 6).

Esta decisión reemplaza esa ruta por una arquitectura **sin dependencia de Samsung Health Monitor ni de Health Connect**. Cada señal se obtiene por el camino más abierto y defendible disponible.

---

## 2. La decisión, en una línea

- Las **caídas** y el **pulso** se obtienen de una **app propia instalada en el Galaxy Watch 4** (Wear OS), que lee los sensores directamente.
- La **presión arterial** se obtiene por **carga manual** desde un tensiómetro de brazalete común. La entrada se diseña como **fuente agnóstica**, para poder automatizarla en el futuro sin rehacer nada.

---

## 3. Qué se construye, por señal

### 3.1 Caídas — algoritmo propio en el reloj
- APK propia de **Wear OS** (Android nativo, Kotlin y Jetpack Compose for Wear OS), instalada por sideload (`adb`) en el Galaxy Watch 4.
- Lee el **acelerómetro** con el `SensorManager` estándar de Android. No requiere ningún SDK privilegiado de Samsung.
  - El acelerómetro no requiere permiso; el permiso de sensores corporales solo hace falta para el pulso (ver sección 12).
- **Algoritmo propio de detección de caídas** (explicable, ajustable, defendible), con un patrón clásico de tres fases:
  1. **Caída libre:** la magnitud de aceleración total cae por debajo de un umbral bajo (~0,5 g) durante una ventana breve.
  2. **Impacto:** pico de aceleración por encima de un umbral alto (~2,5–3 g) dentro de la ventana siguiente.
  3. **Inmovilidad posterior:** quietud relativa durante unos segundos después del impacto.
- **Guarda contra falsos positivos:** al detectar el patrón, el reloj muestra una confirmación con cuenta regresiva ("¿Estás bien?").
  - Si la persona no responde o confirma la caída, se emite el evento.
  - Si responde que está bien, se descarta.
- Los umbrales de arriba son **valores de arranque**, a calibrar y validar en el checklist de dispositivo. No son constantes definitivas.

### 3.2 Pulso — lectura directa
- La misma app de Wear OS lee el **pulso cardíaco** (`Sensor.TYPE_HEART_RATE`).
- Se almacena en el campo `frecuencia_cardiaca_enc` de `vital_readings`, como lectura **solo de pulso**: la presión va en NULL (ver sección 5).

### 3.3 Presión arterial — carga manual con fuente agnóstica
- El adulto mayor o el cuidador se mide la presión con un **tensiómetro de brazalete común** (oscilométrico, el que ya se tiene en casa) y **carga la sistólica y la diastólica a mano** en la app del teléfono.
- La lectura entra a `vital_readings` **exactamente igual** que si viniera de un sensor:
  - se cifra en el servicio de salud (AES-GCM, regla 7.4);
  - alimenta la tendencia de presión de la Fase 7.5 sin cambios.
- La entrada se diseña como **fuente agnóstica**: el campo `fuente` de `vital_readings` registra la procedencia (`carga_manual` hoy, `ble_estandar` en el futuro). El resto del sistema no depende de dónde vino el dato.

---

## 4. Comunicación reloj ↔ teléfono

- El reloj no habla con el backend directamente. Envía los eventos de caída y las lecturas de pulso al teléfono mediante la **Wearable Data Layer API** de Wear OS.
- El teléfono (app React Native) los recibe y los procesa con el flujo existente:
  - los encola en SQLite local (`caidas_pendientes`);
  - los sincroniza con el servicio de salud cuando hay conexión;
  - el servicio de salud emite `caida_detectada` hacia notificaciones.
- **El backend casi no cambia.** Ajustes acotados, en sus etapas:
  - el endpoint de caídas hoy fija `origen = 'boton_ayuda'` y debe aceptar `automatico`;
  - la cola local `caidas_pendientes` necesita su `origen` (migración local v5);
  - para recibir la Data Layer, el teléfono necesita un módulo nativo.
- **Buffer offline en el reloj:** si el reloj está fuera del alcance del teléfono, los eventos se guardan localmente en el reloj y se reenvían cuando la Data Layer se reconecta. Esto respeta la regla 7.2: las funciones críticas no dependen de la conexión en el momento.

---

## 5. Impacto en el modelo de datos (implementado en la 6R.0)

`vital_readings` ya tenía un campo `fuente` (`VARCHAR(30)`, no cifrado porque no es un dato sensible), restringido a `health_connect_samsung`. La 6R.0 **amplía** el modelo; no agrega columnas ni toca datos. Migración: `services/health/migrations/1700000000010_health_fuente.sql`.

- **Vocabulario de `fuente`:**
  - `carga_manual`;
  - `ble_estandar`;
  - `reloj_wear_os`, para el pulso del reloj;
  - `health_connect_samsung`, que queda como **valor histórico**: el código nuevo no lo produce.
- **`hc_record_id` → `id_origen`:** es la clave de idempotencia, ahora agnóstica.
  - El teléfono (o el reloj) genera un UUID por lectura.
  - **El índice único `(user_id, id_origen, medido_en)` se conserva**; solo cambia su nombre a `idx_vital_id_origen`.
- **Lecturas de solo pulso:**
  - `sistolica_enc` y `diastolica_enc` pasan a admitir NULL;
  - un CHECK impide filas vacías: `(sistolica_enc IS NOT NULL AND diastolica_enc IS NOT NULL) OR frecuencia_cardiaca_enc IS NOT NULL`.
- **`fall_events` no cambia.** Ya tenía `origen` con los valores `boton_ayuda` | `automatico`, y ahora se usan los dos:
  - `boton_ayuda`: el botón "Necesito ayuda" de la app;
  - `automatico`: el algoritmo del reloj.

---

## 6. Alternativas evaluadas y descartadas (para la defensa)

| Alternativa | Por qué se descartó |
|---|---|
| **Presión desde Samsung Health Monitor + Health Connect** (plan original) | Ata el proyecto al ecosistema Samsung; exige calibración con brazalete cada 28 días; solo Android/Samsung. |
| **Leer o calcular la presión desde la app propia en el reloj** | Técnicamente imposible: Samsung no expone la presión a terceros. El acceso a señales crudas (PPG) requiere el **Samsung Privileged Health SDK**, que exige aprobación de Samsung como partner (no es un permiso que una tesina pueda pedir), y **aun así no entrega presión**, solo PPG. Habría que inventar y validar clínicamente un algoritmo de presión propio, inviable y no defendible. |
| **Otro reloj con estimación de presión** (Huawei, Amazfit) | Cambia la dependencia de Samsung por otra (Huawei Health, Zepp), con la misma calibración y la misma app cerrada en el medio. No gana libertad. |
| **Comprar un tensiómetro BLE ahora** | Innecesario para arrancar: la carga manual con el brazalete existente conserva la señal sin costo. Queda como mejora futura gracias a la fuente agnóstica. |

**Fuentes técnicas:** [Samsung Privileged Health SDK](https://developer.samsung.com/health/privileged/overview.html) · [foro de desarrolladores de Samsung: "How to measure blood pressure"](https://forum.developer.samsung.com/t/how-to-measure-blood-pressure/34614) · [sensores accesibles en Wear OS en el Galaxy Watch](https://developer.samsung.com/sdp/blog/en/2022/05/25/check-which-sensor-you-can-use-in-galaxy-watch-running-wear-os-powered-by-samsung).

---

## 7. Reglas actualizadas el 2026-11-08

> La redacción **vigente** de las reglas 7.5 y 7.7 es la de la sección 13.3 (2026-11-12). La de esta sección queda como historial.

### Regla 7.5 — redacción nueva

> **7.5 — Origen de los signos vitales.** El sistema no estima ni calcula la presión arterial: la presión proviene de una **medición oscilométrica real de un tensiómetro de brazalete**, ingresada por el usuario (carga manual) y almacenada con su procedencia. El pulso y las caídas se obtienen de una app propia en el Galaxy Watch (Wear OS), que lee el acelerómetro y el sensor de pulso con las APIs estándar de Android, **sin depender de Samsung Health Monitor ni de Health Connect**. La entrada de presión es de **fuente agnóstica**: puede automatizarse en el futuro con un tensiómetro Bluetooth que implemente el **perfil estándar de presión de Bluetooth SIG (Blood Pressure Service)**, sin cambiar el resto del sistema. El sistema nunca diagnostica (regla 7.1): solo registra, detecta tendencias y sugiere consultar a un profesional.

### Regla 7.7 — ajuste

> **7.7 — Alcance de plataforma.** Las funciones de **caídas y pulso** requieren el Galaxy Watch con Wear OS (Android). La **presión arterial es independiente de plataforma**: por carga manual funciona en cualquier teléfono, y la futura automatización usa un estándar abierto de Bluetooth, no un ecosistema de fabricante.

---

## 8. Etapas del rediseño (6R)

Las etapas llevan el prefijo **6R** (R de rediseño), porque los commits "Fase 6.0" a "Fase 6.4" ya existen en el historial (ver sección 11). Estilo de los planes anteriores: una etapa = un commit con tests en verde; proponer antes de construir; frenos donde conviene verificar.

- **6R.0 — Modelo de datos.** ✅ Hecha. Vocabulario de `fuente`, `id_origen` y lecturas de solo pulso (sección 5). Tests de migración. Commit: `Fase 6R.0: fuente agnóstica en vital_readings`.
- **6R.1 — Carga manual de presión (app + servicio).** Se divide en dos commits (aprobado el 2026-11-08), como la 6.3a/6.3b:
  - **6R.1a — servidor y contrato.** ✅ Hecha:
    - `POST /salud/lecturas` recibe `{id_origen (UUID), fuente, …}`; `fuente` solo `carga_manual`;
    - la leyenda pasa a "Medición cargada a mano desde un tensiómetro; no reemplaza la consulta médica", y el panel muestra el origen de cada lectura;
    - `@rv/client` suma `RANGOS_LECTURA`, `validarLecturaManual` y `lecturaManualDesdeFormulario`, y el contrato verifica contra el servidor real que los rangos coinciden;
    - los textos de tendencia ya no mencionan el reloj;
    - entre la 6R.1a y la 6R.1b, el código de Health Connect de la app queda **sin uso**: el servidor ya no acepta su contrato y la app lo retira en la 6R.1b.
  - **6R.1b — la app.** ✅ Hecha:
    - **pantalla "Mi presión"**, a la que se entra desde "Cargar mi presión" en "Hoy", en el lugar de la antigua tarjeta del reloj:
      - carga máxima, mínima y pulso opcional;
      - confirma lo que se va a guardar;
      - los mensajes dicen "Revisá el número…" y nunca juzgan el valor;
    - **cola local `lecturas_pendientes`** (migración v5), con las columnas de la sección 12:
      - el `id_origen` se genera una sola vez, con `expo-crypto`, y se reenvía igual en cada reintento;
      - la fila se borra al confirmarse;
    - **Health Connect retirado de la app.** Antes se confirmó que solo lo importaban `hoy.js`, `sync/index.js` y el motor. Se fueron `healthConnect.js`, `lecturas.js`, `ConexionPresion`, `react-native-health-connect` y el permiso `READ_BLOOD_PRESSURE`;
    - el código de la app queda **independiente de plataforma** (regla 7.7), pero falta validarlo en iOS;
    - **hay que recompilar** (está en el checklist 6R.1).
    - **Dependencia nueva: `expo-crypto`** (oficial de Expo), para el UUID de `id_origen`. Usa el generador seguro del sistema y no suma un recompile, porque esta etapa ya lo exige.
      - Alternativas descartadas: `uuid` con el polyfill `react-native-get-random-values` (dos dependencias para lo mismo) y un generador con `Math.random` (no es criptográficamente seguro).
  - Pantalla de carga de sistólica y diastólica en el teléfono.
  - El servicio de salud la cifra (AES-GCM) y la guarda con `fuente = carga_manual`, validando rangos plausibles.
  - El contrato de la API pasa de `hc_record_id` a `id_origen`.
  - Tests.
  - 🚩 **Punto de freno:** con esto, la presión ya alimenta la tendencia de la Fase 7.5.
  - Commit: `Fase 6R.1: carga manual de presión`.
- **6R.2 — App de Wear OS: esqueleto y pulso.** Aprobada (2026-11-08) con estas decisiones:
  - se divide en **6R.2a** (el reloj) y **6R.2b** (el teléfono y el servidor), y la 6R.2b va antes de la 6R.3;
  - pulso **a demanda**, con `MeasureClient` y el botón "Medir mi pulso", en lugar de pasivo. Es minimización de datos: ninguna función consume pulso continuo;
  - un solo permiso, `READ_HEART_RATE`, sin `READ_HEALTH_DATA_IN_BACKGROUND`;
  - **cada medición es una lectura**, sin ventana de agregación;
  - `minSdk` 36 (Wear OS 6), sin la compatibilidad con `BODY_SENSORS`. Ignacio pidió "la mínima donde aplica READ_HEART_RATE": ese permiso es el modelo del sensor desde Wear OS 6 (API 36), no desde Wear OS 5 (API 34), que todavía usa `BODY_SENSORS`;
  - el panel no muestra el pulso todavía, y el checklist verifica la llegada a `vital_readings`.
  - **6R.2a — el reloj.** ✅ Hecha: `apps/watch` (AGP 9.5.1, Gradle 9.9.0, Kotlin 2.4.21, Health Services 1.1.0, play-services-wearable 20.0.1).
    - **Medición:** mediana de 5 muestras confiables, con un límite de 45 s. Si no alcanza, no inventa un valor.
    - **Guardado:** un DataItem por lectura en `/rv/pulso/<id_origen>`. Es el buffer offline, y el borrado desde el teléfono es la confirmación.
    - **Firma:** con la `debug.keystore` del teléfono, y el mismo `applicationId`.
    - **Compilación:** con el JDK 25; el plan B del JDK 21 no hizo falta.
    - **Pruebas:** 17 tests en la JVM. Un botón de pulso de prueba, solo en debug, sirve para el checklist.
    - **Manifest final:** `READ_HEART_RATE` es el único permiso de salud.
  - **6R.2b — el teléfono y el servidor.** ✅ Hecha:
    - **Contrato del DataItem:** un único archivo, `contratos/datalayer/pulso-v1.json`, verificado por los dos lados. `ContratoPulsoTest`, en Kotlin, comprueba lo que produce el reloj, y `pulsoReloj.test.js` comprueba lo que decodifica el teléfono. Si uno cambia sin el otro, falla un test, y se probó alterando el archivo.
    - **Módulo Expo local `apps/mobile/modules/rv-reloj`** (Kotlin): delgado, solo lee y borra DataItem.
    - **Paso "recibir del reloj" en el motor:** corre primero, no necesita internet y confirma solo después de guardar. Una entrega repetida no duplica, un ítem mal formado se descarta y se confirma, y un insert fallido no se confirma.
    - **Servidor:** `reloj_wear_os` entra solo con el pulso, y la presión queda en **NULL SQL real**, verificado en la base. La tendencia ignora esas filas y el panel las excluye del gráfico de presión.
    - **Contrato con el backend real:** el DataItem del contrato llega como solo pulso.
  - Proyecto Wear OS nativo con lectura de pulso y envío al teléfono por la Data Layer.
  - El teléfono lo guarda como lectura de solo pulso (`fuente = reloj_wear_os`).
  - Tests de la Data Layer con evento sintético.
  - Commit: `Fase 6R.2: reloj - pulso`.
- **6R.3 — App de Wear OS: algoritmo de caídas.** 🚩 **Punto de freno y de diseño.** Aprobada (2026-11-09) con estas decisiones:
  - se divide en **6R.3a** (el detector puro) y **6R.3b** (el servicio);
  - **la detección es opcional, con consentimiento explícito.** El texto del consentimiento declara los límites: no es de grado médico, puede perder caídas o dar falsas alarmas, y el botón de ayuda es el respaldo. Se puede apagar en cualquier momento;
  - **cuenta regresiva de 45 s**, documentada como parámetro calibrable;
  - **contadores locales, solo en el reloj y nunca enviados:** detecciones, descartes ("Estoy bien"), "Necesito ayuda" y vencimientos sin respuesta;
  - **50 Hz con lote por hardware.** En el dispositivo hay que verificar que la latencia del lote quede en pocos segundos y que el FIFO no pierda el pico del impacto;
  - **límite declarado:** apunta a caídas duras y pierde los desmayos lentos y los deslizamientos; el botón de ayuda es el respaldo;
  - del reloj **nunca sale el acelerómetro crudo**, solo el evento. "Estoy bien" no envía nada.
  - **6R.3a — el detector.** ✅ Hecho: `apps/watch/.../caidas/DetectorDeCaidas.kt`, Kotlin puro, con `UmbralesCaida` calibrables. Tiene 20 tests sobre series sintéticas a 50 Hz, con la tabla de escenarios en `apps/watch/README.md`. Cada rechazo se verifica contra la fase que lo produce.
  - **6R.3b — el servicio.** ✅ Hecho (detalle en `apps/watch/README.md`):
    - servicio en primer plano de tipo `health`, con `HIGH_SAMPLING_RATE_SENSORS` como requisito previo, que se otorga al instalar;
    - acelerómetro a 50 Hz con lote por hardware de hasta 3 s, y cada muestra con su `event.timestamp`;
    - filtro de muñeca: es lo que separa el reloj suelto de una caída real;
    - consentimiento que declara los límites, cuenta regresiva de 45 s y los 4 contadores locales;
    - DataItem `/rv/caida/<id_origen>` con su contrato `caida-v1.json`, verificado por los dos lados;
    - reactivación al reiniciar el reloj;
    - el único permiso de salud sigue siendo `READ_HEART_RATE`.
    - **En el dispositivo hay que verificar:** la latencia del lote y el FIFO (que no pierda el golpe), la pantalla completa, la reactivación al reiniciar y la batería.
  - Detector de tres fases (caída libre → impacto → inmovilidad), con la confirmación con cuenta regresiva.
  - Buffer offline en el reloj.
  - Emisión de `fall_events` con `origen = automatico`.
  - Tests del algoritmo con series de aceleración sintéticas: caída real, sentarse fuerte y dejar el reloj en la mesa.
  - Commit: `Fase 6R.3: reloj - detección de caídas`.
- **6R.4 — Integración con el flujo existente.** Aprobada (2026-11-09) con el **enfoque B**: el teléfono sube la caída con un **envío nativo** y una **credencial acotada**, sin depender de JavaScript en segundo plano. Se divide en 6R.4a (servidor) y 6R.4b (módulo nativo). Condiciones de Ignacio:
  - el token de caídas se renueva en una **sincronización periódica en segundo plano** (WorkManager, diaria), no solo al abrir la app;
  - el alcance es una **lista blanca** (solo `POST /salud/caidas`), rechazado en todo lo demás, incluidas las lecturas, y se hace cumplir en el gateway **y** en los servicios;
  - **límite declarado:** si el teléfono no sincroniza en 7 días, el token vence y **el aviso remoto de caídas se pausa**. El botón de ayuda y la llamada local siguen funcionando;
  - la notificación del teléfono **no afirma que se avisó al cuidador hasta que el servidor confirma**;
  - WorkManager con trabajo **expedited** en el primer intento, y espera creciente solo en los reintentos;
  - el alcance del token se revisa en la 6R.4a como **compuerta**;
  - **crítico:** los dos caminos de entrega (el trabajo nativo y el respaldo de JS al abrir la app) usan el `detectado_en` del DataItem **tal cual**, nunca la hora de llegada, para que la idempotencia `(user_id, detectado_en)` no se rompa.
  - **6R.4a — servidor.** ✅ Hecha:
    - `POST /auth/token-caidas` emite un JWT con `alcance: "caidas"` que vence a los 7 días, solo para el adulto mayor y con un token normal;
    - `POST /salud/caidas` acepta `origen` (`automatico`), y `fall_events.origen` ya existía, así que no hubo migración;
    - `@rv/client` suma `tokenCaidas` y el `origen` en `registrarCaida`.
    - **Compuerta del alcance:** el criterio es denegar por defecto. Cualquier verificación de JWT rechaza un token con `alcance`, salvo la ruta que lo acepta de forma explícita.

      | Dónde | Cómo se hace cumplir | Verificado por |
      |---|---|---|
      | gateway (HTTP) | `RUTAS_TOKEN_CAIDAS` = {`POST /salud/caidas`}; el resto, `requireAuth` (403) | 16 rutas de todos los servicios, la misma ruta con otro método y 3 variantes de la permitida |
      | gateway (Socket.IO) | `verifyAccessToken` sin alcances | No se conecta |
      | auth, reminders, notifications, voice y reports | `requireAuth` de `@rv/shared`, que deniega por defecto | Test de auth; consulta directa a cada contenedor, salteando el gateway: 403 |
      | health | `usuario_actual` y `requiere_rol` deniegan por defecto; solo `POST /salud/caidas` declara `alcances=("caidas",)` | Test que recorre **todas** las rutas de la app (desde su OpenAPI). Se comprobó que abrir la compuerta a propósito lo hace fallar |
      | prediction | `verificar_token` rechaza cualquier token con `alcance` | Test |
      | Contrato (backend real) | Solo `POST /salud/caidas` responde OK; las lecturas, el perfil, el feed y la renovación, 403 | `contrato.integracion.js` |

    - **Los dos caminos de entrega, con el mismo `detectado_en`:** el servidor los une en **una** caída y avisa al cuidador **una sola vez**. Verificado en health y en el contrato con el backend real.
  - **6R.4b — módulo nativo del teléfono.** ✅ Hecha (detalle y checklist en `apps/mobile/README.md`):
    - **`ServicioEscuchaReloj`** (un `WearableListenerService`): reacciona a `/rv/caida/` con la app cerrada;
    - **`EnvioCaidaWorker`** (WorkManager 2.9.1, la versión que ya trae Expo): expedited en el primer intento, condición de red y espera creciente solo en los reintentos (hasta 15). Sube por HTTP nativo con el token de caídas y el `detectado_en` del DataItem **tal cual**: el decodificador nativo lo conserva como texto, sin reformatear, y un test lo verifica con un ISO no canónico;
    - **aviso local** en un canal de importancia alta, con "Llamar a {acompañante}". **No afirma el aviso hasta que el servidor lo confirma** (`estado = notificado`); un test revisa todos los textos previos;
    - **dependencia declarada, `POST_NOTIFICATIONS`:** se verifica antes de avisar; si está denegado, no aparecen el aviso local ni la llamada, pero la caída igual se sube;
    - **token en el almacenamiento seguro nativo:** **AES-GCM de la plataforma** (`javax.crypto`) **con una clave del Android Keystore** (`AlmacenSeguro`). No hay criptografía propia: solo las primitivas del sistema. No se usa `security-crypto`, que está discontinuado. **Así se describe en la tesina.** Lo lee el trabajo nativo y se **borra al cerrar sesión**, junto con los teléfonos;
    - **renovación diaria del token en segundo plano:** el motor lo renueva en cada sincronización cuando tiene más de un día, y la sincronización corre en segundo plano con `expo-background-task`, sobre WorkManager. Se hace en JavaScript porque pedir el token requiere la sesión normal (el refresh token está en el almacenamiento seguro de JavaScript);
    - **respaldo de JavaScript** al sincronizar, con el mismo `detectado_en`;
    - **tests:** 9 de Kotlin en el módulo (decodificador contra `caida-v1.json`, decisión por cada respuesta del servidor, textos), 12 de Jest (respaldo con el teléfono 3 h después de la caída, renovación, borrado al cerrar sesión) y 2 de contrato con el backend real. El APK compila con el módulo;
    - **en Windows:** hay que compilar siempre desde la misma ruta (`R:`). Mezclar `C:` y `R:` rompe la caché incremental de Kotlin; si pasa, compilar con `-Pkotlin.incremental=false`.
  - Conectar la Data Layer con `caidas_pendientes` (con `origen`, migración local v5) y con la sincronización existente.
  - El endpoint de caídas acepta `origen`.
  - Verificar que `caida_detectada` llega a notificaciones, con un test de extremo a extremo con evento sintético.
  - Retirar el código de Health Connect de la app (`src/salud/healthConnect.js`, `lecturas.js`, la tarjeta `ConexionPresion` y el permiso en `app.config.js`), si no se hizo antes.
  - Commit: `Fase 6R.4: integración salud`.
- **Checklist de dispositivo (no es commit):**
  - calibrar los umbrales de caída en el reloj real;
  - probar el pulso y la carga manual de presión;
  - verificar el buffer offline del reloj, fuera del alcance del teléfono.
  - Entra al requisito de línea base de dispositivo previo a la Fase 9 ([`docs/requisito-fase-9-linea-base-dispositivo.md`](requisito-fase-9-linea-base-dispositivo.md)).

---

## 9. Límites a declarar en la tesina

- **La presión no es de captura automática:** alguien tiene que medir con el brazalete y cargar el número. Es el costo de no depender de un ecosistema cerrado. Para el monitoreo domiciliario de adherencia y tendencias, una o dos tomas manuales por día es la práctica clínica normal.
- **El algoritmo de caídas tiene falsos positivos y falsos negativos,** inherentes a la detección por acelerómetro.
  - La confirmación con cuenta regresiva reduce los falsos positivos.
  - El botón "Necesito ayuda" sigue siempre disponible y cubre los falsos negativos.
  - Los umbrales se validan en dispositivo; no se dan por exactos.
- **Consumo de batería:** el muestreo continuo del acelerómetro consume batería, y la detección continua necesita un servicio en primer plano en el reloj.
  - Mitigación: frecuencia de muestreo moderada y procesamiento eficiente.
  - Es una limitación a medir en el checklist de dispositivo.
- **El reloj sigue siendo Wear OS (Android):** las caídas y el pulso dependen del Galaxy Watch. Solo la presión quedó libre de plataforma.

---

## 10. Instrucción original para Claude Code

> Cambiamos la arquitectura del módulo de salud (Fase 6). Ya no se usa Samsung Health Monitor ni Health Connect. Caídas y pulso vienen de una app propia de Wear OS instalada en el Galaxy Watch 4 (acelerómetro + sensor de pulso por SensorManager estándar, permiso BODY_SENSORS), que envía los eventos al teléfono por la Wearable Data Layer API; el backend existente no cambia. La presión arterial entra por carga manual en el teléfono, con un campo nuevo `fuente` en `vital_readings` (`carga_manual` ahora, `ble_estandar` en el futuro), diseñada como fuente agnóstica. Las reglas 7.5 y 7.7 quedan redactadas como en este documento. Proponé el enfoque de la etapa 6.0 y esperá confirmación antes de escribir código, como siempre.

Al implementar la 6R.0 se precisó lo siguiente (detalle en las secciones 4, 5 y 8):
- `fuente` ya existía, así que se amplió su vocabulario en lugar de agregarla;
- `hc_record_id` pasó a `id_origen`;
- el pulso entra sin presión;
- el backend necesita ajustes acotados para las caídas automáticas.

---

## 11. Commits de la Fase 6 original que afecta el rediseño 6R

Revisado contra el historial de git. **Solo la 6.3b queda reemplazada por completo**; el resto se conserva o se ajusta.

| Commit | Etapa original | Qué pasa con el rediseño 6R |
| --- | --- | --- |
| `cf41bd2` | 6.0: base del servicio health (JWT, errores, bus, cifrado AES-GCM) | **Se conserva** sin cambios |
| `8d6846a` | 6.1: esquema health aislado | **Se modifica** en la 6R.0: vocabulario de `fuente`, `hc_record_id` → `id_origen` y presión nullable |
| `fe583b1` | 6.2: endpoints de presión y caídas | **Se conserva**; se ajusta en la 6R.1 (contrato `id_origen`, carga manual) y en la 6R.4 (`origen` de la caída) |
| `7e1691c`, `623e639` | 6.3a: botón de ayuda y cola de caídas offline | **Se conserva**; se suman las caídas automáticas del reloj (6R.4, cola local v5) |
| `6c7ee90` | 6.3b: lecturas de presión desde Health Connect | **Reemplazada** por la carga manual (6R.1) y el pulso del reloj (6R.2); su código se retira en la 6R.4 |
| `4ba7e97` | 6.4: panel de salud | **Se conserva**; se ajusta la leyenda "Estimación del reloj…" para la carga manual (6R.1) |
| `334c020` | Cierre de la Fase 6 | Su estado se actualiza en CLAUDE.md; `scripts/e2e-salud.sh` se adapta en la 6R.1 |

---

## 12. Precisiones para las etapas siguientes (pedidas por Ignacio)

**Decisiones de la 6R.1 (2026-11-08):**
- **Cola local `lecturas_pendientes`** (migración local v5), con estas columnas:
  ```sql
  CREATE TABLE IF NOT EXISTS lecturas_pendientes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    id_origen TEXT NOT NULL UNIQUE,       -- UUID generado una sola vez
    fuente TEXT NOT NULL CHECK (fuente IN ('carga_manual','reloj_wear_os')),
    sistolica INTEGER, diastolica INTEGER, frecuencia_cardiaca INTEGER,
    medido_en TEXT NOT NULL,
    sincronizado INTEGER NOT NULL DEFAULT 0,
    intentos_sync INTEGER NOT NULL DEFAULT 0,
    ultimo_error TEXT,
    creado_en TEXT NOT NULL,
    CHECK ((sistolica IS NOT NULL AND diastolica IS NOT NULL) OR frecuencia_cardiaca IS NOT NULL)
  );
  ```
- **Privacidad en el teléfono:** la fila se **borra apenas el servidor confirma**. Mientras espera la red queda sin cifrar en el SQLite de la app. Se declara como límite, con este encuadre: Android cifra en reposo el almacenamiento privado de la app. No se usa SQLCipher.
- **Carga desde el panel:** diferida, fuera de la 6R.1.
- **Retiro de Health Connect** en la 6R.1b, confirmando antes que nada más importe `healthConnect.js`; el recompile entra al checklist.
- **Mensajes de validación** en estilo "revisá el número", nunca "valor anormal" (regla 7.1); un test lo verifica.
- **La hora de la medición es la del momento de guardar.** Queda como límite declarado (aprobado).
- **Tarea del piloto `cargar_presion`** (aprobada; el piloto todavía no corrió). Empieza al abrir "Mi presión" y termina al aceptar la confirmación y guardar. Hay éxito si se guardó sin usar "Corregir". Salir sin guardar es un fracaso (abandono), como en `cargar_remedio` (ajuste acordado con Ignacio). Está descripta en `docs/instrumento-piloto.md`.

1. **6R.1:** el UUID de idempotencia (`id_origen`) se genera **una sola vez**, al crear la lectura. Se guarda en la cola offline, y cada reintento reenvía el mismo UUID.
2. **6R.2:** una lectura de solo pulso escribe **NULL SQL real** en `sistolica_enc` y `diastolica_enc`, nunca el cifrado de un valor vacío.
   - El listado (`routers/lecturas.py`) y la tendencia (`trabajos.py`) deben ignorar las filas sin presión o devolverlas con la presión en `null`.
3. **6R.2:** confirmar la versión de Wear OS del Watch 4 para elegir el permiso de pulso:
   - `READ_HEART_RATE`, con los permisos de salud de Wear OS 5 o posterior;
   - o `BODY_SENSORS`, hasta Wear OS 4.

---

## 13. Evolución del 2026-11-12: presión automática por el Samsung Health Data SDK

**Decisión de Ignacio (2026-11-12).** Plan de las etapas en [`docs/fase-6r5-presion-reloj.md`](fase-6r5-presion-reloj.md).

### 13.1 Qué se probó
La carga manual de la 6R.1 resolvía la presión, pero no permitía obtenerla desde los dispositivos. Con una app de prueba descartable, fuera del repositorio, se verificó el camino completo:

| Capa | Qué se verificó | Resultado |
|---|---|---|
| 1. Medición | El Galaxy Watch 4 mide con Samsung Health Monitor, calibrado con brazalete | ✅ |
| 2. Sincronización de Samsung | La medición pasa del reloj a Samsung Health en el teléfono | ✅ casi al instante en el **Galaxy A52 (SM-A525M, Android 13)**; ❌ en el **Galaxy A55** no llegaba |
| 3. Lectura por el SDK | Una app propia la lee con el **Samsung Health Data SDK v1.1.0**, en modo desarrollador de lectura | ✅ 5 mediciones leídas; la de las 14:55 se leyó a las 14:56 |

**La falla del A55 está en la capa 2, no en la 3.** La medición nunca llegó a Samsung Health por un problema de sincronización de Samsung Health Monitor en ese teléfono, antes de que interviniera el SDK. Es una capa distinta de la lectura, y por eso el equipo probado y declarado es el **A52**. El mismo síntoma explica por qué la ruta original (6.3b, con Health Connect) "andaba mal": en el A55 el dato no llegaba a ninguna parte.

**Qué entrega el SDK por cada lectura:**
- sistólica y diastólica en mmHg, y el pulso, opcional;
- `startTime` con su `zoneOffset`;
- un `uid` estable;
- la app de origen `com.samsung.android.shealthmonitor`.

La presión media llega en 0. El dispositivo figura como el teléfono, porque quien escribe el dato es la app de Samsung Health Monitor del teléfono, así que se filtra por la **app de origen** y no por el tipo de dispositivo. Según Ignacio, los valores de brazalete que se cargan al calibrar **no quedan guardados** como mediciones.

### 13.2 Dos fuentes de presión: una base y un agregado
| | Carga manual (6R.1) | Presión automática por SDK (6R.5) |
|---|---|---|
| Rol | **Base garantizada:** la usa todo participante | **Agregado** en los Samsung compatibles |
| Equipo | Cualquier teléfono y un tensiómetro de brazalete | Teléfono Samsung Galaxy con Samsung Health y Galaxy Watch con Samsung Health Monitor |
| Puesta en marcha | Ninguna | Calibración mensual con brazalete, permiso de lectura y modo desarrollador en el piloto (13.4) |
| `fuente` | `carga_manual` | `samsung_health_monitor` |

Las dos entran a `vital_readings` con su procedencia y por el mismo endpoint. El resto del sistema (cifrado, panel, tendencia) no distingue cómo llegó el dato, salvo en la tendencia, que nunca mezcla fuentes (13.5, D2).

### 13.3 Reglas vigentes (reemplazan las de la sección 7)

> **7.5 — Origen de los signos vitales.** El sistema no calcula ni estima la presión arterial por su cuenta. La presión tiene **dos fuentes, siempre almacenadas con su procedencia**:
> (a) la **carga manual** de una medición oscilométrica de un tensiómetro de brazalete, que es la **base garantizada**: funciona en cualquier teléfono y sin puesta en marcha;
> (b) la **presión automática**, como agregado en los Samsung compatibles: la medición del Galaxy Watch con Samsung Health Monitor, calibrada por el usuario con un brazalete cada 4 semanas y leída desde Samsung Health con el Samsung Health Data SDK.
> **La app no es un dispositivo médico.** Lee y muestra un valor producido por una función regulada de Samsung, pero no lo interpreta ni diagnostica (regla 7.1): solo registra, detecta tendencias y sugiere consultar a un profesional.
> El pulso y las caídas se obtienen de la app propia en el Galaxy Watch (Wear OS), con las APIs estándar de Android. La entrada de presión sigue siendo de **fuente agnóstica**: puede sumarse en el futuro un tensiómetro Bluetooth que implemente el perfil estándar de presión de Bluetooth SIG, sin cambiar el resto del sistema.

> **7.7 — Alcance de plataforma.** Las funciones de **caídas y pulso** requieren el Galaxy Watch con Wear OS (Android). La **carga manual de presión** funciona en cualquier teléfono. La **presión automática** requiere un teléfono Samsung Galaxy con Samsung Health y un Galaxy Watch compatible con Samsung Health Monitor.

### 13.4 El SDK escala: piloto y producción
No es un recurso de un solo teléfono, sino un camino que escala:
- **Piloto y pruebas: modo desarrollador por dispositivo.** Se activa en Samsung Health de cada teléfono, sin registrar dispositivos con Samsung:
  1. Ajustes → Acerca de Samsung Health;
  2. tocar la versión unas 10 veces;
  3. Developer Mode (Samsung Health Data SDK) → "Developer Mode for Data Read".

  Solo habilita la **lectura**. Para escribir hace falta un código de acceso de socio, que este proyecto no usa.
- **Producción: asociación de socio de Samsung.** Registra **una sola vez** el nombre de paquete y la firma SHA-256 de la app. Con eso, la lectura funciona en cualquier dispositivo, sin modo desarrollador.

### 13.5 Decisiones de la 6R.5 (acordadas el 2026-11-12)
| # | Decisión |
|---|---|
| D1 | Valor nuevo de `fuente`: `samsung_health_monitor` (nombra a quien produce el dato; el SDK es solo el camino de lectura) |
| D2 | **La tendencia usa una serie continua de una sola fuente:** la de la lectura más reciente, hacia atrás hasta la primera lectura de otra fuente. Nunca mezcla métodos de medición, así un cambio de fuente no genera una tendencia falsa |
| D3 | `minSdk` de la app pasa de 26 a 29 (Android 10), porque lo exige el SDK |
| D4 | El `.aar` del SDK queda **fuera del repositorio** (ignorado por git, con instrucciones de descarga) hasta revisar su licencia |
| D5 | Se lee Samsung Health al abrir la app, al volver de Samsung Health Monitor y en la sincronización de segundo plano, releyendo una ventana de 7 días desde la última marca |
| D6 | Pasa por la cola local `lecturas_pendientes`, con `id_origen` = el **`uid` estable de Samsung Health** para no duplicar. **Corrección:** el CHECK local de `fuente` solo admite `carga_manual` y `reloj_wear_os`, así que hace falta una **migración local v6** que solo amplía ese vocabulario (las columnas no cambian) |
| D7 | Las columnas de la tabla de controles de presión (6R.6) las define Ignacio |
| D8 | El recordatorio de medición no escala al acompañante en esta etapa |
| D9 | La guía de preparación va solo en el teléfono en esta etapa |
| — | **Pantalla propia (ajuste de la 6R.5b):** "Presión con el reloj" es una pantalla aparte, a la que se entra desde "Hoy", y no una tarjeta dentro de "Mi presión". "Mi presión" es la tarea instrumentada `cargar_presion` del piloto, y medir con el reloj desde ahí contaría como un abandono de la carga manual |
| — | **Sin botón para abrir Samsung Health Monitor (ajuste de la 6R.5b):** Android no permite abrir una app del reloj desde el teléfono si esa app no lo prevé. La pantalla explica los 3 pasos en el reloj y ofrece "Ya me medí" |
| — | **Tiempo:** el filtro del SDK trabaja con hora local. La conversión entre hora local e instante usa el `zoneOffset` de cada lectura. Los horarios del recordatorio (6R.6) usan la zona horaria del usuario que guarda `auth` |

### 13.6 Límites que se declaran
- **Modo desarrollador en el piloto:** es una función de prueba de Samsung, que se activa en cada teléfono durante la puesta en marcha supervisada. La distribución a usuarios finales requiere la asociación de socio y queda como **trabajo futuro**.
- **Dependencia abierta del camino de producción:** la documentación de Samsung no confirma que la lectura de presión arterial esté entre los tipos que habilita la asociación. En modo desarrollador ya está verificado que se lee; para producción hay que confirmarlo con Samsung.
- **Calibración mensual** con un brazalete para la presión automática.
- **Ecosistema Samsung** para la presión automática. Por eso la carga manual es la base de todo participante.
- **Equipo probado:** Galaxy A52 (Android 13). En el A55 falló la sincronización de Samsung (capa 2), no el SDK.

### 13.7 Qué cambia respecto de las secciones anteriores
- **Sección 2:** la presión deja de ser solo carga manual; la carga manual pasa a ser la base y el SDK el agregado.
- **Sección 6:** la fila "Leer o calcular la presión desde la app propia en el reloj" sigue valiendo: la app **no** lee la presión del reloj ni la calcula. La lee desde Samsung Health en el teléfono, ya producida por Samsung Health Monitor.
- **Sección 9:** el primer límite ("la presión no es de captura automática") vale para la base, no para el agregado.
- **Sin cambios:** Health Connect sigue retirado; las caídas y el pulso (6R.2 a 6R.4) no cambian.

### 13.8 Respaldo del consenso local: registro sí, evaluación no (2026-11-14)
Al verificar la fuente de la guía de preparación de la 6R.6 se leyó el texto original del consenso argentino vigente. Precisa el rol del reloj, sin cambiar la decisión de §13.2 (la carga manual es la base y el reloj el agregado).

**Qué dice el consenso** (Consenso Argentino de Hipertensión Arterial 2025, FAC-SAHA-SAC; Aquieri A, Rodríguez P, Vissani S y cols., *Rev Argent Cardiol* 2025; 93 (Supl. 10): 1-70, DOI 10.7775/rac.es.v93.s10, que es la forma de cita que indica el propio documento. Es la única edición que se cita desde el 2026-11-18; antes se citaba la de la FAC, *Rev Fed Arg Cardiol* 2025; 54 (Supl. 6). Verificado contra el PDF de la SAC: la Tabla 3, el protocolo del monitoreo domiciliario, está en la p. 7, y la frase sobre los dispositivos sin brazalete en la p. 8):
- **Equipo recomendado:** el "tensiómetro automático oscilométrico validado (stridebp.org), de brazo, con brazalete adecuado" (p. 11).
- **Medición domiciliaria (Tabla 3):** equipos validados y brazalete adecuado; al menos 3 días, idealmente 7, con 2 mediciones a la mañana y 2 a la tarde, separadas por 1 a 2 minutos.
- **Medición sin brazalete (p. 10):** la de relojes y smartphones es "muy prometedora", pero "no existe aún un estándar internacionalmente aceptado para determinar la exactitud de las mediciones (...) las tecnologías de medición de la PA sin brazalete no deberían usarse para la evaluación o el manejo de la HTA en la práctica clínica".
- **Antecedentes:** el consenso de 2018 (SAC-FAC-SAHA, *Rev Argent Cardiol* 2018; 86 Supl. 2) y las Guías de la SAHA ya decían que no se recomiendan los equipos de muñeca ni de dedo.

**Decisiones de Ignacio:**
| # | Decisión |
|---|---|
| C1 | **La alerta de tendencia se calcula solo con fuentes con brazalete** (`carga_manual` y, a futuro, `ble_estandar`). La presión del reloj nunca la dispara. Se descarta antes de armar la serie continua (D2), así no corta la serie del tensiómetro. Implementado en `services/health/app/tendencia.py`, con tests |
| C2 | **El reloj sigue siendo una opción de primera en la guía**, sin pasar a segunda opción. En cambio, sus lecturas llevan un **aviso permanente suave**: "Medición aproximada del reloj; para mayor precisión usá un tensiómetro de brazo". El tensiómetro de brazo se presenta como la medición de referencia y la de mayor precisión, no como un paso obligatorio previo. Además, hay un **aviso de verificación por valor**, solo sobre la calidad del dato (detalle en `docs/fase-6r5-presion-reloj.md`, 6R.6b) |
| C3 | Esta cita y el criterio **"registro sí, evaluación no"** quedan en la regla 7.5 de CLAUDE.md |

**Cómo se defiende:** la app no evalúa ni maneja la hipertensión (regla 7.1). Con el reloj solo registra y muestra, y declara que la medición es aproximada. La única función que se parece a una evaluación, la alerta de tendencia, usa solo mediciones con brazalete, como pide el consenso. **La referencia es siempre el tensiómetro de brazo**, nunca el de muñeca.

## 14. Evolución del 2026-11-18: ubicación del teléfono para el cuidador (Fase 6U)
Ignacio pidió que el acompañante pueda saber dónde está la persona en dos casos:
- junto a una caída;
- a pedido, cuando no responde (por ejemplo, ante remedios sin confirmar).

El plan completo, con las decisiones U1 a U7 y la política de revocación, está en [`docs/fase-6u-ubicacion.md`](fase-6u-ubicacion.md).

**Qué cambia respecto de la Fase 6 original** (`docs/fase-6-salud.md`):
- **La app pasa a usar la ubicación en segundo plano.** Hasta ahora era "nunca en segundo plano" y solo el botón de ayuda, en primer plano. El cambio está acotado:
  - solo con el permiso "Puede ver mi ubicación", dado por acompañante, con la procedencia registrada (quién consintió y cuándo);
  - solo para responder un pedido o una caída, y para actualizar la última posición al sincronizar mientras exista ese permiso.
- **La caída del reloj gana ubicación:** `health` pide la posición al teléfono después de registrarla. **El aviso al acompañante no la espera.**
- **Se suma un push solo de datos con prioridad alta,** para despertar al teléfono.

**Qué no cambia:**
- la ubicación **nunca viaja por el bus**: solo identificadores;
- se guarda cifrada en `health`;
- en el panel, el mapa se abre solo con un clic explícito;
- la tendencia de presión no lleva ubicación (regla 7.1: no es una emergencia).

**Política de revocación, con la autonomía primero:**
- la persona siempre puede revocar su consentimiento;
- se asume el trade-off de que la función la puede desactivar quien busca proteger;
- la variante "apoyo protegido" queda como configuración de despliegue y trabajo futuro (`docs/fase-6u-ubicacion.md` §4).
