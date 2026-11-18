# Fase 6U: ubicación del teléfono del adulto mayor para el cuidador

**Estado:** APROBADO por Ignacio el 2026-11-18, con los agregados (a) procedencia del consentimiento y (b) política de revocación. Etapas 6U.0 a 6U.6, un commit por etapa, tests en verde y OK antes de cada push.

## 1. Objetivo
Que el acompañante pueda saber dónde está la persona en dos situaciones:
- **(a) Automáticamente, junto a una caída:** tanto el pedido de ayuda como la caída detectada por el reloj.
- **(b) A pedido,** con un botón "Ver ubicación" en el panel. Por ejemplo, cuando la persona no confirma los remedios y no responde el teléfono.

La ubicación es siempre la del **teléfono** de la persona, nunca la del reloj.

## 2. Punto de partida (antes de la 6U)
- **Solo el botón "Necesito ayuda" envía la ubicación:**
  - en primer plano, con un tope de 3 s (`apps/mobile/src/salud/ubicacion.js`);
  - se guarda cifrada en `health.fall_events.ubicacion_enc`;
  - el panel la muestra como enlace a OpenStreetMap, que se abre solo con un clic explícito.
- **La caída del reloj llega sin ubicación** (`EnvioCaidaWorker.kt` y `motor.js`).
- **La app no usa ubicación en segundo plano:** `isAndroidBackgroundLocationEnabled:false`, a propósito (`docs/fase-6-salud.md`).
- **Todo push lleva un bloque visible:** no existe el push solo de datos.
- **La ubicación nunca viaja por el bus.** Este principio se mantiene en la 6U.

## 3. Decisiones de Ignacio
| # | Decisión |
|---|---|
| U1 | **La ubicación automática va solo con las caídas:** el botón de ayuda y la caída del reloj. La tendencia de presión no la lleva: es un aviso preventivo diario, no una emergencia, y no existe una alerta de "presión alta" (regla 7.1). Para esos casos está el pedido a demanda |
| U2 | **El permiso "Puede ver mi ubicación" se da por acompañante,** independiente de `lectura` y `gestion_completa` |
| U3 | **Procedencia del consentimiento** (agregado (a)): `consentimiento_por` (UUID) y `consentimiento_en` (TIMESTAMPTZ) en `auth.caregiver_relationships`. Es el `user_id` de la persona si lo activó ella, o el del acompañante con `gestion_completa` que lo activó como apoyo, con el mismo patrón que `creado_por` en los controles de presión. El servidor lo toma del JWT, nunca del cuerpo. Se muestra en la auditoría y en el panel |
| U4 | **Política de revocación con la autonomía primero** (agregado (b)), detallada en §4 |
| U5 | **Cada consulta a pedido le avisa a la persona,** con una notificación visible: "Juan consultó tu ubicación". Las caídas no avisan, porque ya son una emergencia |
| U6 | **Si el teléfono no responde,** el panel muestra la **última ubicación conocida con su hora** ("hace X min"). El teléfono la actualiza en cada sincronización, solo mientras algún acompañante tenga el permiso. Se guarda **una sola posición por persona**, la más reciente, sin historial |
| U8 | **El botón de ayuda sin GPS también dispara el pedido** (decisión del 2026-11-18, al cerrar la 6U.2). En la app, ese reintento se hace **primero en primer plano**, mientras la pantalla de ayuda sigue abierta, antes de dejarlo en manos de la tarea de fondo (6U.4). El aviso de la caída nunca espera ni uno ni otro |
| U9 | **Excepción de emergencia, explícita y transparente** (decisión del 2026-11-18), detallada en §4 bis |
| U10 | **Las posiciones de sincronización:** `health` las acepta sin consultar a `auth` (regla 3), y solo las leen quienes tienen el permiso, porque lo controla el gateway. **La app deja de actualizar la última conocida cuando ningún acompañante tiene el permiso** (6U.4) |
| U7 | **Prioridad de la prueba de confiabilidad:** al comenzar la 6U.4 se prueba en el A52 el pedido a demanda con la app cerrada, en reposo prolongado (Doze) y con el ahorro de batería de Samsung. Si resulta poco confiable, el **receptor nativo en Kotlin con `FusedLocationProvider`** pasa a ser el camino principal, porque en el caso de una persona que deambula la confiabilidad es el propósito de la función |

