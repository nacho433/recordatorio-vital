# CLAUDE.md — Contexto del proyecto Recordatorio Vital

Este archivo es la carta de proyecto para que Claude colabore en el desarrollo. Claude Code lo lee automáticamente. Contiene todo lo necesario para trabajar de forma coherente con el anteproyecto de tesina que da origen a este sistema.

---

## 1. Visión general

"Recordatorio Vital" es una aplicación de asistencia diaria para adultos mayores. Su propósito es mejorar la adherencia terapéutica y la seguridad en el hogar, preservando la autonomía de la persona y dando tranquilidad al cuidador mediante información objetiva.

El sistema:

1. Recuerda la toma de medicamentos y las citas médicas y estudios.
2. Permite confirmar por voz o con un toque.
3. Aprende patrones de comportamiento para anticipar olvidos y alertar de forma proactiva.
4. Monitorea presión arterial y detecta caídas con un wearable.
5. Mantiene informado al cuidador con un panel web en tiempo real.
6. Adapta la interfaz a las capacidades de cada persona y ofrece un asistente conversacional que la guía.

Es una tesina desarrollada por una sola persona, por lo que las decisiones deben equilibrar ambición técnica con viabilidad real.

## 2. Glosario del dominio

- **Adulto mayor:** usuario principal, quien toma la medicación y usa el wearable.
- **Cuidador:** familiar o persona cercana que acompaña; usa el panel web.
- **Adherencia:** grado en que la persona sigue correctamente su régimen de medicación.
- **Recordatorio (reminder_instance):** ocurrencia concreta que debe notificarse (una toma o un evento de salud).
- **Evento de salud agendado:** cita médica, estudio o análisis (evento único con fecha).
- **Alerta proactiva:** aviso anticipado (30-90 min) generado por el modelo de adherencia.
- **Alerta de tendencia:** aviso preventivo generado por el análisis de presión arterial.

## 3. Arquitectura

Microservicios sobre una única instancia de PostgreSQL con un esquema por servicio. Los clientes (app móvil y panel web) acceden por un **API Gateway** que centraliza autenticación y ruteo.

Mecanismos de comunicación:

- **Sincrónico (REST vía gateway):** cuando el cliente necesita respuesta inmediata.
- **Asincrónico (bus de eventos):** para desacoplar y aislar fallos (ver catálogo de eventos).
- **Tiempo real (WebSockets/Socket.IO):** para actualizar el panel del cuidador al instante.

El motor de accesibilidad corre en el cliente. El asistente conversacional llama a la API de Claude a través de un proxy en el backend, de modo que la credencial nunca esté en el dispositivo.

## 4. Inventario de servicios

| Servicio | Tecnología | Puerto | Responsabilidad |
|---|---|---|---|
| gateway | Node/Express | 3000 | Entrada única, verificación de JWT, ruteo, control de acceso |
| auth | Node/Express | 3001 | Usuarios, roles, relaciones cuidador–adulto mayor, sesiones, perfiles de accesibilidad |
| reminders | Node/Express | 3002 | Medicamentos, horarios, citas y estudios; generación de recordatorios; confirmaciones |
| notifications | Node/Express | 3003 | Push/SMS/voz, log de envíos, escalamiento de alertas |
| voice | Node/Express | 3004 | Integración Speech-to-Text / Text-to-Speech |
| reports | Node/Express | 3005 | Agregación de métricas para el panel (sin tablas propias) |
| prediction | Python/FastAPI | 8001 | IA de adherencia: entrenamiento, inferencia, alertas proactivas |
| health | Python/FastAPI | 8002 | Ingesta de presión y caídas; IA de tendencia de presión; esquema aislado |

## 5. Modelo de datos (referencia)

Convenciones: claves primarias UUID; claves foráneas reales **solo dentro de un mismo esquema**; entre servicios se referencia por `user_id` sin cruzar la frontera. Las tablas de serie temporal se particionan por fecha y se indexan por usuario y marca temporal.

- **auth:** `users`, `caregiver_relationships`, `accessibility_profiles`, `auth_sessions`.
- **reminders:** `medications`, `medication_schedules`, `appointments`, `reminder_instances` (serie temporal; feed unificado y base de adherencia).
- **notifications:** `device_tokens`, `notification_log` (serie temporal), `escalation_rules`.
- **prediction:** `adherence_features`, `risk_predictions` (serie temporal), `model_registry`.
- **health (aislado y cifrado):** `vital_readings` (serie temporal), `fall_events`, `health_alerts`.
- **voice:** `voice_interactions` (opcional). Las confirmaciones por voz se reflejan en `reminder_instances.canal_confirmacion`.

El detalle de columnas está en el documento de modelo de datos del proyecto. Al crear migraciones, respetá esos nombres y tipos.

## 6. Catálogo de eventos del bus

Definidos en `packages/shared/src/events.js`:

- `reminders.toma_confirmada`, `reminders.toma_omitida`, `reminders.cita_proxima`
- `prediction.riesgo_adherencia`
- `health.tendencia_pa_riesgo`, `health.caida_detectada`
- `notifications.enviada`

Ejemplos de flujo: al confirmarse una toma, `reminders` publica `toma_confirmada` y `prediction` la consume para actualizar su análisis; cuando `health` detecta una caída, publica `caida_detectada` y `notifications` reacciona con máxima prioridad.

## 7. Reglas y restricciones que no se negocian

Estas reglas provienen del anteproyecto y de su defensa. Si alguna tarea las contradice, avisá antes de implementar.

1. **El sistema nunca diagnostica.** No sugiere dosis, no interpreta clínicamente, no decide cuándo ver al médico. La IA de presión solo detecta tendencias y sugiere consultar a un profesional. El asistente redirige cualquier consulta médica al médico o al cuidador.
2. **Los recordatorios funcionan offline.** Se programan como notificaciones locales en el dispositivo; nunca dependen de la conexión. Solo las funciones colaborativas y de análisis requieren internet.
3. **Referencias entre servicios por ID, no por clave foránea que cruce esquemas.** La consistencia se resuelve por el bus de eventos.
4. **Los datos de salud están aislados y cifrados** en su propio esquema, con acceso restringido y superficie mínima.
5. **Origen de los signos vitales** (redacción del 2026-11-12, ver `docs/decision-fase6.md` §13). El sistema no calcula ni estima la presión arterial por su cuenta. La presión tiene **dos fuentes, siempre almacenadas con su procedencia**:
   - (a) la **carga manual** de una medición oscilométrica de un tensiómetro de brazalete, que es la **base garantizada**: funciona en cualquier teléfono y sin puesta en marcha;
   - (b) la **presión automática**, como agregado en los Samsung compatibles: la medición del Galaxy Watch con Samsung Health Monitor, calibrada por el usuario con un brazalete cada 4 semanas y leída desde Samsung Health con el Samsung Health Data SDK.

   **La app no es un dispositivo médico.** Lee y muestra un valor producido por una función regulada de Samsung, pero no lo interpreta ni diagnostica (regla 7.1): solo registra, detecta tendencias y sugiere consultar a un profesional.

   **Registro sí, evaluación no, para la presión sin brazalete** (2026-11-14, `docs/decision-fase6.md` §13.8). El Consenso Argentino de Hipertensión Arterial 2025 (FAC-SAHA-SAC) indica que las tecnologías sin brazalete "no deberían usarse para la evaluación o el manejo de la HTA en la práctica clínica". Por eso:
   - la presión del reloj se registra y se muestra, con el aviso permanente "Medición aproximada del reloj; para mayor precisión usá un tensiómetro de brazo";
   - **nunca dispara la alerta de tendencia**, que se calcula solo con fuentes con brazalete;
   - la medición de referencia es el tensiómetro **de brazo** validado, nunca el de muñeca. El pulso y las caídas se obtienen de la app propia en el Galaxy Watch (Wear OS), con las APIs estándar de Android. La entrada de presión sigue siendo de **fuente agnóstica**: puede sumarse en el futuro un tensiómetro Bluetooth que implemente el perfil estándar de presión de Bluetooth SIG, sin cambiar el resto del sistema.
