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
  - **primero, la prueba de confiabilidad en el A52** (U7);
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

## 7. Riesgos y límites a declarar
- **Android puede demorar la respuesta:** Doze y las optimizaciones de batería de Samsung pueden retrasarla. Se mitiga con el push de alta prioridad y la última ubicación conocida, y se mide en el A52 (U7).
- **El permiso "Permitir todo el tiempo"** no se otorga desde el diálogo del sistema: hay que ir a Ajustes, y la pantalla de explicación lo guía.
- **Si el teléfono está apagado, sin señal o sin batería,** solo queda la última ubicación conocida.
- **La ubicación es la del teléfono:** si la persona sale sin él, el sistema no la ubica.
- **El trade-off de la revocación** (§4).
- **Privacidad:**
  - consentimiento por acompañante, con la procedencia registrada;
  - aviso a la persona en cada consulta;
  - una sola posición guardada, cifrada y fuera del bus;
  - auditoría visible para la persona.