## 4. Política de revocación: la autonomía primero
**Qué se implementa:**
- **Pueden activar o desactivar el permiso:** la persona, o un acompañante con `gestion_completa` de esa persona, que actúa como apoyo.
- **La persona siempre puede revocar su propio consentimiento,** sin depender de nadie y en cualquier momento, desde "Mis acompañantes".
- **Cada cambio queda registrado:** quién y cuándo (`consentimiento_por`, `consentimiento_en`). La procedencia se muestra en la app ("Lo activaste vos" o "Lo activó Juan, que te acompaña") y en el panel.

**Justificación:**
- La ubicación permanente es una de las intromisiones más fuertes en la vida privada. El proyecto se apoya en el principio de preservar la autonomía del adulto mayor (CLAUDE.md §1).
- La Ley 25.326 trata los datos de salud como sensibles. La regla general de la ley exige el consentimiento libre, expreso e informado del titular, y la ubicación asociada a una emergencia de salud merece el mismo cuidado.
- Que la persona pueda retirar el consentimiento en cualquier momento es coherente con ese principio y con la idea de que el sistema acompaña, no vigila.
- Permitir que un acompañante con `gestion_completa` active el permiso contempla a quien no maneja bien el teléfono. La procedencia registrada hace visible esa intervención: nunca queda oculto quién consintió ni en qué carácter.

**El trade-off que se asume:**
- La función puede ser desactivada por la misma persona a la que busca proteger. Esto incluye a alguien con deterioro cognitivo que la desactive sin comprender las consecuencias, justo en el caso de deambulación para el que la función es más útil.
- Se acepta este costo para no convertir una herramienta de acompañamiento en un mecanismo de control sobre la persona.

**Variante "apoyo protegido" (no implementada; trabajo futuro):**
- En esta variante, la revocación requiere la confirmación de quien asiste a la persona, por ejemplo un acompañante con `gestion_completa` o un apoyo designado.
- Podría corresponder a contextos donde existe una decisión de apoyo formal, por ejemplo con los sistemas de apoyo del Código Civil y Comercial (art. 43), o una indicación profesional.
- Se deja documentada como una **configuración de despliegue**, que activaría la institución o el equipo de salud y no la familia por su cuenta. **No es el comportamiento por defecto** y no se implementa en esta fase.

## 4 bis. Excepción de emergencia: las caídas comparten la ubicación (U9)
**Qué se implementa:**
- La ubicación de una **caída** (la del botón "Necesito ayuda", o la que el teléfono informa después de una caída del reloj) se muestra a **todos los acompañantes con vínculo activo**, incluidos los de solo lectura, **aunque la persona no haya activado "Puede ver mi ubicación"**.
- El pedido automático después de una caída se envía siempre, sin consultar ese permiso.
- El permiso "Puede ver mi ubicación" sigue gobernando todo lo demás: el pedido a demanda, la última ubicación conocida y la auditoría.

**Justificación:**
- Una caída es una situación en la que la persona puede no estar en condiciones de comunicar dónde está, y en la que unos minutos cambian el resultado. Encontrarla es el propósito mismo del aviso.
- El botón de ayuda ya compartía la ubicación con todos los acompañantes desde la Fase 6.3a. La 6U no amplía ese criterio: lo hace explícito.
- Es una excepción **acotada**: solo la ubicación del momento de la caída, solo en el registro de esa caída y solo para quienes ya acompañan a la persona.

**Transparencia hacia la persona (se implementa en la app, 6U.4):**
- La explicación del botón de ayuda y la pantalla "Mis acompañantes" dicen, con palabras simples, que **en una caída o un pedido de ayuda su ubicación se comparte con sus acompañantes aunque no haya activado el permiso**.
- Ese texto aparece antes de que la persona use la función, no después.

**Trabajo futuro:** un **opt-out total**, para que la persona pueda decidir no compartir su ubicación ni siquiera en una emergencia, con una advertencia clara de lo que pierde. No se implementa en esta fase.