6. **El motor de accesibilidad es por reglas explícitas, no un modelo opaco,** con tres niveles discretos (estandar, asistido, maximo), y nunca reubica elementos ni altera la estructura de la interfaz.
7. **Alcance de plataforma.** Las funciones de **caídas y pulso** requieren el Galaxy Watch con Wear OS (Android). La **carga manual de presión** funciona en cualquier teléfono. La **presión automática** requiere un teléfono Samsung Galaxy con Samsung Health y un Galaxy Watch compatible con Samsung Health Monitor.
8. **Datos sintéticos para entrenar:** el modelo de adherencia se entrena con escenarios sintéticos (prueba de concepto), no con datos reales, dado el tamaño de muestra.

## 8. Convenciones de código

- **Estructura por servicio Node:** `src/index.js` (bootstrap), `src/routes/`, `src/controllers/`, `src/services/` (lógica), `src/data/` (acceso a datos y migraciones), `src/events/` (publicación/suscripción).
- **Servicios Python:** `app/main.py` (FastAPI), `app/routers/`, `app/models/`, `app/ml/` (entrenamiento e inferencia).
- **Validación:** validar la entrada en cada endpoint. **Autenticación:** JWT verificada en el gateway y reverificada por servicio.
- **Errores:** respuestas de error consistentes (código, mensaje); nunca exponer detalles internos ni datos sensibles.
- **Tests:** cada servicio con sus pruebas; una funcionalidad no está terminada sin tests.
- **Nombres:** tablas y columnas en español según el modelo de datos; código y variables en inglés o español, pero consistente por servicio.
- **Commits:** mensajes claros que referencien la fase o funcionalidad.
- **Secretos:** siempre en variables de entorno, nunca en el repositorio. La clave de la API de Claude vive solo en el backend.

## 9. Seguridad y privacidad

- Cifrado de datos sensibles, con tratamiento reforzado del esquema `health`.
- Control de acceso por rol (adulto_mayor, cuidador, admin) y permisos diferenciados en las relaciones de cuidado.
- Minimizar la retención de datos del asistente conversacional; si se registran conversaciones, tratarlas como datos sensibles.
- Consentimiento informado y anonimización según las consideraciones éticas de la tesina (fuente: [`docs/consideraciones-eticas.md`](docs/consideraciones-eticas.md)).
- **Ubicación del teléfono** (Fase 6U, `docs/fase-6u-ubicacion.md`):
  - solo con el permiso "Puede ver mi ubicación", dado por acompañante;
  - con la procedencia registrada (`consentimiento_por`, `consentimiento_en`), tomada del JWT;
  - lo activa o lo desactiva la persona o un acompañante con `gestion_completa`, y **la persona siempre puede revocarlo**;
  - cada consulta a pedido le avisa a la persona;
  - se guarda una sola posición por persona, cifrada en `health`;
  - **nunca viaja por el bus**, y en el panel el mapa se abre solo con un clic explícito;
  - **excepción de emergencia explícita:** en una caída o un pedido de ayuda, la ubicación de ese momento se comparte con todos los acompañantes con vínculo activo, aunque no tengan el permiso. La app se lo explica a la persona antes de usar el botón. El opt-out total queda como trabajo futuro.

## 10. Plan de fases

0. **Entorno y fundaciones** (actual): monorepo, docker-compose, convenciones.
1. **Base de datos:** esquemas y migraciones; primero auth y reminders.
2. **Núcleo backend:** gateway, auth, reminders, notifications, bus de eventos.
3. **App móvil base:** auth, lista y confirmación, notificaciones offline, sync.
4. **Panel web:** dashboard, gestión remota, tiempo real, reportes.
5. **Voz:** STT/TTS, confirmación por voz.
6. **Módulo de salud:** Health Connect, ingesta de presión y caídas.
7. **IA:** datos sintéticos, modelo de adherencia, modelo de presión, asistente conversacional.
8. **Motor de accesibilidad:** telemetría, tres niveles, persistencia.
9. **Integración, pruebas y despliegue:** e2e, carga, Cloud Run, Cloud SQL, Firebase.

La IA (fase 7) va después de tener datos fluyendo: el modelo de adherencia necesita `reminder_instances` reales y el de presión necesita `vital_readings`.

## 11. Cómo quiero que colabores

- Trabajemos **fase por fase, en pasos chicos y verificables**. No avances a la fase siguiente sin cerrar la actual.
- **Antes de generar código extenso, proponé el enfoque y esperá mi confirmación.**
- Respetá siempre el modelo de datos y las reglas de la sección 7; si algo las contradice, avisame en vez de improvisar.
- **Explicá las decisiones técnicas de forma breve,** porque tengo que defender este proyecto ante un tribunal.
- Señalá con honestidad los riesgos, los límites y lo que convenga simplificar para un desarrollador único.
- Cuando propongas una dependencia nueva, justificá por qué y qué alternativa hay.

## 12. Definición de "terminado"

Una funcionalidad está terminada cuando: cumple su objetivo, tiene validación de entrada y manejo de errores, tiene tests que pasan, respeta el modelo de datos y las reglas del proyecto, no expone secretos, y quedó documentada de forma mínima (endpoint o comportamiento).

## 13. Estado actual

**Fases 0, 1 y 2 completas.** Núcleo backend funcionando de punta a punta: gateway (JWT, control de acceso, proxy), auth, reminders (generación de recordatorios, feed, confirmación, jobs), notifications (escalamiento, push stub) y bus sobre Redis Streams. Cada servicio documenta sus endpoints en su `README.md`.

- Migraciones: las aplica el job `migrate` del compose (`db/migrate.sh`).
- Tests: `npm test` en la raíz (requiere Postgres y Redis del compose; usa la base `recordatorio_vital_test`).
- Pruebas e2e (con el entorno levantado): `bash scripts/e2e-fase2.sh` (Fase 2), `bash scripts/e2e-salud.sh` (Fase 6) y `bash scripts/e2e-ia.sh` (Fase 7).

**Fase 3 completa en código, pendiente de prueba en dispositivos.** App móvil en `apps/mobile` (Expo SDK 57, JavaScript, Expo Router), fuera de los workspaces de npm:
- sesión offline-first;
- SQLite local (`feed_cache`, `confirmaciones_pendientes`, `sync_meta`);
- motor de sync con alarmas locales y acción "Ya la tomé";
- push FCM (`PUSH_PROVIDER=fcm` en notifications);
- vista del cuidador.

Tests de la app: `npm test` y `npm run test:contrato` (contra el backend real). El entorno usa Node 22 LTS, tanto local como en las imágenes Docker.

**Evolución de la Fase 3: alarma nativa (aprobada el 2026-11-23, en la línea base del A52).** Las tomas llegaban como notificación (suena una vez); ahora las tomas y los controles de presión suenan como **alarma**: módulo `modules/rv-alarmas` (Kotlin) con `setAlarmClock`, pantalla completa sobre el bloqueo, sonido de alarma en bucle, reintentos (2 min sonando, de nuevo a los 10 min, hasta 3 veces), "Avisame en 10 minutos", reprogramación al reiniciar y "Ya la tomé" guardado en el teléfono y recogido por el motor. Las citas siguen como notificación y suman un aviso 30 min antes. Plan en [`docs/fase-3-alarma-nativa.md`](docs/fase-3-alarma-nativa.md); checklist en `apps/mobile/README.md`.

**Pendiente de la Fase 3 (decisión del 2026-10-13):** correr en un teléfono Android físico el checklist manual de `apps/mobile/README.md`. Se avanzó a la Fase 4 sin hacerlo porque no había dispositivo disponible. La fase se considera cerrada recién cuando ese checklist pase. Lo que queda por validar es propio del dispositivo: alarmas a horario, permisos, acción desde la notificación, reinicio y push real. La lógica y el contrato con el backend ya están cubiertos por tests.

**Fase 4 completa en código.** Panel web del cuidador en `apps/web` (React + Vite):
- dashboard;
- detalle de cada persona;
- gestión remota con permisos;
- editor de reglas de escalamiento sobre la tabla de la Fase 2.5, sin migración;
- tiempo real con Socket.IO en el gateway;
- reportes de adherencia (`reports` sin tablas, con datos de reminders).

La lógica de cliente (API, sesión, contexto de React, validaciones, formularios) vive en `packages/client` (`@rv/client`) y la comparten la app y el panel.

Pruebas:
- `npm test` en la raíz;
- `npm run test:contrato` en `apps/mobile` (contra el backend real);
- `node scripts/e2e-tiempo-real.mjs` (y, desde la 6U.6, `node scripts/e2e-ubicacion.mjs`; conviene reconstruir los servicios tocados antes de correrlas);
- checklist manual en `apps/web/README.md`.

**Fase 5 (voz) completa en código, pendiente de prueba en dispositivo.** Plan aprobado:
- reconocimiento en el teléfono (`expo-speech-recognition`) y texto a voz (`expo-speech`);
- interpretación por reglas;
- `voice.voice_interactions` solo con metadatos;
- cola local `interacciones_voz_pendientes`.

Las columnas de las dos tablas las definió Ignacio y están en el plan de la fase.
- Hecho:
  - 5.0 (módulos y permiso de micrófono);
  - 5.1 (intérprete `interpretarRespuesta` en `@rv/client`);
  - 5.2 (conversación de voz en `apps/mobile/src/voz/`, pantalla `/voz/[instanciaId]`, acción "Responder con la voz" en la notificación; confirma con `canal = 'voz'`, verificado contra el backend real);
  - 5.3 (servicio voice con `voice.voice_interactions`, endpoints de registro y resumen, ruta `/voice` en el gateway; cola local `interacciones_voz_pendientes` como migración local v2, subida por el motor de sync después de las confirmaciones);
  - 5.4 (conteo por canal desde `reminder_instances.canal_confirmacion`, sin migración: "Tomada (por voz)" en el panel y "Confirmadas por voz: X de Y" en el reporte).

**Pendiente en dispositivo:** los checklists de las fases 3 y 5 en `apps/mobile/README.md`. La voz requiere Android 13+ y recompilar la app.

**Fase 6 (salud): rediseño 6R en curso (decisión del 2026-11-08).** La ruta Samsung Health Monitor + Health Connect quedó reemplazada: la presión entra por **carga manual** (fuente agnóstica) y el pulso y las caídas vienen de una **app propia de Wear OS** en el Galaxy Watch 4. La decisión, las etapas 6R.0 a 6R.4 y qué commits de la Fase 6 original afecta están en [`docs/decision-fase6.md`](docs/decision-fase6.md), que manda sobre lo que sigue en esta sección. Lo demás de la Fase 6 original (servicio health, cifrado, botón de ayuda, panel) se conserva. El plan original está en [`docs/fase-6-salud.md`](docs/fase-6-salud.md). Es la **fuente de verdad** de las tablas `vital_readings`, `fall_events` y `health_alerts`, del criterio de cifrado y de la tabla local `caidas_pendientes`: se usan esas columnas y ese criterio, sin inventar otras.

- Hecho: 6.0 (base del servicio `health`: JWT reverificado, errores uniformes, bus compatible con el Node, cifrado AES-256-GCM con versión de clave y contexto autenticado). Tests con `npm run test:health` (dentro de Docker; no hace falta Python local).

- Hecho: 6.1 (migración del esquema `health` idéntica al plan, verificada sentencia por sentencia; usuario de base `health` con acceso solo a su esquema, creado por el job `migrate` con `HEALTH_DB_PASSWORD`).

- Hecho: 6.2 (endpoints `/salud` en health y ruta en el gateway con control de acceso por vínculo: ingesta de lecturas idempotente por `hc_record_id`, lectura descifrada con leyenda "no reemplaza un tensiómetro", caída idempotente por `(user_id, detectado_en)` que publica `health.caida_detectada` sin la ubicación; si el bus falla responde 503 y el reintento avisa; endpoints en `@rv/client`; el test de contrato verifica que la caída llega a `notification_log` del cuidador).

- La 6.3 se partió en dos commits (ajustes aprobados en el plan): 6.3a (botón de ayuda) y 6.3b (Health Connect). Decisiones de privacidad: solo `READ_BLOOD_PRESSURE`, sin `READ_HEALTH_DATA_IN_BACKGROUND` ni `READ_HEART_RATE`.

- Hecho: 6.3a (botón "Necesito ayuda" en "Hoy" con confirmación por segundo toque que se cancela sola a los 10 s; cola local `caidas_pendientes` como migración v3, con prioridad máxima en el motor; envío inmediato y, si falla, "Llamar a …" por teléfono; auth devuelve el teléfono del otro participante solo en vínculos activos, sin migración; ubicación opcional con `expo-location`, permiso pedido solo en la explicación inicial y tope de 3 s; checklist de dispositivo en `apps/mobile/README.md`).