## 5. Diseño
**Flujo a pedido:**
1. El panel llama a `POST /salud/users/:id/ubicacion/pedidos`. Lo puede hacer un acompañante con el permiso de ubicación, a lo sumo una vez cada 2 minutos.
2. `health` registra el pedido y publica `health.ubicacion_solicitada` con `{user_id, pedido_id}`, **sin coordenadas**.
3. `notifications` envía un **push solo de datos con prioridad alta** al teléfono de la persona, más la notificación visible "X consultó tu ubicación" (U5).
4. El teléfono obtiene su posición en segundo plano y llama a `POST /salud/ubicacion` con `pedido_id`.
5. `health` cifra la posición, la guarda como la última conocida, marca el pedido como respondido y publica `health.ubicacion_lista` con `{user_id, pedido_id}`.
6. El gateway reenvía ese evento por Socket.IO a la sala `adulto:<id>`.
7. El panel pide la posición con `GET /salud/users/:id/ubicacion` y la muestra como enlace "Ver en el mapa".
8. Si a los **60 s** no llegó, el panel muestra la última conocida con su hora, o "No se pudo obtener la ubicación".

**Flujo de caída:**
- **Botón de ayuda:** sin cambios. Envía la posición en primer plano.
- **Caída del reloj:**
  - si llega sin ubicación, `health` crea un pedido automático (`fall_event_id`, sin aviso a la persona) y publica `health.ubicacion_solicitada`;
  - la posición que vuelve completa `fall_events.ubicacion_enc`;
  - **el aviso de caída al acompañante no espera la ubicación:** se mantiene la regla de no demorar el aviso.

**Datos:**
- **`auth.caregiver_relationships`** suma:
  - `puede_ver_ubicacion BOOLEAN NOT NULL DEFAULT false`;
  - `consentimiento_por UUID`;
  - `consentimiento_en TIMESTAMPTZ`;
  - un CHECK que exige la procedencia completa si el permiso está habilitado.
- **`health.ultima_ubicacion`:**
  - `user_id` como clave primaria;
  - `ubicacion_enc`;
  - `obtenida_en`;
  - `origen` en `pedido | caida | sync | boton_ayuda`.
  - Hay una sola fila por persona.
- **`health.pedidos_ubicacion`:**
  - `id`;
  - `user_id`;
  - `solicitado_por`, que puede ser nulo en los automáticos;
  - `fall_event_id` opcional;
  - `estado` en `pendiente | respondido | sin_respuesta`;
  - las fechas de solicitud y de respuesta.
  - Es la auditoría que ve la persona.

## 6. Etapas
- **6U.0, documentación:** este documento, `docs/decision-fase6.md` §14 y CLAUDE.md.
- **6U.1, auth y gateway:**
  - migración de `caregiver_relationships`;
  - endpoint para activar o desactivar el permiso (persona o acompañante con `gestion_completa`);
  - permiso `ubicacion` en el chequeo de acceso;
  - las rutas `/salud/users/:id/ubicacion*` exigen ese permiso, sea cual sea el método.
- **6U.2, health:**
  - tablas `ultima_ubicacion` y `pedidos_ubicacion`;
  - endpoints de pedido, respuesta y consulta, con un límite de frecuencia;
  - pedido automático en la caída del reloj sin ubicación.
- **6U.3, notifications y gateway:**
  - push solo de datos con prioridad alta;
  - aviso "consultó tu ubicación";
  - realtime `health.ubicacion_lista`.
- **6U.4, app:**
  - **primero, la prueba de confiabilidad en el A52** (U7), con la versión mínima 6U.4a (§6 bis);
  - permiso "Permitir todo el tiempo", con una pantalla de explicación previa;
  - interruptor por acompañante, con la procedencia;
  - "Quién consultó tu ubicación";
  - respuesta en segundo plano;
  - posición en cada sincronización, **solo si algún acompañante tiene el permiso** (U10);
  - reintento en primer plano del botón de ayuda sin GPS antes del segundo plano (U8);
  - textos de transparencia de la excepción de emergencia en la explicación del botón de ayuda y en "Mis acompañantes" (U9).