- Decisiones al cerrar la 6.3a (en el plan):
  - el botón de ayuda queda solo en Android por el alcance del piloto; habilitarlo en iOS es trabajo futuro (una línea en `src/salud/plataforma.js`);
  - la integración con servicios de emergencia queda fuera de alcance.

- **Reemplazada por el rediseño 6R:** 6.3b (lecturas de presión desde Health Connect con `react-native-health-connect` 4.1.3, que registra solo el delegado de permisos, sin tocar `MainActivity`):
  - un solo permiso, `READ_BLOOD_PRESSURE`, con `minSdkVersion 26`;
  - solo origen Samsung Health, validadas en la app con las reglas del servidor;
  - lectura incremental: 30 días la primera vez, después se relee una ventana de 7 días y se envía solo lo agregado desde la marca, así entran las mediciones que llegan tarde;
  - solo con la app abierta: la tarea de fondo saltea Health Connect;
  - tarjeta "Conectar la presión del reloj" en "Hoy";
  - checklist con el reloj en `apps/mobile/README.md`.

**Pendiente en dispositivo:** los checklists de las fases 6.3a (botón de ayuda) y 6.3b (reloj) en `apps/mobile/README.md`.

- Hecho: 6.4, página "Salud" del panel (`personas/:id/salud`, con carga diferida):
  - gráfico de presión de 30 días: dos líneas en un solo eje, sin umbrales, con la leyenda fija de no reemplazo, tooltip y tabla; paleta validada por script;
  - pedidos de ayuda con estado en texto y "Marcar como atendida" con `gestion_completa`, actualizados en vivo;
  - ubicación como enlace a OpenStreetMap en pestaña nueva, que solo se envía por clic explícito del cuidador;
  - alertas de salud;
  - checklist en `apps/web/README.md`.

- Cierre (2026-10-16): `bash scripts/e2e-salud.sh` recorre la fase de punta a punta por el gateway y verifica cada paso:
  - ingesta idempotente;
  - base ilegible sin la clave;
  - el rol `health` rechazado en `auth`;
  - lectura descifrada solo con vínculo;
  - pedido de ayuda idempotente, con la ubicación cifrada y fuera del bus;
  - un único aviso al cuidador;
  - caída resuelta.

- Hecho: 6R.0, modelo de datos del rediseño (migración `1700000000010_health_fuente.sql`):
  - `fuente` admite `carga_manual`, `ble_estandar`, `reloj_wear_os` y `health_connect_samsung` (histórico);
  - `hc_record_id` pasó a `id_origen`, conservando el índice único `(user_id, id_origen, medido_en)`; el campo de la API cambia en la 6R.1;
  - la presión admite NULL para las lecturas de solo pulso, con un CHECK que impide filas vacías;
  - la base de test registra las migraciones aplicadas en `health.pgmigrations`, como el job `migrate`.

- Hecho: 6R.1a, carga manual de presión, servidor y contrato:
  - `POST /salud/lecturas` con `id_origen` (UUID generado una sola vez por el cliente) y `fuente` (solo `carga_manual`);
  - leyenda "Medición cargada a mano desde un tensiómetro; no reemplaza la consulta médica" y origen de cada lectura en el panel;
  - `RANGOS_LECTURA` y `validarLecturaManual` en `@rv/client`, con mensajes "Revisá el número…" (nunca juzgan el valor), y el contrato verifica que coinciden con el servidor;
  - el código de Health Connect de la app queda sin uso hasta que la 6R.1b lo retire.

- Hecho: 6R.1b, carga manual de presión en la app:
  - pantalla "Mi presión", con la máxima, la mínima y el pulso opcional, y la confirmación de lo que se va a guardar; nunca juzga el valor;
  - cola local `lecturas_pendientes` (migración v5), con `id_origen` de `expo-crypto` generado una sola vez; la fila se borra al confirmarse (límite declarado: mientras espera la red queda en claro en el almacenamiento privado de la app, que Android cifra en reposo);
  - Health Connect retirado de la app: `react-native-health-connect`, el permiso `READ_BLOOD_PRESSURE` y su código. Hay que recompilar;
  - el contrato con el motor real verifica que el reintento usa el mismo `id_origen` y no duplica.

- Hecho: 6R.2a, app del reloj (`apps/watch`, Kotlin + Compose for Wear OS, proyecto Gradle propio):
  - pulso **a demanda** ("Medir mi pulso", Health Services `MeasureClient`), con un solo permiso, `READ_HEART_RATE`, y `minSdk` 36 (Wear OS 6);
  - mediana de 5 muestras confiables, un límite de 45 s y nunca un valor inventado;
  - un DataItem por lectura en `/rv/pulso/<id_origen>` (buffer offline);
  - firmada con la `debug.keystore` del teléfono y con el mismo `applicationId`;
  - 17 tests en la JVM (`./gradlew :app:testDebugUnitTest`).

- Hecho: 6R.2b, el pulso del reloj llega al servidor:
  - el contrato del DataItem es un único archivo, `contratos/datalayer/pulso-v1.json`, verificado por los tests de Kotlin y de JavaScript;
  - el módulo Expo local `modules/rv-reloj` lee y borra los DataItem;
  - el motor recibe del reloj antes de todo, sin internet, y confirma solo después de guardar;
  - el servidor acepta `reloj_wear_os` solo con el pulso, con la presión en NULL SQL real; la tendencia lo ignora y el panel no lo muestra todavía.

- Hecho: 6R.3a, detector de caídas (Kotlin puro, `apps/watch/.../caidas/`):
  - tres fases (caída libre < 0,5 g ≥ 100 ms, golpe > 2,5 g en ≤ 1 s, quietud de 1 g ± 0,3 g durante 2 s), con umbrales calibrables;
  - 26 tests sobre escenarios sintéticos a 50 Hz (tabla en `apps/watch/README.md`); para cada "no alerta" se verifica qué fase, o qué fases a la vez, lo rechazan;
  - límite declarado: apunta a caídas duras, pierde desmayos lentos y deslizamientos, y el reloj suelto lo filtra el servicio. Decisiones de la 6R.3b en `docs/decision-fase6.md`.

- Hecho: 6R.3b, servicio de detección de caídas en el reloj:
  - opcional, con un consentimiento que declara los límites;
  - servicio en primer plano de tipo `health`, con el acelerómetro a 50 Hz, lote por hardware y la marca de tiempo propia de cada muestra;
  - filtro de muñeca, que separa el reloj suelto de una caída real;
  - cuenta regresiva de 45 s con "Estoy bien" (no envía nada) y "Necesito ayuda", y 4 contadores locales;
  - solo sale el evento (`/rv/caida/<id_origen>`, contrato `contratos/datalayer/caida-v1.json`, verificado por los dos lados);
  - checklist de caídas en `apps/watch/README.md`.

- Hecho: WakeLock parcial en el reloj durante la cuenta regresiva y el envío (tope de 60 s, con conteo de referencias), para que los 45 s no se demoren con la pantalla apagada.
- Hecho: 6R.4a, servidor de la integración (enfoque B: envío nativo con una credencial acotada):
  - `POST /auth/token-caidas`: JWT con `alcance: "caidas"` y 7 días de vigencia, solo para el adulto mayor;
  - **compuerta de alcance que deniega por defecto:** el token solo vale en `POST /salud/caidas` y se rechaza en todo lo demás (gateway, Socket.IO y cada servicio, incluso consultado directamente);
  - `POST /salud/caidas` acepta `origen = automatico`;
  - los dos caminos de entrega con el mismo `detectado_en` dan una sola caída y un solo aviso;
  - límite declarado: sin sincronizar en 7 días, el aviso remoto se pausa (el botón de ayuda y la llamada local siguen).

- Hecho: 6R.4b, la caída del reloj llega al servidor con la app del teléfono cerrada:
  - `WearableListenerService` + WorkManager expedited, con HTTP nativo y el token de caídas leído del almacenamiento seguro (AES-GCM de la plataforma con clave del Android Keystore), que se borra al cerrar sesión;
  - aviso local con "Llamar a {acompañante}" que no afirma el aviso hasta que el servidor lo confirma;
  - dependencia declarada: sin `POST_NOTIFICATIONS` no hay aviso local, pero la caída igual sube;
  - respaldo de JavaScript con el mismo `detectado_en`, y token renovado a diario en la sincronización de segundo plano.

**Rediseño 6R completo en código.**

**Evolución 6R.5 y 6R.6 (decisión del 2026-11-12), en curso.** Se suma la **presión automática**: Galaxy Watch con Samsung Health Monitor → Samsung Health → **Samsung Health Data SDK** en la app. La carga manual sigue siendo la base garantizada. Decisión, prueba, límites y decisiones D1 a D9 en `docs/decision-fase6.md` §13. Plan de las etapas en [`docs/fase-6r5-presion-reloj.md`](docs/fase-6r5-presion-reloj.md).
- Prueba superada en el **Galaxy A52 (Android 13)**. En el A55 fallaba la sincronización de Samsung, antes del SDK.
- Piloto con el modo desarrollador de lectura en cada teléfono; producción con la asociación de socio de Samsung (trabajo futuro, con la dependencia abierta de confirmar que incluye la presión).
- El `.aar` del SDK queda fuera del repositorio hasta revisar su licencia.
- Etapas:
  - 6R.5a: servidor y contrato;
  - 6R.5b: app con el módulo `rv-samsung-salud` y la migración local v6;
  - 6R.6a y 6R.6b: recordatorio de medición. Las columnas de la tabla las definió Ignacio (2026-11-14).
- Hecho: 6R.5a y 6R.5b (en código; falta compilar el APK y el checklist 6R.5 en el A52).
- Hecho: 6R.6a, servidor y contrato del recordatorio de medición. Decisiones A1 a A4 en el plan:
  - `reminders.controles_presion` idéntica al DDL de Ignacio;
  - instancias `medicion_presion` con el mismo recorrido de días y el mismo `localTimeToInstant` que los remedios, y "cada N días" contado por fecha ISO;
  - canal `automatico` (con registro) solo para mediciones;
  - omisión silenciosa a las 4 h, sin `toma_omitida`;
  - la adherencia sigue contando solo los remedios;
  - `@rv/client`: endpoints, formulario sin frecuencia por defecto, `VENTANA_MEDICION` y `estadoDeMedicion`;
  - el CHECK de `dias_semana` usa `cardinality(dias_semana) >= 1` (corrección de Ignacio): la base rechaza el arreglo vacío, no solo la API.
- Hecho: C1 y C3 (Consenso Argentino de HTA 2025, `docs/decision-fase6.md` §13.8): la tendencia de presión se calcula solo con fuentes con brazalete, y la regla 7.5 suma "registro sí, evaluación no" para el reloj.
- Hecho: 6R.6b, en tres commits (decisiones B1 a B5 y C2 en el plan):
  - **6R.6b1:** referencia de brazalete en `health` (mediana de 30 días) y `verificarLecturaReloj` en `@rv/client`, con parámetros de calidad del dato y no de salud; aviso permanente y aviso de verificación del reloj;
  - **6R.6b2, app:** cumplido automático en el teléfono (B1 y B2, también sobre un control ya omitido); alarma propia; tarjeta en "Hoy"; guía de preparación con la fuente SAHA y Consenso 2025, voz y descanso de 5 minutos salteable;
  - **6R.6b3, panel:** sección "Controles de presión" con alta, edición y baja solo con `gestion_completa`, formulario sin frecuencia por defecto, historial de 14 días con y sin registro, y aviso permanente en las lecturas del reloj.
- Checklists 6R.6 en `apps/mobile/README.md` y `apps/web/README.md`. Falta compilar el APK y correr la línea base en el A52.

**Fase 6U: ubicación del teléfono para el cuidador (aprobada el 2026-11-18), en curso.** El plan está en [`docs/fase-6u-ubicacion.md`](docs/fase-6u-ubicacion.md), y la evolución en `docs/decision-fase6.md` §14.
- La ubicación va automáticamente con las caídas (el botón de ayuda y la caída del reloj) y se puede pedir a demanda desde el panel.
- El permiso se da por acompañante, con procedencia y con la autonomía primero.
- Si el teléfono no responde, se muestra la última ubicación conocida con su hora.
- Etapas 6U.0 a 6U.6. La 6U.4 empieza por la prueba de confiabilidad en el A52, con la app cerrada, en Doze y con el ahorro de batería de Samsung. Si falla, el receptor nativo en Kotlin pasa a ser el camino principal.
- Hecho: 6U.0 (documentación).
- Hecho: 6U.1 (auth y gateway):
  - `puede_ver_ubicacion`, `consentimiento_por` y `consentimiento_en` en `auth.caregiver_relationships` (migración 013), con un CHECK que exige la procedencia completa si el permiso está habilitado;
  - `PUT /relationships/:id/ubicacion`: lo usan la persona o un acompañante con `gestion_completa`, la procedencia sale del JWT y la persona siempre puede revocarlo;
  - revocar el vínculo apaga el permiso y reabrirlo no lo hereda;
  - `need=ubicacion` en `/internal/access`;
  - el gateway exige ese permiso en `/salud/users/:id/ubicacion...`, sea cual sea el método, sin caché (la revocación vale al instante);
  - `cambiarPermisoUbicacion` en `@rv/client`;
  - caso de contrato.
- Hecho: 6U.2 (health):
  - tablas `health.ultima_ubicacion` (una fila por persona, cifrada, solo la reemplaza una posición más reciente) y `health.pedidos_ubicacion` (auditoría sin coordenadas; manual o por caída, nunca ambos), migración 014;
  - `POST /salud/users/:id/ubicacion/pedidos`, con límite de 2 minutos por acompañante, que devuelve el mismo pedido;
  - `POST /salud/ubicacion` (respuesta o sync, también tardía);
  - `GET /salud/users/:id/ubicacion` (última conocida con su hora y el estado del pedido; `sin_respuesta` a los 60 s);
  - `GET .../ubicacion/pedidos` (auditoría);
  - eventos `health.ubicacion_solicitada` y `health.ubicacion_lista`, solo con identificadores;
  - una caída sin ubicación pide la del teléfono después del aviso, sin demorarlo;
  - endpoints en `@rv/client` y caso de contrato.