- **6U.5, panel:**
  - "Ver ubicación" en la ficha, en Salud y en los avisos de toma omitida y de caída;
  - espera en vivo de hasta 60 s y la última conocida con su hora;
  - activar y desactivar el permiso con `gestion_completa`, mostrando quién lo hizo y cuándo.
- **6U.6, integración:**
  - contrato, e2e y checklists;
  - fila 4h en la línea base de dispositivo del A52.

## 6 bis. 6U.4a: versión mínima y prueba de confiabilidad en el A52 (U7)
Antes de escribir el resto de la 6U.4 se arma solo lo necesario para medir, en el A52, si el teléfono responde con la app cerrada.

> **Cambio de orden (2026-11-18):** Ignacio no tiene el A52 ahora. Se termina el desarrollo (6U.4b, 6U.5 y 6U.6) sin compilar, y la prueba queda para la **compilación conjunta**, junto con los checklists 6R.5 y 6R.6. El contrato del receptor permite cambiar el mecanismo después sin reescribir el resto. Mientras tanto, la confiabilidad con la app cerrada está **implementada pero no medida** (§7).

**Qué incluye:**
- **Permiso "Permitir todo el tiempo":**
  - `app.config.js` con `isAndroidBackgroundLocationEnabled: true` y `ACCESS_BACKGROUND_LOCATION`;
  - la pantalla "Mi ubicación" (desde "Mis acompañantes"), con la explicación previa que exige Android y el estado del permiso.
  - No hay rastreo continuo: la posición se busca solo cuando llega un pedido.
- **Respuesta en segundo plano:**
  - la tarea `rv-notificaciones` recibe el push de datos `pedir_ubicacion`;
  - obtiene la posición actual, con un máximo de unos 20 s, o si no llega, la última conocida, cada una con su hora real;
  - responde con `POST /salud/ubicacion`.
- **Entrada propia de la app (`apps/mobile/index.js`):**
  - define las tareas de fondo antes que expo-router;
  - con la app cerrada, Android carga el bundle sin montar la UI, y solo existe lo que se evalúa en la entrada.
  - Beneficia también a la acción "Ya la tomé" con la app cerrada.
- **Diario de diagnóstico local:**
  - las últimas 50 respuestas, sin coordenadas, visibles en "Mi ubicación";
  - cada entrada registra la vía (estado de la app), el permiso, la fuente (actual o última conocida), los tiempos y el resultado.
- **Script de medición:** `scripts/prueba-ubicacion.mjs`.
  - Hace pedidos como el acompañante y mide `respondido_en − solicitado_en`.
  - Las credenciales de la cuenta de prueba van solo por variables de entorno.
  - Nunca imprime coordenadas.

**Interfaz del receptor (Expo ↔ nativo es un reemplazo, no una reescritura).** `src/ubicacion/receptor.js` define el contrato:
- `nombre`;
- `alRecibirMensaje(mensaje)`;
- `diario.leer()` y `diario.vaciar()`, con un formato de entrada único.

Hoy lo implementa `crearReceptorExpo`, sobre el núcleo puro `crearRespuestaUbicacion`. Un receptor nativo (Kotlin con `FusedLocationProvider`) implementaría el mismo contrato:
- responde sin cargar JS;
- `alRecibirMensaje` devuelve true sin hacer nada;
- el diario lee lo que escribe el módulo nativo.

No cambian el servidor, el push (`{tipo:'pedir_ubicacion', pedido_id, motivo}` → `POST /salud/ubicacion`) ni las pantallas. Para el nativo habría que sumar `POST /salud/ubicacion` a la lista blanca del token de caídas, o darle su propio token de alcance limitado.

**Protocolo en el A52** (cuando Ignacio autorice compilar):
- **Preparación:**
  - sesión de la persona de prueba en el teléfono;
  - "Permitir todo el tiempo" desde "Mi ubicación";
  - el permiso "Puede ver mi ubicación" activo para el acompañante de prueba. La UI del interruptor llega en el resto de la 6U.4; hasta entonces lo activa el script con `RV_PRUEBA_ACTIVAR_PERMISO=1` y `gestion_completa`.