- Decisiones al cerrar la 6U.2 (`docs/fase-6u-ubicacion.md`, U8 a U10): el botón sin GPS también pide la ubicación (en la app, primero en primer plano); la excepción de emergencia queda explícita y documentada en `docs/consideraciones-eticas.md`; la app deja de actualizar la última conocida cuando nadie tiene el permiso.
- Hecho: 6U.3 (notifications y gateway):
  - `notifications` consume `health.ubicacion_solicitada` y despierta al teléfono con un **push solo de datos** (`sendData`: sin bloque visible, prioridad alta de Android, vence a los 5 minutos);
  - en un pedido manual, le avisa a la persona "Juan consultó tu ubicación"; en una caída no avisa;
  - si el acompañante perdió el permiso antes del evento, no se despierta al teléfono;
  - el reproceso no repite nada y no se registra en `notification_log`;
  - el gateway reenvía `health.ubicacion_lista` solo a los acompañantes que tienen hoy el permiso de ubicación (consultado a auth sin caché), con identificadores; un lector no recibe ni el metadato.
- Hecho en código: 6U.4a (versión mínima para la prueba en el A52, `docs/fase-6u-ubicacion.md` §6 bis):
  - permiso "Permitir todo el tiempo" (`ACCESS_BACKGROUND_LOCATION`) y pantalla "Mi ubicación" con la explicación previa y un diario de diagnóstico sin coordenadas;
  - la tarea `rv-notificaciones` responde el push `pedir_ubicacion` con la app abierta, en fondo o cerrada (posición actual hasta ~20 s, o la última conocida con su hora);
  - el mecanismo queda detrás del contrato de receptor (`src/ubicacion/receptor.js`): pasar a un receptor nativo en Kotlin es un reemplazo;
  - entrada propia `apps/mobile/index.js`: las tareas de fondo se definen antes que expo-router;
  - `scripts/prueba-ubicacion.mjs` mide la latencia por escenario (E1 a E7) con el criterio de decisión de U7.
  - Pendiente: la prueba en el A52, en la compilación conjunta (decisión del 2026-11-18: primero se termina el desarrollo).
- Hecho en código: 6U.4b (resto de la app, `docs/fase-6u-ubicacion.md` §6 ter):
  - permiso por acompañante en "Mis acompañantes", con la procedencia del consentimiento;
  - "Quién consultó tu ubicación" en "Mi ubicación";
  - el sync envía la última conocida solo si alguien tiene el permiso, como mucho cada 15 minutos (U10);
  - health devuelve `pedido_ubicacion_id` en la caída sin ubicación, y la pantalla de ayuda lo responde en primer plano (U8);
  - textos de transparencia y de mejor esfuerzo (U9).
- Hecho en código: 6U.5 (panel, `docs/fase-6u-ubicacion.md` §6 quater):
  - "Ubicación del teléfono" en la ficha y en Salud: permiso con su procedencia y, con `gestion_completa`, activarlo como apoyo o desactivarlo;
  - "Ver ubicación del teléfono": espera en vivo con un sondeo de respaldo, hasta 60 s, y después la última conocida con su antigüedad;
  - una caída sin ubicación se completa sola en Salud, también para un lector.
  - Los tests del panel registran a mano los matchers de jest-dom (fallas intermitentes por la versión CJS).
- Hecho en código: 6U.6 (integración): caso de contrato con el motor real (U8 y U10), `scripts/e2e-ubicacion.mjs` y la fila 4h de la línea base del dispositivo. **La Fase 6U queda completa en código**; falta la fila 4h en el A52, en la compilación conjunta.
- **Límite a declarar en la tesina:** con la app cerrada, la ubicación es de **mejor esfuerzo**, con la última conocida como respaldo, y no puede ser el único resguardo de una persona que deambula. Está implementada pero **NO medida en dispositivo**: queda pendiente para la compilación conjunta, como 6R.5 y 6R.6.

**Pendientes de la Fase 6 en dispositivo:**
- el checklist 6.3a (botón de ayuda) en `apps/mobile/README.md`;
- el checklist 6.4 del panel en `apps/web/README.md`;
- el checklist 6R.1 (carga manual de presión, con la app recompilada) en `apps/mobile/README.md`;
- el checklist del reloj 6R.2a en `apps/watch/README.md` y el 6R.2b (pulso del reloj al servidor) en `apps/mobile/README.md`; el de caídas 6R.3b en `apps/watch/README.md` y el 6R.4b (caídas con la app cerrada) en `apps/mobile/README.md`.
- El checklist 6.3b (Health Connect) y la verificación de Samsung Health Monitor quedaron reemplazados por el rediseño 6R.

**Notas para la Fase 9:**
- crear particiones de `vital_readings` para 2028 en adelante;
- roles de base por servicio;
- una política de privacidad propia para el aviso de Health Connect;
- `JWT_SECRET` de al menos 32 bytes.

**Fase 7 (IA) completa en código, pendiente la prueba del asistente con la clave real.** El plan aprobado está en [`docs/fase-7-ia.md`](docs/fase-7-ia.md). Es la **fuente de verdad** de las tablas `adherence_features`, `risk_predictions` y `model_registry` (columnas definidas por Ignacio; no se inventan otras).

Decisiones:
- el modelo de adherencia usa 4 variables (`adherencia_7d`, `demora_promedio_min`, `dia_semana`, `franja_horaria`), justificadas en el plan;
- la tendencia de presión es estadística y se calcula dentro de `health`;
- el asistente usa Claude Haiku 5.5 con proxy en el servicio `voice`, y no guarda el texto de las conversaciones;
- la alerta proactiva va solo a la persona.

- Hecho: 7.0, base del servicio `prediction`, con la misma estructura que `health`:
  - JWT reverificado, errores uniformes y pool `psycopg`;
  - bus en Python para publicar y **consumir** con la semántica del Node: grupo, ack, reclamo de pendientes, descarte tras 5 entregas e idempotencia;
  - tests con `npm run test:prediction`, dentro de Docker;
  - dependencias viejas sin usar reemplazadas (SQLAlchemy y psycopg2 por psycopg 3; scikit-learn actualizado).

- Hecho: 7.1, esquema `prediction` idéntico al plan (3 de 3 tablas verificadas sentencia por sentencia):
  - `risk_predictions` particionada 2026/2027, con índice único `(user_id, objetivo_en)` (ajuste anotado en el plan);
  - lo aplica el job `migrate`;
  - el rol `health` recibe *permission denied* en `prediction`.

- Hecho: 7.2, datos sintéticos:
  - 1000 personas (200 por perfil, por los "más de 1000 escenarios" del anteproyecto), 186.390 tomas y un dataset de 171.893 filas con 15 % de omisiones;
  - cada perfil cumple su supuesto, verificado por tests;
  - las variables se calculan con `app/variables.py`, compartido con producción: por persona y franja, sin información del futuro.

- Hecho: 7.3, modelo de adherencia:
  - regresión logística con `class_weight='balanced'` (empate práctico en F1 con la versión sin balanceo), **recalibrada con Platt** porque el balanceo empeoraba el Brier (0,230 → 0,122) y `score_riesgo` es una probabilidad;
  - en prueba: F1 0,339 contra 0,315 del baseline, y AUC 0,672 contra 0,628;
  - informe con coeficientes en `docs/fase-7-informe-modelo.md`;
  - registrado en `model_registry`, con el archivo en el volumen `modelos`.

- Hecho: 7.4, alerta proactiva:
  - `reminders` suma dos endpoints internos (`tomas-resueltas` y `tomas-proximas`), para que `prediction` no lea su esquema (regla 3);
  - `prediction` consume las tomas, recalcula las variables y corre un job cada 15 min (30 a 90 min antes); sin historia en la franja no predice; publica `prediction.riesgo_adherencia` una sola vez por toma;
  - `notifications` envía "En un rato te toca tu …" solo a la persona, con nivel 0 para no silenciar el aviso de toma omitida, mediante una regla global sembrada por migración de datos;
  - `bash scripts/e2e-prediccion.sh` lo verifica de punta a punta.

- Hecho: 7.5, tendencia de presión en `health`:
  - estadística, contra la base personal: z con desvío robusto, 70 % sostenido y pendiente de Theil-Sen;
  - alerta en las dos direcciones, sin umbrales clínicos;
  - el piso de 1,5 queda, con evidencia de 1000 simulaciones: 2,8 % de falsas alertas y detecta el 81 % de los cambios de 8 mmHg;
  - evento sin valores, aviso neutro a la persona y a sus acompañantes;
  - ventana sombreada en gris en el panel;
  - `bash scripts/e2e-tendencia.sh`.

- Hecho: 7.6, asistente conversacional:
  - `POST /voice/asistente` con `@anthropic-ai/sdk` y `claude-haiku-5-5` (esfuerzo bajo, 400 tokens);
  - defensa en dos capas: filtro por reglas sin modelo para emergencias y consultas médicas, y prompt restrictivo;
  - sin guardar texto, solo un contador diario (50 por persona);
  - a Claude solo viajan el nombre de pila y las tomas de hoy (ampliado el 2026-11-28: también la fecha, las tomas de mañana y las citas de 7 días con título, fecha y hora; lo que no figura, "no lo puede ver", nunca "no existe"; ver `docs/fase-7-ia.md`);
  - la clave solo en el entorno de `voice`;
  - pantalla "Asistente" en la app (multiplataforma, validada en Android), con voz opcional y llamada al acompañante sin red.

**Pendiente:** prueba manual del asistente con la clave real (checklist 7.6 en `apps/mobile/README.md`).

- Cierre (2026-10-20): `bash scripts/e2e-ia.sh` encadena la alerta proactiva, la tendencia y el asistente (filtro sin clave; respuesta del modelo si hay clave).
  - Se corrigieron dos fragilidades de los tests: la comparación entre relojes de la PC y del contenedor, y la búsqueda de subcadenas de 2 bytes en texto cifrado. Ahora se verifica la estructura de AES-GCM.

**Fase 8 (motor de accesibilidad) completa en código, pendiente de prueba en dispositivo.** El plan aprobado está en [`docs/fase-8-accesibilidad.md`](docs/fase-8-accesibilidad.md).

Decisiones:
- tres niveles (`estandar`, `asistido`, `maximo`) que solo cambian la presentación: letra, contraste, tamaño de los toques y espacio. Nunca la estructura (regla 7.6); un test de estructura lo verifica;
- el motor corre en el teléfono y **sugiere**: la persona acepta, nunca baja de nivel solo y `ajuste_manual` lo congela;
- la telemetría del motor es solo local (7 días);
- **instrumentación del piloto:** tablas locales `estudio_sesiones` y `estudio_eventos` (definidas por Ignacio), anónimas por código de participante, exportables en CSV. No forman parte del modelo de datos del sistema; son un instrumento de medición;
- el panel ve el nivel y lo cambia con `gestion_completa`.

- Hecho: 8.0:
  - `nivel_contraste` (`normal`/`alto`) y `densidad` (`normal`/`amplia`) con vocabulario cerrado en auth, en la validación y sin migración. Los perfiles existentes ya cumplían;
  - los 3 niveles con sus valores en `@rv/client` (`accesibilidad/niveles.js`), con los endpoints del perfil propio;
  - el contrato verifica que auth acepta los 3 niveles del cliente.

- Hecho: 8.1, tema dinámico:
  - `src/ui/tema.js` con `TemaProvider`, `useTema` y `useEstilos`; los 15 archivos migrados en 5 grupos y `theme.js` eliminado;
  - test de estructura con 9 casos, igual en los 3 niveles y contra la referencia previa;
  - contraste por función (AA y AAA). Se corrigió un borde que estaba por debajo del 3:1;
  - nivel offline-first en `sync_meta`, conciliado con auth para cualquier rol;
  - pantalla "Tamaño y contraste" con vista previa real;
  - checklist 8.1, con la verificación visual en `maximo`.

- La 8.2 se partió en dos commits: 8.2a (motor de reglas) y 8.2b (instrumentación del piloto). El código del piloto va en `EXPO_PUBLIC_CODIGO_PILOTO`, fuera del repo: evita la entrada accidental, pero no es seguridad fuerte.

- Hecho: 8.2a, motor de reglas:
  - telemetría solo local de 7 días (demora al confirmar, voz no entendida, toques accidentales);
  - reglas R1 a R4 puras en `@rv/client`, con histéresis; nunca baja; `ajuste_manual` congela el motor y un "No" silencia 7 días;
  - tarjeta de sugerencia en "Hoy" con el motivo en lenguaje simple.

- Hecho: 8.2b, instrumentación del piloto:
  - tablas `estudio_sesiones` / `estudio_eventos` (migración local v4, con FK activa), anónimas y que no se borran al cerrar sesión;
  - capa raíz de toques fallidos con el sistema de responder;
  - 5 tareas instrumentadas (una sexta, `cargar_presion`, se sumó en la 6R.1, antes del piloto);
  - sesión protegida por `EXPO_PUBLIC_CODIGO_PILOTO`;
  - CSV con `expo-sharing` y `expo-file-system`;
  - instrumento descrito en `docs/instrumento-piloto.md` (anexo de metodología).