- **Escenarios:** 6 pedidos cada 5 minutos en cada uno (`RV_PRUEBA_ESCENARIO` etiqueta la salida).

| Escenario | Cómo se prepara |
|---|---|
| E1 control | App abierta en primer plano |
| E2 segundo plano | App en segundo plano, pantalla apagada |
| E3 app cerrada | Deslizada desde Recientes |
| E4 Doze forzado | App cerrada, pantalla apagada; `adb shell dumpsys battery unplug` y `adb shell dumpsys deviceidle force-idle`. Al terminar, `deviceidle unforce` y `battery reset` |
| E5 ahorro de Samsung | App cerrada, con "Ahorro de energía" activado y la batería de la app en "Optimizada" (el valor por defecto) |
| E6 reposo real | Teléfono quieto, sin cargar y con la pantalla apagada al menos 1 h; 3 pedidos espaciados |
| E7 informativo | Batería de la app en "Restringida" o la app en "Suspensión profunda". Se espera que falle; se documenta |

- **Criterio:**
  - si en **E1–E6** responden **al menos 5 de 6 pedidos en ≤ 60 s** y ninguno se pierde a los 5 minutos, el receptor Expo queda como el camino;
  - si no, el receptor nativo pasa a ser el camino principal (U7).
- **Cómo leer las fallas con el diario:**
  - **pedido sin entrada en el diario:** el push no llegó o la tarea no arrancó. Es un límite de la entrega de FCM o del sistema, y un receptor nativo también depende de esa entrega;
  - **entrada con `sin_posicion` o con un `ms_posicion` alto:** el push llegó, pero falló el GPS o el arranque del JS. Ahí el nativo con `FusedLocationProvider` sí ayuda.
  - Esa distinción decide si cambiar el mecanismo sirve o si el límite es del sistema operativo.

## 6 ter. 6U.4b: el resto de la app
- **"Puede pedir dónde está tu teléfono"**, por acompañante, en "Mis acompañantes":
  - con la procedencia: "Lo activaste vos el …" o "Lo activó Juan, que te acompaña, el …. Podés desactivarlo cuando quieras.";
  - usa `PUT /relationships/:id/ubicacion`, y el servidor toma `consentimiento_por` del JWT.
- **"Quién consultó tu ubicación"** en "Mi ubicación":
  - la auditoría de 30 días de health, con los nombres de los acompañantes;
  - las caídas figuran como "Caída: se compartió con tus acompañantes".
- **U10:** el sync envía la última conocida **solo si algún acompañante activo tiene el permiso** (lo dice el último sync de los vínculos), como mucho cada 15 minutos y sin pedir permisos. Al revocarse el último permiso, deja de enviarla en el sync siguiente.
- **U8, reintento en primer plano:**
  - `POST /salud/caidas` devuelve `pedido_ubicacion_id` cuando la caída llegó sin ubicación (el pedido nuevo o el que ya existía, aunque el push no haya salido);
  - la pantalla de ayuda lo responde enseguida con `responderEnPrimerPlano` (hasta ~20 s), sin demorar el aviso;
  - si después llega el push del mismo pedido, no se responde dos veces.
- **U9, transparencia:**
  - los textos de `src/ubicacion/textos.js` (qué hace el permiso, la excepción de emergencia y el límite de mejor esfuerzo);
  - se muestran en la explicación del botón de ayuda, en "Mis acompañantes" y en "Mi ubicación".

## 6 quater. 6U.5: el panel
- **Sección "Ubicación del teléfono"** en la ficha de la persona y en Salud (`apps/web/src/ubicacion/Ubicacion.jsx`):
  - el permiso con su procedencia;
  - con `gestion_completa`, activarlo como apoyo o desactivarlo, con una confirmación que explica que queda registrado y que la persona puede desactivarlo.
- **"Ver ubicación del teléfono"** (solo con el permiso):
  - espera hasta 60 s, en vivo y con un sondeo de respaldo cada 5 s;
  - después muestra la última conocida con su antigüedad;
  - el mapa es solo un enlace a OpenStreetMap;
  - un 403 (permiso revocado) se explica.
- **Caídas en Salud:** una caída reciente sin ubicación se vuelve a consultar cada 10 s durante 3 minutos. Así se completa también para un acompañante de solo lectura, que no recibe `health.ubicacion_lista` pero sí ve la ubicación de la caída (excepción de emergencia).
- **Dónde va el botón:**
  - la lista de alertas no lo lleva: `notification_log` no guarda la persona, por minimización;
  - el botón está junto a los anuncios en vivo (toma omitida, caída) de la ficha y de Salud;
  - la app del acompañante en el teléfono no lo tiene todavía; queda como trabajo futuro.

## 6 quinquies. 6U.6: integración
- **Contrato** (`npm run test:contrato`, contra el backend real), con el motor de sync real:
  - sin nadie con el permiso, el sync no envía la posición; con el permiso, queda como última conocida (`origen: sync`) (U10);
  - el pedido de ayuda sin GPS trae `pedido_ubicacion_id` y la respuesta completa la caída (U8).
- **E2E** (`node scripts/e2e-ubicacion.mjs`), con el teléfono simulado por la API:
  - consentimiento como apoyo, con su procedencia;
  - pedido procesado por notifications;
  - "pedido respondido" en vivo solo para quien tiene el permiso, sin coordenadas;
  - 403 para el lector;
  - excepción de emergencia en la caída;
  - auditoría y revocación al instante.
  - La primera corrida encontró que el contenedor del gateway en desarrollo era anterior a la refinación del tiempo real (`26d9158`); reconstruido, pasa completa.
- **Checklists:** `apps/mobile/README.md` (6U.4a y pasos 7 a 10) y `apps/web/README.md` (6U.5). En la línea base del dispositivo es la fila **4h**, en la compilación conjunta.

## 7. Riesgos y límites a declarar
- **Mejor esfuerzo, nunca una garantía.** Con la app cerrada, que el teléfono responda depende de que Android entregue el push y deje correr la tarea. Doze, el ahorro de batería de Samsung o la app restringida pueden impedirlo, y lo mismo pasa con el teléfono apagado, sin señal o sin batería.
  - **El respaldo es la última ubicación conocida con su hora** (U4, U10).
  - **La función no puede ser el único resguardo de una persona que deambula.** Es un apoyo para el acompañante, no un sistema de localización de emergencia. La app lo dice en "Mi ubicación" (`TEXTO_LIMITE`) y la tesina debe decirlo igual.
- **Implementado, pero NO medido en dispositivo.** La confiabilidad con la app cerrada no está medida todavía (§6 bis, decisión de Ignacio del 2026-11-18).
  - Queda pendiente para la compilación conjunta en el A52, igual que los checklists 6R.5 y 6R.6.
  - **Nota para la tesina:** no se pueden afirmar tiempos ni tasas de respuesta en dispositivo; solo el diseño, las pruebas automatizadas y la prueba de punta a punta con un teléfono simulado. Si la prueba resulta poco confiable, el receptor nativo reemplaza al de Expo (U7) y la tesina lo documenta.
- **Android puede demorar la respuesta:** Doze y las optimizaciones de batería de Samsung pueden retrasarla. Se mitiga con el push de alta prioridad y la última ubicación conocida, y se mide en el A52 (U7).
- **FCM puede bajar la prioridad** de los mensajes de datos de prioridad alta que no terminan en una notificación visible. El pedido manual va acompañado del aviso visible "consultó tu ubicación", pero es otro mensaje. Se vigila en la prueba del A52 (§6 bis).
- **El permiso "Permitir todo el tiempo"** no se otorga desde el diálogo del sistema: hay que ir a Ajustes, y la pantalla de explicación lo guía.
- **Si el teléfono está apagado, sin señal o sin batería,** solo queda la última ubicación conocida.
- **La ubicación es la del teléfono:** si la persona sale sin él, el sistema no la ubica.
- **El trade-off de la revocación** (§4).
- **Privacidad:**
  - consentimiento por acompañante, con la procedencia registrada;
  - aviso a la persona en cada consulta;
  - una sola posición guardada, cifrada y fuera del bus;
  - auditoría visible para la persona.