- Hecho: 8.3, panel:
  - `GET`/`PUT /accessibility-profile/users/:userId` en auth, reverificado por vínculo; el gateway suma `accessibility-profile` a su control (`lectura` para ver, `gestion_completa` para cambiar);
  - un cambio desde el panel siempre queda con `ajuste_manual = true`, forzado por auth;
  - sección "Tamaño y contraste en su teléfono" en el detalle de la persona;
  - **la persona siempre puede revertirlo desde su teléfono:** texto fijo en el panel, "Siempre decidís vos" en la app y una tarjeta en "Hoy" con "Volver a {anterior}" (`cambio_remoto` dentro del JSON del perfil en `sync_meta`, sin columna nueva);
  - el contrato verifica que el cambio llega al teléfono y que la reversión llega al panel.

- Cierre (2026-10-20):
  - verificación final en verde: raíz, app (197 tests y 12 casos de estructura) y contrato (17);
  - checklist "Cierre de la Fase 8: recorrido en los 3 niveles" en `apps/mobile/README.md`, con capturas de "Hoy" en los 3 niveles para el anexo.

**Pendiente en dispositivo:** el recorrido de cierre y los checklists 8.1, 8.2b y 8.3 (`apps/mobile/README.md` y `apps/web/README.md`).

**Requisito previo a la Fase 9 (decisión del 2026-10-20): cumplido el 2026-11-24.** La línea base en dispositivo (Galaxy A52 con Android 13 y Galaxy Watch 4 con Wear OS 6, del 20 al 24 de noviembre) quedó **completa y en verde**: las 17 filas aprobadas, después de corregir 15 fallas que solo aparecían en el dispositivo (entre ellas, la **alarma nativa** que reemplazó a la notificación, la voz con el idioma instalado y los resultados parciales, y la **calibración del detector de caídas** con datos del reloj). Pasos no ejecutados declarados: batería de un día del reloj, reposo profundo (Doze) del teléfono y reloj con otra firma. Corrida automatizada sobre la compilación final (`6193bf6`): 1145 pruebas, todas pasan. Registro, fallas y commits en [`docs/requisito-fase-9-linea-base-dispositivo.md`](docs/requisito-fase-9-linea-base-dispositivo.md).

**Fase 5b (aprobada el 2026-11-25), en curso antes de la Fase 9:** agendar remedios y citas con la voz desde un botón fijo en "Hoy", aviso de resultado verde o rojo que se va solo, y "Tomar presión arterial" en el reloj, que abre Samsung Health Monitor. Siempre se lee lo entendido y se pide un "sí"; sin red no se agenda. Plan y etapas V.0 a V.5 en [`docs/fase-5b-agenda-por-voz.md`](docs/fase-5b-agenda-por-voz.md).
- Hecho: V.0 (documentación).
- Hecho: V.1, aviso de resultado (`src/ui/aviso.js`, `AvisoProvider` en el layout raíz): verde con ✓ 1,5 s o rojo con ✗ 2 s, sin tocarlo, con anuncio al lector de pantalla; lo usan los formularios de remedio y cita (el detalle del error sigue en el formulario).
- Hecho: V.2, intérprete de agenda en `@rv/client` (`src/voz/agenda.js`, 103 tests): tipo, remedio (horas habladas, "cada N horas" con N ∈ {4, 6, 8, 12, 24}, "N veces por día", franja suelta), cita (hoy, mañana, día de la semana, fecha con mes) y confirmación; la hora sin franja queda ambigua y se pregunta; las frecuencias en días no se admiten (el formulario tampoco); textos en `TEXTOS_AGENDA`.
- Hecho: V.3, conversación (`apps/mobile/src/voz/agendaPorVoz.js`: tipo, datos con lo que falte, lectura y "sí"; botones que responden en cualquier paso; hasta 2 intentos y después el formulario), pantalla `/agendar-voz` con aviso verde o rojo y botón fijo "Agendar con la voz" abajo en "Hoy", solo si el teléfono reconoce la voz (mismo elemento en los 3 niveles; referencia de estructura actualizada, solo agregados); caso de contrato con el backend real.
- Hecho en código: V.4, "Tomar presión arterial" en el reloj (`apps/watch/.../presion/`): abre Samsung Health Monitor con su intent de lanzamiento (`<queries>` en el manifiesto) y, si no está, lo dice; aviso de medición aproximada (regla 7.5); sin camino de datos nuevo. Verificado con adb en el Watch 4 (2026-11-25): Samsung no exporta una actividad directa de la medición (solo `MainActivity`; la presión expone tiles), así que `ACTIVIDAD_PRESION` queda en `null` y se abre la pantalla principal.
- Hecho: V.5 en el A52 y el Watch 4 (2026-11-25): agenda por voz (remedio "cada 8 horas" y turno), popups y atajo del reloj en verde. Corregidas dos fallas de dispositivo: grupos con nombre vacíos en Hermes (la agenda se trababa al leer la hora; ahora grupos numerados y una falla inesperada ofrece el formulario) y el aviso pasó a un popup centrado en un `Modal` ("Guardado correctamente" / "Hubo un error").

**Fase 5c: tratamientos temporales (aprobada el 2026-12-04), en curso antes de la Fase 9.** Agendar un remedio por un tiempo ("por dos semanas"), con las columnas `fecha_inicio` y `fecha_fin` que `medications` ya tenía (sin migración). La duración cuenta el día de inicio, siempre se lee la fecha final, no hay duración por defecto, empieza hoy y la voz no admite "por un mes". Plan y etapas T.0 a T.4 en [`docs/fase-5c-tratamientos-temporales.md`](docs/fase-5c-tratamientos-temporales.md).
- Hecho: T.0 (documentación).
- Hecho: T.1, regla de la duración en `@rv/client` (`src/tratamiento.js`: fecha final que cuenta el día de inicio, validación que no juzga la duración, fecha larga y período para las listas) y "¿Por cuánto tiempo?" en el formulario de la app ("Sin fecha de fin", marcada, o "Por un tiempo" con cantidad, días o semanas y "Empieza hoy. Última toma: …").
- Hecho: T.2, voz: el intérprete reconoce "por / durante N días o semanas", "por una semana", "N días" y "hasta el <fecha>" (antes que las horas, así el número no se toma como hora ni entra en el nombre); "por un mes" o "por un año" piden la duración en días o semanas; la lectura nombra el último día ("todos los días hasta el martes 8 de diciembre", o "solo por hoy"); se guarda con `fecha_inicio` y `fecha_fin`. Caso de contrato: "por dos semanas" llega con las fechas y "por un día" no genera tomas después de hoy.
- Hecho: T.3, panel: la lista de remedios muestra el período ("Del 4/12 al 17/12") y, después del último día, "Tratamiento terminado"; el remedio sigue en la lista con su historial.

**Próximo paso:** terminar la Fase 5c y después proponer el plan de la Fase 9 (despliegue), ya habilitada por la línea base. Pendientes menores registrados: el texto "Posible caída" también para el botón de ayuda, y los botones visibles mientras la voz termina de hablar.

**Planes de fase:** cada plan aprobado se guarda en `docs/fase-N-<tema>.md` (UTF-8 sin BOM) y se referencia desde acá.
