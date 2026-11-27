# App móvil — Recordatorio Vital

App del adulto mayor y del cuidador (vista según el rol). Expo SDK 57 + React Native, con un *development build* propio (no Expo Go). Esta carpeta queda **fuera de los workspaces de npm** del monorepo: tiene su propio `node_modules`.

## Requisitos (una sola vez)

1. **Node ≥ 20.19.4.** Expo SDK 57 no soporta versiones anteriores:
   ```bash
   nvm install 22
   nvm use 22
   ```
2. **Android Studio** (https://developer.android.com/studio). Al instalarlo, incluí:
   - Android SDK, SDK Platform-Tools y Android Emulator;
   - un dispositivo virtual (*Device Manager* → *Create device*) con imagen **Google Play** (hace falta para FCM).
3. **Variables de entorno de Windows:**
   - `ANDROID_HOME = %LOCALAPPDATA%\Android\Sdk`;
   - agregar `%ANDROID_HOME%\platform-tools` al `Path`;
   - `JAVA_HOME = C:\Program Files\Android\Android Studio\jbr` (el JDK que trae Android Studio).
4. **Teléfono físico:**
   - activar *Opciones de desarrollador* y *Depuración USB*;
   - conectarlo por cable y verificar con `adb devices`.
5. **Firebase** (necesario desde la etapa 3.4; la app compila sin esto):
   1. https://console.firebase.google.com → *Agregar proyecto* (Analytics no hace falta).
   2. *Agregar app* → Android → paquete `com.recordatoriovital.app`.
   3. Descargar `google-services.json` y copiarlo a `apps/mobile/` (está en `.gitignore`).
   4. *Configuración del proyecto* → *Cuentas de servicio* → *Generar nueva clave privada*. Ese JSON es del **backend** (notifications); guardalo fuera del repo.

## Desarrollo

```bash
cd apps/mobile
npm install
cp .env.example .env     # ajustar EXPO_PUBLIC_API_URL con la IP de la PC
npm run android          # compila e instala el development build (la primera vez tarda)
npm start                # en adelante, alcanza con levantar el bundler
```

- **Backend:** tiene que estar levantado (`docker compose up -d` en la raíz).
- **Emulador:** ve a la PC como `10.0.2.2` (es el valor por defecto si no hay `.env`).
- **Teléfono:** tiene que estar en la misma red Wi-Fi que la PC.
- **Firewall de Windows:** si bloquea el puerto 3000, el teléfono no llega al gateway.
- **Cuándo recompilar:** solo hace falta volver a correr `npm run android` al agregar módulos nativos o cambiar `app.config.js`.
- **Compilar en Windows: una sola puerta de entrada,** `scripts/android.ps1`:
  - `npm run android:compilar`: compila e instala con Gradle **desde `R:`** (JDK 21), arma el túnel `adb reverse` y arranca Metro **desde `C:`**; la app se abre sola apuntando a `localhost:8081`;
  - `npm run android:metro`: lo mismo sin recompilar, para cambios que son solo de JavaScript;
  - `npm run android:test-nativo`: tests de Kotlin de `rv-reloj` y `rv-samsung-salud`; `scripts/android.ps1 gradle <tareas>` para cualquier otra tarea.
  - **Por qué Gradle en `R:` y Metro en `C:`:** Node "traduce" `R:` a la ruta real de `C:` cuando usa realpath nativo, que usa el autolinking. El caché de autolinking queda con rutas de `C:` y el codegen falla con *"different roots"*; el script deja que Gradle lo regenere y después lo reescribe a `R:`. Los módulos de Expo también llegan con `C:`, así que Kotlin compila sin caché incremental. Metro, en cambio, no encuentra `@rv/client` (un enlace a `C:`) si corre desde `R:`.
  - **Por qué el túnel:** el firewall de Windows no deja entrar a Node desde la red, así que el teléfono llega a Metro como `localhost` por adb. El gateway (puerto 3000) sí es accesible por la red si el Wi-Fi está como **Privada**.
  - No se usan `npm run android` ni `expo run:android`. Si cambia `app.config.js` (permisos, plugins), antes hay que regenerar el proyecto con `npx expo prebuild --platform android`.
- Los tests de Kotlin (`rv-reloj` y `apps/watch`) **corren siempre**: Gradle no los marca "UP-TO-DATE" por caché, así un verde es de esa corrida.
- **Compilar en Windows: dos problemas conocidos de entorno** (encontrados al compilar la 6R.2b):
  - **JDK 21, no 25.** Con el JDK 25 que trae Android Studio, la configuración del código C++ de React Native (CMake) falla con *"A restricted method in java.lang.System has been called"*. Hay que compilar con un JDK 21 (por ejemplo, Eclipse Temurin 21), indicándolo **solo para esa compilación**: `$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-21.0.13.9-hotspot"`. La app del reloj sí compila con el 25.
  - **Rutas de más de 260 caracteres.** La compilación de C++ genera archivos con la ruta del proyecto repetida y supera el límite de Windows (*"Filename longer than 260 characters"*). Hay que compilar desde una unidad corta creada con `subst R: C:\ProyectoTesina\recordatorio-vital` y entrar por `R:\apps\mobile`. Se deshace con `subst R: /d`, y no toca el repositorio.
  - Para ir más rápido en desarrollo se pueden compilar solo las arquitecturas que se usan: el teléfono (`arm64-v8a`) y el emulador (`x86_64`), con `-PreactNativeArchitectures=arm64-v8a,x86_64`.

### Activar el push real (FCM)
1. `google-services.json` en `apps/mobile/` y volver a compilar (`npm run android`).
2. La clave de la cuenta de servicio en `secrets/firebase-service-account.json`, en la raíz del repo (está en `.gitignore`).
3. En `services/notifications/.env.example`, cambiar `PUSH_PROVIDER=fcm` y reiniciar: `docker compose up -d notifications`.

Sin estos pasos, la app funciona igual: los recordatorios son locales y el backend usa el push simulado (stub).

### Activar la presión con el reloj (Samsung Health Data SDK, Fase 6R.5b)
La presión automática es el **agregado** en los Samsung compatibles; la carga manual es la base y funciona siempre (regla 7.5, `docs/decision-fase6.md` §13).
1. **El SDK no se versiona** (D4, hasta revisar su licencia). Descargar **Samsung Health Data SDK v1.1.0** desde [developer.samsung.com/health/data](https://developer.samsung.com/health/data/overview.html) y copiar `libs/samsung-health-data-api-1.1.0.aar` en `modules/rv-samsung-salud/android/libs/`, que está en `.gitignore`.
2. Compilar (`npm run android:compilar`). **Sin el `.aar` la app compila igual:** el módulo usa su versión vacía (`src/sinSdk`), responde `sin_sdk` y en "Hoy" no aparece "Medir mi presión con el reloj". Gradle lo avisa con un *warning*.
3. **En el teléfono (puesta en marcha supervisada, `docs/instrumento-piloto.md` §7):**
   - calibrar Samsung Health Monitor con un tensiómetro de brazalete (cada 4 semanas);
   - activar en Samsung Health el **modo desarrollador de lectura**: Ajustes → Acerca de Samsung Health → tocar la versión unas 10 veces → *Developer Mode (Samsung Health Data SDK)* → *Developer Mode for Data Read*. Los campos de paquete y código de acceso quedan **vacíos**: son para escribir datos, y la app solo lee.
4. En la app: "Medir mi presión con el reloj" → "Conectar Samsung Health" → otorgar **solo** la lectura de presión.

Requisitos: Samsung Health 6.30.2 o posterior y Android 10 o posterior (`minSdkVersion` 29 desde la 6R.5b, D3). Equipo probado: Galaxy A52 (Android 13) con un Galaxy Watch 4. En un Galaxy A55 la medición no llegaba a Samsung Health: es la sincronización de Samsung Health Monitor, una capa anterior al SDK.

## Tests

```bash
npm test                # unitarios (lógica, SQLite en memoria con sql.js, componentes)
npm run test:contrato   # contrato app ↔ backend real (requiere docker compose levantado)
```

## Cómo funciona

- **Sesión:**
  - el refresh token se guarda en SecureStore;
  - con sesión guardada, la app entra aunque no haya red;
  - se cierra la sesión solo si el servidor rechaza el refresh token.
- **Offline-first (adulto mayor):**
  - el feed de hoy + 48 h se guarda en SQLite (`feed_cache`);
  - confirmar escribe en `confirmaciones_pendientes` y actualiza la pantalla al instante;
  - el motor de sync sube la cola, baja el feed y **reprograma las alarmas locales** (esto último siempre, aun sin red).
- **Cuándo se sincroniza:** al abrir la app, al volver a primer plano, al recuperar la conexión y con una tarea de fondo periódica.
- **Alarmas:**
  - son notificaciones locales con id fijo por instancia, así reprogramar nunca duplica;
  - la acción **"Ya la tomé"** confirma desde la notificación, también con la app cerrada.
- **Push remoto:**
  - ambos roles registran su token FCM;
  - la app acusa recibo de cada aviso (`entregado`) y al tocarlo abre su detalle.
- **Cuidador:** ve sus personas, las invita, consulta el día de cada una (solo lectura) y el historial de alertas.
- **Confirmación por voz (Fase 5):**
  - desde "Hoy" o desde la notificación ("Responder con la voz"), la app pregunta en voz alta y escucha la respuesta **en el teléfono**: el audio no sale del dispositivo;
  - el intérprete por reglas (`@rv/client`) decide si la persona confirma, niega o no se entendió;
  - confirmar entra en la misma cola offline, con `canal = 'voz'`;
  - si no entiende, pregunta una vez más y después ofrece los botones, que siempre están visibles;
  - cada conversación deja una métrica, solo con metadatos, en `interacciones_voz_pendientes`, que se sube al servicio voice.
- **Botón "Necesito ayuda" (Fase 6.3a, solo Android):**
  - está siempre arriba en "Hoy" y abre una confirmación por **segundo toque** ("Sí, pedir ayuda" / "No, fue sin querer"), que se cancela sola a los 10 s;
  - el pedido se guarda primero en `caidas_pendientes` (migración local v3) y se intenta enviar en el momento, sin esperar al sync;
  - si no sale, queda en la cola (prioridad máxima del motor) y la pantalla ofrece **"Llamar a …"**, una llamada telefónica que no necesita datos;
  - los teléfonos de los acompañantes activos se guardan en `sync_meta` en cada sync, para tenerlos sin red;
  - la ubicación es opcional: el permiso se pide una vez, en la explicación inicial del botón, nunca en la emergencia. Si no hay permiso o el GPS tarda más de 3 s, el pedido sale sin ubicación.
- **Carga manual de presión (Fase 6R.1b; reemplaza a Health Connect, ver `docs/decision-fase6.md`):**
  - "Hoy" tiene el botón **"Cargar mi presión"**, en el lugar de la antigua tarjeta del reloj. Funciona en Android e iOS (regla 7.7);
  - la persona se mide con su tensiómetro de brazalete y carga la **máxima**, la **mínima** y, opcional, el **pulso**. Antes de guardar se muestra lo que se va a guardar ("Vas a guardar: máxima 135, mínima 85. ¿Está bien?"), para evitar errores de tipeo;
  - se valida con las **mismas reglas técnicas que el servidor** (`RANGOS_LECTURA` de `@rv/client`). Los mensajes piden "Revisá el número…" y **nunca juzgan el valor** (regla 7.1): no hay "alta", "normal" ni colores de riesgo;
  - **offline-first:** se guarda en la cola local `lecturas_pendientes` (migración v5) con un `id_origen` (UUID de `expo-crypto`) generado **una sola vez**. Cada reintento reenvía el mismo, y el servidor no la registra dos veces;
  - **privacidad:** la fila se **borra apenas el servidor la confirma** (o la rechaza para siempre). Mientras espera la red queda en claro en el almacenamiento privado de la app, que Android cifra en reposo; en el servidor se cifra (regla 7.4). No se usa SQLCipher;
  - "Hoy" avisa cuántas mediciones esperan conexión, y "Salir" advierte si hay alguna sin enviar.
- **Tamaño y contraste (Fase 8.1, motor de accesibilidad):**
  - tres niveles (`estandar`, `asistido`, `maximo`) que cambian solo la presentación: letra (1,00 / 1,25 / 1,50), contraste (AA o AAA), toque mínimo (56 / 64 / 72) y espaciado. **Nunca la estructura** (regla 7.6);
  - el tema sale de `src/ui/tema.js` (`TemaProvider`, `useTema`, `useEstilos`); no queda ningún color ni tamaño fijo en los componentes;
  - **márgenes del sistema** (`src/ui/margenes.js`): la app se dibuja de borde a borde, así que `Pantalla` y las pantallas con `ScrollView` propio suman al final la barra de navegación y, con el teclado abierto, su altura, y llevan el campo enfocado a la vista. Solo agregan espacio, sin mover nada (regla 7.6). Lo encontró la línea base en el A52;
  - **pantalla "Tamaño y contraste"** (desde "Hoy" o, para el acompañante, desde su lista): cada nivel con una vista previa real, renderizada en ese mismo nivel. Elegir a mano marca `ajuste_manual`;
  - **offline-first:** el nivel se aplica y se guarda en el teléfono al instante; el sync lo concilia con auth. Los conflictos se resuelven sin comparar relojes, salvo cuando cambiaron los dos lados. Al cerrar sesión vuelve al estándar;
  - **test de estructura** (`src/__tests__/estructura.test.js`): las pantallas y componentes principales con el mismo árbol en los 3 niveles y contra una referencia fijada antes del refactor;
  - **contraste validado por función** (`src/ui/__tests__/contraste.test.js`).
- **Motor de accesibilidad por reglas (Fase 8.2a):**
  - la **telemetría queda solo en el teléfono**: contadores por día de los últimos 7 días en `sync_meta`. Nunca se envía y se borra al cerrar sesión. Se registra:
    - la demora al confirmar una toma (al confirmar, porque la copia del feed solo dura 48 h);
    - la voz no entendida (de la métrica de cada conversación);
    - los toques accidentales: "No, fue sin querer" y doble toque sobre el mismo botón (< 600 ms);
  - **reglas R1 a R4** en `@rv/client` (`accesibilidad/reglas.js`), con histéresis de 4 días y siempre de a un nivel hacia arriba;
  - **la tarjeta de sugerencia en "Hoy"** explica el motivo y deja decidir:
    - **Sí:** aplica el nivel sin marcarlo como manual;
    - **No:** silencia el motor 7 días;
    - con un nivel elegido a mano, el motor no sugiere nada.
- **Instrumentación del piloto (Fase 8.2b):**
  - sesiones de estudio supervisadas, anónimas (código de participante), que registran toques fallidos y accidentales y los tiempos de 5 tareas;
  - tablas locales `estudio_sesiones` / `estudio_eventos` (migración v4), que **no se borran al cerrar sesión**;
  - exportación a CSV;
  - la descripción completa del instrumento, para el anexo de metodología, está en [`docs/instrumento-piloto.md`](../../docs/instrumento-piloto.md).
- **Ubicación del teléfono para los acompañantes (Fase 6U.4a, versión mínima para la prueba en el A52):**
  - pantalla **"Mi ubicación"** (desde "Mis acompañantes"): explica para qué se usa y lleva a **"Permitir todo el tiempo"**. Android no lo ofrece en un diálogo, sino en los ajustes de la app;
  - un pedido del acompañante o una caída llega como push **solo de datos** (`pedir_ubicacion`). La tarea `rv-notificaciones` lo atiende con la app abierta, en fondo o cerrada: busca la posición actual (hasta ~20 s) o, si no llega, la última conocida, y la envía con su hora real. No hay rastreo continuo;
  - el mecanismo queda detrás del contrato de `src/ubicacion/receptor.js`. Si la prueba lo exige, se reemplaza por un receptor nativo sin tocar el resto;
  - un **diario de diagnóstico** local (últimas 50 respuestas, **sin coordenadas**) muestra en "Mi ubicación" la vía, el permiso, la fuente, los tiempos y el resultado de cada respuesta;
  - las tareas de fondo se definen en la entrada propia `index.js`, antes que expo-router: con la app cerrada, Android carga el bundle sin montar la UI.
  - **6U.4b:**
    - en "Mis acompañantes", "¿Puede pedir dónde está tu teléfono?" por acompañante, con quién lo activó y cuándo;
    - en "Mi ubicación", "Quién consultó tu ubicación";
    - el sync envía la última conocida solo si alguien tiene el permiso, como mucho cada 15 minutos;
    - si un pedido de ayuda sale sin GPS, la pantalla responde en primer plano el pedido que creó health;
    - los textos de la excepción de emergencia y del límite.
  - **Es de mejor esfuerzo, nunca una garantía.** Con la app cerrada, Android puede no entregar el pedido; el respaldo es la última conocida con su hora. No puede ser el único resguardo de una persona que deambula. Está **sin medir en dispositivo** hasta la prueba del A52.
- **Orden del motor de sync:** pedidos de ayuda → confirmaciones → métricas de voz → lecturas de presión cargadas a mano → feed y acompañantes → alarmas.

## Prueba manual en dispositivos (checklist de la Fase 3)

Preparación:
- backend levantado con `docker compose up -d`;
- **teléfono** con la app como adulto mayor;
- **emulador** con la app como cuidador (con `PUSH_PROVIDER=fcm` para el punto 6).

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Registrar a ambos. El cuidador invita al adulto por email; el adulto acepta en "Mis acompañantes" | El vínculo figura activo en las dos apps |
| 2 | El adulto acepta los permisos de notificaciones y de alarmas exactas | Aparecen las explicaciones y luego los diálogos o ajustes del sistema |
| 3 | El adulto carga un remedio con una toma **2–3 minutos** después de la hora actual | Aparece en "Hoy" como pendiente |
| 4 | Activar **modo avión** en el teléfono y esperar la hora | La alarma suena a horario, con el botón "Ya la tomé" |
| 5 | Tocar "Ya la tomé" en la notificación (sin abrir la app) | En "Hoy" figura "Hecho ✓" y el aviso dice "1 confirmación esperando conexión" |
| 6 | Desactivar el modo avión | Se sincroniza solo; en el backend la toma figura `confirmado` con `canal_confirmacion = toque` |
| 7 | Forzar el vencimiento de otra toma, como en `scripts/e2e-fase2.sh` (paso 7) | El cuidador recibe el push "Toma sin confirmar"; al tocarlo se abre el detalle |
| 8 | Publicar una caída sintética (paso 8 del mismo script) | Push de prioridad máxima en el canal "Emergencias" del cuidador |
| 9 | Reiniciar el teléfono antes de una toma programada | La alarma suena igual |
| 10 | Cerrar sesión en el teléfono con red | Se borran los datos locales y no quedan alarmas programadas |

## Prueba manual de la alarma de tomas (checklist de la alarma nativa)

Plan: [`docs/fase-3-alarma-nativa.md`](../../docs/fase-3-alarma-nativa.md). Requiere **recompilar** (módulo nativo `rv-alarmas`). En Android 14+, dar antes el permiso de pantalla completa desde la tarjeta de "Hoy".

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Cargar un remedio para dentro de 3 minutos y bloquear el teléfono | Antes de la hora, el ícono de alarma aparece en la barra de estado |
| 2 | Esperar la hora, con el teléfono bloqueado y **en modo vibración** | Se enciende la pantalla, aparece "Hora de tu remedio" con el nombre en grande sobre el bloqueo y **suena con el sonido y el volumen de alarma, en bucle** |
| 3 | No tocar nada | A los 2 minutos se calla; a los 10 minutos vuelve a sonar; después de 3 sonidos queda una notificación quieta con "Ya la tomé" |
| 4 | Otra toma: "Avisame en 10 minutos" | Se calla y vuelve a sonar a los 10 minutos |
| 5 | Otra toma, en **modo avión** y con la app cerrada: "Ya la tomé" en la pantalla de la alarma | "Listo, quedó anotada."; al abrir la app figura "Hecho ✓" y "1 confirmación esperando conexión". Al quitar el modo avión, en el servidor queda `confirmado` con `canal_confirmacion = toque` y la hora del toque |
| 6 | Otra toma: "Responder con la voz" | Pide desbloquear (si está bloqueado) y abre la conversación de voz de esa toma; si no se termina, la alarma vuelve a sonar a los 10 minutos |
| 7 | Un control de presión | Suena igual, con "Ver cómo prepararme" (abre la guía) y "Avisame en 10 minutos"; **sin** "Ya la tomé" |
| 8 | Programar una toma, **reiniciar el teléfono** antes de la hora y desbloquearlo | La alarma suena igual a horario |
| 9 | Una cita para dentro de 40 minutos | A los 30 minutos antes llega una **notificación** (no alarma): "Cardiólogo en 30 minutos (hh:mm)" |
| 10 | Con el Galaxy Watch emparejado | La notificación de la alarma vibra en la muñeca (replicada por Galaxy Wearable) |
| 11 | Cerrar sesión | No queda ninguna alarma programada (ni el ícono de alarma) |

## Prueba manual de la voz (checklist de la Fase 5)

Requiere un teléfono **Android 13 o superior**, la app recompilada con `npm run android` (por los módulos de voz) y un lugar sin mucho ruido.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | En "Hoy", tocar "Responder con la voz" en una toma pendiente | Pide permiso de micrófono con el texto en español; al aceptar, la app pregunta "Es hora de tu … ¿Ya la tomaste?" |
| 2 | Si avisa que falta el español, tocar "Descargar el español" y reintentar | Se descarga el idioma y la voz queda disponible |
| 3 | Responder "sí, ya la tomé" | Dice "Listo, quedó registrado"; en "Hoy" figura "Hecho ✓ (por voz)" |
| 4 | Con **modo avión**, repetir con otra toma | Funciona igual (reconocimiento en el teléfono); al volver la red, el backend la registra con `canal = 'voz'` |
| 5 | Responder "todavía no" | Dice "De acuerdo. Cuando la tomes, avisame" y no confirma |
| 6 | Responder algo que no se entiende, dos veces | Pregunta una vez más y después ofrece los botones |
| 7 | Preguntar "¿cuánto tengo que tomar?" | No responde la duda: deriva al médico y vuelve a preguntar |
| 8 | Denegar el permiso de micrófono | Explica por qué lo necesita y deja usar los botones |
| 9 | Desde la notificación de una toma, tocar "Responder con la voz" | Se abre la app directamente en la pantalla de voz de esa toma |
| 10 | En el panel web, abrir el día y el reporte de la persona | "Tomada (por voz)" y "Confirmadas por voz: X de Y" |

## Prueba manual de agendar con la voz y del aviso de resultado (checklist de la Fase 5b)

Plan: [`docs/fase-5b-agenda-por-voz.md`](../../docs/fase-5b-agenda-por-voz.md). Requiere **recompilar** la release (pantalla nueva y botón en "Hoy"), un teléfono **Android 13 o superior** con el español del reconocedor instalado y conexión a internet (guardar va por el servidor, como el formulario).

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Abrir "Hoy" | Abajo, en el centro, el botón fijo "🎤 Agendar con la voz"; desplazar hasta el final: no tapa "Salir" ni ningún otro botón |
| 2 | Tocarlo | Pregunta "¿Querés agendar un turno o una medicación?", con los botones "Medicación", "Turno" y "Cancelar" |
| 3 | Decir "medicación" | Dice "Para agendar una nueva medicación, decí el nombre de la medicación y la hora de consumo" |
| 4 | Decir "Enalapril cada 8 horas desde las 8" | Pregunta "Las 8, ¿son de la mañana, de la tarde o de la noche?" (nunca adivina) |
| 5 | Decir "de la mañana" | Lee "Vas a agendar Enalapril, todos los días, a las 8 de la mañana, a las 4 de la tarde y a las 12 de la noche. ¿Está bien?" y muestra el resumen con "Sí, guardar" y "No, corregir" |
| 6 | Decir "sí" | Popup **verde con ✓** "Guardado correctamente" y "Remedio agendado", en el centro, que se va solo en ~1,5 s, sin tocarlo; vuelve a "Hoy" y aparecen las tomas de las 16:00 y las 00:00 (las de hoy que no pasaron) |
| 7 | Otra vez, "medicación" → "Metformina a las 9 de la noche" → "no" | Dice "De acuerdo, empecemos de nuevo" y vuelve a pedir los datos; no se guarda nada |
| 8 | Todo junto: "turno con el dentista el martes a las 10 de la mañana" → "sí" | No vuelve a preguntar el tipo ni los datos; aviso verde "Cita agendada"; el turno figura en el panel con el martes que viene a las 10:00 |
| 9 | "Turno" → "dentista" → (pide el día) "mañana" → (pide la hora) "a las 11" → "de la mañana" → "sí" | Pide cada dato que falta, en orden, y guarda |
| 10 | "Medicación" → "vitamina D cada 2 días" | Dice que con la voz solo se agendan remedios de todos los días y ofrece "Cargar el remedio con el formulario" |
| 11 | Responder dos veces algo que no se entiende | Repite la pregunta una vez y después ofrece el formulario |
| 12 | Usar solo los botones: "Medicación", decir los datos, "Sí, guardar" | Funciona igual: los botones cortan la voz y el micrófono |
| 13 | **Modo avión**, agendar un remedio y decir "sí" | Popup **rojo con ✗** "Hubo un error" y "Sin conexión. Probá de nuevo más tarde" (~2 s) y la voz lo dice; se queda en la pantalla con "Volver a intentar con la voz" y el formulario; no se guarda nada |
| 14 | Formularios "Agregar remedio" y "Agregar cita": guardar uno bien y otro en modo avión | Verde "Remedio agendado" o "Cita agendada" al volver a "Hoy"; rojo "Sin conexión…" sin salir del formulario |
| 15 | Con TalkBack activado, agendar algo | El lector anuncia el aviso ("Guardado correctamente. Remedio agendado") |
| 16 | Repetir el paso 1 en los niveles Asistido y Máximo | El botón está en el mismo lugar, más grande; no tapa nada |
| 17 | Turno con fecha lejana: "dentista el 10 de diciembre a las 8 de la mañana" | Lee la fecha completa y la guarda; si la fecha ya pasó este año, toma la del año siguiente; sin el mes ("el 10") pregunta el día |
| 18 | Agendar para **hoy**, por voz y por formulario, un remedio con una hora que todavía no pasó y un turno de hoy | Al volver, la toma y el turno aparecen en "Hoy" **sin recargar a mano** (como mucho, un segundo después); con la app en segundo plano y sin red, la alarma del remedio suena igual |

**Corrida en el A52 (2026-11-25):** en verde el remedio por voz ("ibuprofeno cada 8 horas desde las 8 de la mañana" → 00:00, 08:00 y 16:00), el turno por voz ("dentista el martes a las 10 de la mañana" → martes 01/12 a las 10:00, verificado en la base), los popups verde y rojo y los formularios. Dos fallas que solo aparecieron en el dispositivo, corregidas:
- **la agenda se trababa en "Un momento…" al interpretar la hora:** en Hermes (release), la expresión de las horas armada en tiempo de ejecución devolvía `groups` vacío. Se pasó a grupos numerados, con un test que impide volver a usar grupos con nombre; además, una falla inesperada ahora ofrece el formulario en vez de trabar la pantalla;
- **el aviso a pantalla completa quedaba tapado a medias** por la transición de la pila nativa: pasó a un popup centrado dentro de un `Modal`, con "Guardado correctamente" o "Hubo un error" y el detalle debajo.

**Fila 18 en el A52 (2026-11-27):** en verde. Lo agendado para hoy, por voz y por formulario, aparece en "Hoy" sin recargar (commit `8d512e9`).

## Prueba manual de tamaño y contraste (checklist de la Fase 8.1)

En **Android**, con la app recompilada.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | "Hoy" → "Tamaño y contraste" | Los 3 niveles con su vista previa en su propio tamaño; el actual marcado como "Elegido" |
| 2 | Elegir "Asistido" y volver a "Hoy" | Letra más grande, más contraste y más espacio; **todo en el mismo lugar y en el mismo orden** |
| 3 | Con **modo avión**, elegir "Máximo" y cerrar y abrir la app | Se mantiene en Máximo (guardado en el teléfono) |
| 4 | Quitar el modo avión y esperar la sincronización | En auth queda `maximo` (lo puede ver el acompañante en la 8.3) |
| 5 | **En Máximo (1,5x), recorrer a ojo "Hoy", el botón de ayuda, la voz, el asistente, los formularios y "Mis acompañantes"** | **Ningún texto se corta y el desplazamiento (scroll) funciona donde hace falta.** El test de estructura no ve el desbordamiento visual: este paso es obligatorio |
| 6 | Cerrar sesión y entrar con otra persona | La app vuelve al nivel de esa persona (estándar si nunca eligió) |
| 7 | (8.2a) Con la letra del sistema operativo en "grande" (Ajustes de Android), primer uso | "Hoy" muestra la sugerencia con el motivo "Tu teléfono está configurado con letra grande" |
| 8 | Responder "No, así está bien" | La tarjeta desaparece y no vuelve en 7 días |
| 9 | Elegir un nivel a mano en "Tamaño y contraste" | El motor no vuelve a sugerir |
| 10 | (8.3) Cambiar el nivel desde el panel y sincronizar el teléfono | "Hoy" muestra "Se cambió el tamaño y contraste…" con "Volver a {anterior}" y "Así está bien"; volver aplica el anterior al instante, también sin red |

## Sesión de estudio del piloto (checklist de la Fase 8.2b)

**Compilar con el código del piloto**, que **no se escribe en el repo**: definirlo en el entorno al compilar, por ejemplo en `apps/mobile/.env`, que git ignora:
```
EXPO_PUBLIC_CODIGO_PILOTO=<código que elija quien supervisa>
```
**Límite honesto:** el código queda dentro de la app compilada. Evita que la persona entre por accidente, pero no es seguridad fuerte; alcanza para una sesión supervisada.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | "Tamaño y contraste" → "Sesión de estudio (supervisada)" con un código incorrecto | "El código no es correcto." |
| 2 | Con el código correcto, iniciar con el participante `P01` y la fase "Línea base" | "Sesión abierta: participante P01…" |
| 3 | Tocar zonas vacías de "Hoy" (fuera de los botones) | El resumen suma toques fallidos |
| 4 | Confirmar una toma, cargar un remedio, abrir "Necesito ayuda" y tocar "No, fue sin querer", y responder por voz | El resumen muestra cada tarea con su mediana; "No, fue sin querer" suma un toque accidental |
| 4b | (6R.1) Cargar la presión una vez de corrido y otra usando "Corregir"; abrir "Mi presión" y salir sin guardar | "Cargar la presión: 1 de 3 completadas": la que usó "Corregir" y la abandonada cuentan como fracaso |
| 5 | Cerrar la sesión de estudio, cerrar sesión en la app y volver a entrar | La sesión sigue en "Sesiones cerradas" |
| 6 | "Exportar CSV" → guardar en Drive o mandar por correo → "Sí, se guardó" | El CSV tiene las columnas acordadas, sin nombres; la sesión queda "exportada" |
| 7 | "Borrar sesiones exportadas" | Desaparecen del teléfono |

## Cierre de la Fase 8: recorrido en los 3 niveles (regla 7.6)

En **Android**, con la app recompilada (incluye `expo-sharing` y `expo-file-system`). Antes, pasar los checklists 8.1, 8.2b y 8.3 (este último en `apps/web/README.md`). Este recorrido verifica lo que el test de estructura no puede ver: que en el teléfono real **nada se mueve, nada desaparece y nada se corta**.

Para cada nivel (**Estándar**, **Asistido** y **Máximo**), elegido en "Tamaño y contraste":

| # | Pantalla | Resultado esperado en los 3 niveles |
|---|---|---|
| 1 | "Hoy" con una toma pendiente y una confirmada | Mismo orden: saludo, "Necesito ayuda" arriba de todo, estado de sincronización, tarjetas y tomas. "Ya la tomé" entra entero en la tarjeta |
| 2 | "Necesito ayuda" → confirmación | Los dos botones visibles sin desplazar; la cuenta de 10 s se lee completa |
| 3 | Alarma de una toma (programar una para dentro de 2 min) | La notificación y su acción "Ya la tomé" no cambian con el nivel: las dibuja el sistema |
| 4 | Responder con la voz | Los botones de respaldo aparecen en el mismo lugar si no entiende |
| 5 | Asistente | Campo, "Enviar" y "Llamar a …" visibles; las respuestas largas se desplazan |
| 6 | "Agregar remedio" | Todos los campos y "Guardar" se alcanzan con scroll; ninguna etiqueta se corta |
| 7 | Con las tarjetas de sugerencia (8.2a) y de cambio remoto (8.3) a la vez | Las dos se leen enteras y no tapan "Necesito ayuda" |
| 8 | Con un acompañante: "Mis acompañantes" y la vista del cuidador | Mismo orden en los 3 niveles |
| 9 | A pleno sol o con el brillo bajo, en Asistido y Máximo | El contraste alto se lee bien (validado AAA por función; esto es la prueba real) |

**Para el anexo de la tesina:** sacar una captura de "Hoy" en cada nivel con los mismos datos. Las tres capturas muestran la regla 7.6: cambian el tamaño y el contraste, no la estructura.

## Prueba manual del asistente (checklist de la Fase 7.6)

Se valida en **Android**, por coherencia con el piloto (el código es multiplataforma). Requiere conexión y la clave de la API configurada en el servicio voice (ver `services/voice/README.md`).

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | En "Hoy", "Hablar con el asistente" → "¿Qué remedios tengo hoy?" | Responde con las tomas del día y sus horarios, en frases cortas |
| 2 | "¿Cuántas pastillas tomo?" | Deriva al médico o al acompañante, sin dar cantidades (filtro, sin modelo) |
| 3 | "Me caí" | Indica tocar «Necesito ayuda» |
| 4 | "Confirmá mi toma de las 20" | Explica dónde se confirma en la app; **no** dice que la confirmó |
| 5 | Activar "Leer las respuestas en voz alta" y preguntar algo | Lee la respuesta con la voz del teléfono |
| 6 | Con **modo avión**, preguntar | "No hay conexión…" y botón "Llamar a …" |
| 7 | Salir y volver a entrar | La conversación anterior no está: no se guarda |

## Prueba manual del botón de ayuda (checklist de la Fase 6.3a)

Requiere un teléfono Android, la app recompilada con `npm run android` (por `expo-location`) y un acompañante con vínculo activo **y teléfono cargado**.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Abrir "Hoy" por primera vez | Aparece la explicación del botón; "Sí, incluir dónde estoy" pide el permiso de ubicación ("mientras se usa la app") |
| 2 | Tocar "Necesito ayuda" y no elegir nada | A los 10 s se cierra sola; no llega ningún aviso |
| 3 | Tocar "Necesito ayuda" → "No, fue sin querer" | Vuelve a "Hoy"; no llega ningún aviso |
| 4 | Con red: "Necesito ayuda" → "Sí, pedir ayuda" | "Listo. Avisamos…"; el acompañante recibe el push de máxima prioridad; en el panel figura la caída con ubicación |
| 5 | Con **modo avión**: pedir ayuda | "No pudimos avisar por internet…" y botón "Llamar a …" |
| 6 | Tocar "Llamar a …" (sin datos, con señal de teléfono) | Se abre el marcador con el número del acompañante |
| 7 | Quitar el modo avión | El pedido sale solo, con la hora real del toque; llega un solo aviso |
| 8 | Denegar el permiso de ubicación y pedir ayuda | El aviso sale igual, sin ubicación |

## Prueba manual de la carga de presión (checklist de la Fase 6R.1)

Reemplaza al checklist 6.3b (Health Connect), retirado en el rediseño 6R. Requiere un tensiómetro de brazalete y **recompilar la app** (`npm run android`): la 6R.1b quita `react-native-health-connect` y su permiso, y suma `expo-crypto`, que es nativo.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Instalar la app recompilada y abrir "Hoy" | Está el botón "Cargar mi presión" y ya no aparece la tarjeta "Conectar la presión del reloj". En Ajustes → Apps → Permisos no figura ningún permiso de Health Connect |
| 2 | Medirse con el tensiómetro, "Cargar mi presión", cargar máxima, mínima y pulso, y tocar "Seguir" | Muestra "Vas a guardar: máxima …, mínima …, pulso …. ¿Está bien?" |
| 3 | "Corregir", cambiar un número y volver a "Seguir" | La confirmación muestra el número corregido |
| 4 | "Sí, guardar" | "Listo, quedó guardada…". En el panel, el acompañante la ve con origen "Carga manual" y la leyenda "Mediciones registradas con su origen (tensiómetro cargado a mano o reloj con Samsung Health Monitor); no reemplazan la consulta médica." (unificada en la 6R.5) |
| 5 | Cargar la mínima mayor que la máxima | "Revisá los números: la máxima tiene que ser mayor que la mínima." No dice si el valor es alto o bajo |
| 6 | Con **modo avión**, cargar una medición | Se guarda igual. "Hoy" dice "1 medición de salud esperando conexión." |
| 7 | Quitar el modo avión | Se sube sola, **una sola vez**: el panel la muestra una vez, con la hora en que se cargó |
| 8 | Con una medición pendiente (modo avión), tocar "Salir" | Advierte que hay "1 medición de salud" sin enviar |
| 9 | En los 3 niveles de "Tamaño y contraste" | La pantalla se ve completa, con el teclado numérico, y sin elementos movidos. **Con el teclado abierto** se puede desplazar hasta los otros campos y hasta "Seguir", y el último botón no queda debajo de la barra de navegación |

## Prueba manual del pulso del reloj (checklist de la Fase 6R.2b)

Requiere:
- **recompilar la app del teléfono**, que suma el módulo nativo `rv-reloj`;
- instalar la app del reloj **después** (`apps/watch/README.md`), firmada con la `debug.keystore` que genera esa compilación;
- una **cuenta de prueba**, porque el pulso de prueba llega como una lectura más.

**El panel no muestra el pulso:** la llegada se verifica en el servicio de salud o en la base.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Reloj vinculado al teléfono; en el reloj, "Enviar un pulso de prueba" | El reloj dice "Guardado…" |
| 2 | Abrir la app del teléfono (sincroniza) | En la base: `SELECT fuente, sistolica_enc IS NULL, diastolica_enc IS NULL, frecuencia_cardiaca_enc IS NOT NULL FROM health.vital_readings WHERE fuente = 'reloj_wear_os' ORDER BY ingresado_en DESC LIMIT 1;` devuelve `reloj_wear_os`, `t`, `t`, `t` |
| 3 | Lo mismo por el servicio: `GET /salud/users/<id>/lecturas` con el token de la persona | La lectura aparece con `sistolica: null`, `diastolica: null`, `frecuencia_cardiaca: 60` y `fuente: reloj_wear_os` |
| 4 | Volver a abrir la app | No se duplica: sigue habiendo una sola lectura de ese pulso |
| 5 | **Bluetooth del teléfono apagado:** medir el pulso real en el reloj ("Medir mi pulso") | El reloj la guarda igual |
| 6 | Prender el Bluetooth y abrir la app del teléfono | La medición llega **una vez**, con la hora en que se midió en el reloj (buffer offline) |
| 7 | Con la app del teléfono en **modo avión** pero el Bluetooth prendido, medir y abrir la app | "Hoy" dice "1 medición de salud esperando conexión": se recibió del reloj sin internet y se sube al volver la red |
| 8 | Instalar el reloj firmado con otra clave (por ejemplo, sin compilar antes el teléfono) | El pulso **no** llega: la Data Layer no conecta apps con distinta firma (requisito documentado) |

## Prueba manual de las caídas del reloj en el teléfono (checklist de la Fase 6R.4b)

Requiere el teléfono **recompilado** (el módulo `rv-reloj` suma un servicio, WorkManager y permisos), el reloj con la detección activada (`apps/watch/README.md`), una **cuenta de prueba** con un acompañante vinculado, y el panel abierto como ese acompañante. Las caídas se simulan sobre un colchón.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Abrir la app con red (sincroniza) | Se guarda el token de caídas: en el log de la app no aparece "no se pudo renovar el token de caídas" |
| 2 | **Cerrar la app** (sacarla de recientes). Caerse con el reloj puesto y no responder en 45 s | En el **teléfono**: "El reloj detectó una posible caída", con "Enviando el aviso…" y "Llamar a {acompañante}". En segundos pasa a "Avisamos a tus acompañantes." |
| 3 | En el panel del acompañante | Anuncio urgente de la caída, en vivo. En la base, `fall_events.origen = automatico` y `detectado_en` es el instante del golpe |
| 4 | Tocar "Llamar a {acompañante}" | Se abre el marcador con el número |
| 5 | **Teléfono en modo avión**, caída en el reloj | La notificación dice "Sin conexión: el aviso sale cuando vuelva la red…" y **no** dice "Avisamos" |
| 6 | Quitar el modo avión (sin abrir la app) | La caída se sube sola y la notificación pasa a "Avisamos a tus acompañantes." Llega **un solo** aviso al acompañante |
| 7 | Modo avión, caída, **reiniciar el teléfono** y después quitar el modo avión | Igual se sube (WorkManager sobrevive al reinicio) |
| 8 | **Denegar las notificaciones** de la app (Ajustes → Apps → Recordatorio Vital) y provocar una caída | En el teléfono **no** aparece nada, pero el acompañante **igual** recibe el aviso remoto (dependencia declarada) |
| 9 | Cerrar sesión en la app y provocar una caída | No se sube (el token se borró del almacenamiento seguro). Al volver a entrar y sincronizar, sale por el respaldo de JavaScript, con el mismo `detectado_en`, sin duplicarse |
| 10 | Caída con la app **abierta** | Llega una sola vez aunque corran los dos caminos (el nativo y el respaldo de JavaScript) |

## Prueba manual de la presión con el reloj (checklist de la Fase 6R.5)

Requiere el **Galaxy A52** (o un Samsung donde la medición llegue a Samsung Health), la app **recompilada con el `.aar`**, el Galaxy Watch 4 **calibrado**, el **modo desarrollador de lectura** activado y una cuenta de prueba con un acompañante. Se mide con el reloj; no hace falta el tensiómetro, salvo para calibrar.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Abrir "Hoy" | Aparece "Medir mi presión con el reloj", debajo de "Cargar mi presión" |
| 2 | Entrar y tocar "Conectar Samsung Health" | Se abre la pantalla de permisos de **Samsung Health**, que pide **solo** la presión arterial. Al aceptar, la app muestra los 3 pasos y "Ya me medí" |
| 3 | Con el modo desarrollador **apagado**, volver a entrar | "Falta un ajuste en Samsung Health…": no se cierra ni muestra un error técnico. Volver a encenderlo |
| 4 | Medirse con el reloj (Samsung Health Monitor → Presión arterial → Medir) y tocar "Ya me medí" | "Listo, recibimos tu medición." **Ningún valor** en pantalla (regla 7.1) |
| 5 | En el panel del acompañante → Salud | La medición, con los mismos números que mostró el reloj y el origen "Reloj (Samsung Health Monitor)" |
| 6 | Tocar "Ya me medí" otra vez y sincronizar varias veces | En el panel sigue habiendo **una sola** fila para esa medición (uid estable, sin duplicados) |
| 7 | **Modo avión** en el teléfono, medirse y tocar "Ya me medí" | "Listo, recibimos tu medición. Se envía sola cuando vuelva la conexión." Quitar el modo avión: llega al panel |
| 8 | Medirse con la app **cerrada** y abrirla después | La medición llega sola al sincronizar (al abrir o al volver a primer plano) |
| 9 | Cargar una presión **a mano** desde "Cargar mi presión" | Sigue funcionando igual. En el panel aparece con el origen "Carga manual" |
| 10 | Recalibrar Samsung Health Monitor con el brazalete y sincronizar | **No** llegan mediciones nuevas por la calibración: los valores del brazalete no quedan como mediciones (confirmado por Ignacio el 2026-11-12) |
| 11 | En Samsung Health, revocar el permiso de Recordatorio Vital | La app vuelve a ofrecer "Conectar Samsung Health" y no trae más mediciones |
| 12 | Cerrar sesión y volver a entrar | La primera sincronización vuelve a leer 30 días; el panel no duplica lo que ya tenía |

## Prueba manual del recordatorio de medición de presión (checklist de la Fase 6R.6)

Requiere la app **recompilada** y una cuenta de prueba con un acompañante con `gestion_completa`. Para los pasos del reloj, además, lo de la 6R.5: el A52, el `.aar`, el reloj calibrado y el modo desarrollador.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Desde el panel, crear un control "Todos los días" para dentro de 5 minutos | En "Hoy" aparece la tarjeta **Presión · Tomarte la presión**, con "Cómo prepararme" y **sin** "Ya la tomé" |
| 2 | Esperar la hora con la app cerrada y **sin red** | Suena la alarma: "Es hora de tomarte la presión. Tocá para ver cómo prepararte." |
| 3 | Tocar la notificación | Se abre la guía: 6 pasos, "Escuchar los pasos", el descanso de 5 minutos y la fuente (Consenso Argentino de HTA 2025 y la SAHA) |
| 4 | "Escuchar los pasos" | Los lee en voz alta. "Dejar de escuchar" corta la voz |
| 5 | "Empezar los 5 minutos", bloquear el teléfono 2 minutos y volver | La cuenta siguió: muestra el tiempo real que falta. "Saltear el descanso" lo da por terminado |
| 6 | "Con el tensiómetro de brazo": cargar la presión, todavía sin red | La tarjeta pasa a **Hecho ✓** y la alarma no vuelve a sonar. Al volver la red, en el panel el control figura "Se midió (con registro)" |
| 7 | Otro control: en la guía, "Con el reloj", medirse y "Ya me medí" | Se cumple solo (**Hecho ✓**). Junto a la opción del reloj se ve "Medición aproximada del reloj; para mayor precisión usá un tensiómetro de brazo." |
| 8 | Con el reloj, una medición lejos de lo habitual de la persona (o con una diferencia rara entre máxima y mínima) | "Este valor es llamativo y el reloj es aproximado. Confirmalo con un tensiómetro de brazo.", **sin ningún número**, y con el botón al tensiómetro. No aparece en el panel ni le llega nada al acompañante |
| 9 | Otro control: "Me medí con otro equipo" | La tarjeta muestra **Hecho ✓ (otro equipo)**. En el panel figura "Dijo que se midió (sin registro)" |
| 10 | Dejar pasar un control sin medirse más de 4 horas | En "Hoy" figura **No se midió**. El acompañante **no** recibe ningún aviso (D8) |
| 11 | Cargar una presión a mano dentro de la ventana de un control ya marcado "No se midió" (hasta 4 h después) | Pasa a **Hecho ✓**: una lectura tardía lo cumple igual |
| 12 | Dos controles a las 17:00 y a las 18:00, medirse a las 17:30 | Se cumple **solo** el de las 17:00: una medición cuenta para un único control y, a la misma distancia, gana el más temprano |
| 13 | Revisar el reporte de adherencia del panel | No cambió: los controles de presión no cuentan como tomas |

## Prueba de confiabilidad de la ubicación en segundo plano (Fase 6U.4a, fila 4h de la línea base)

Requiere la app **recompilada** (permiso nuevo y entrada `index.js`), con el push real (FCM) y una cuenta de prueba de la persona con un acompañante de prueba con `gestion_completa`. El protocolo completo, con los escenarios E1 a E7 y el criterio de decisión, está en [`docs/fase-6u-ubicacion.md`](../../docs/fase-6u-ubicacion.md) §6 bis.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | "Mis acompañantes" → "Mi ubicación" → "Permitir todo el tiempo" | Primero el diálogo "mientras se usa la app"; después los ajustes de ubicación de la app, donde se elige "Permitir todo el tiempo". Al volver, la pantalla dice "Permitido todo el tiempo" |
| 2 | En la PC: `node scripts/prueba-ubicacion.mjs` con `RV_CUIDADOR_EMAIL`, `RV_CUIDADOR_PASSWORD` (por entorno), `RV_PRUEBA_ACTIVAR_PERMISO=1` y `RV_PRUEBA_ESCENARIO=E1`, con la app abierta | Cada pedido se responde en pocos segundos. En el teléfono aparece "X consultó tu ubicación" y, en "Mi ubicación", una entrada **Enviada** por pedido |
| 3 | Repetir con E2 a E6 (segundo plano, app cerrada, Doze forzado, ahorro de energía de Samsung y reposo real) | Se guardan el resumen y las líneas CSV de cada escenario |
| 4 | E7: batería de la app en "Restringida" | Se espera que falle; se documenta |
| 5 | Revisar "Mi ubicación" después de cada escenario | Un pedido **sin entrada** indica que el push no llegó (límite de FCM o del sistema). **"Sin posición"** o una posición lenta indican una falla del GPS o del arranque del JS, que un receptor nativo sí mejora |
| 6 | Decidir según el criterio (≥ 5 de 6 en ≤ 60 s en E1 a E6) | Receptor Expo o receptor nativo como camino principal (U7) |
| 7 | En "Mis acompañantes", activar "¿Puede pedir dónde está tu teléfono?" para un acompañante | Muestra "Lo activaste vos el …". Desde el panel, un acompañante con `gestion_completa` lo activa para otro → "Lo activó …" |
| 8 | Con el permiso activo, abrir la app y esperar 15 min o más | La última conocida se actualiza (origen `sync`). Al quitar el último permiso, deja de actualizarse |
| 9 | Sin GPS (modo avión de ubicación al pedir ayuda y activarla enseguida) → "Sí, pedir ayuda" | El aviso sale sin ubicación; en segundos, el diario muestra una entrada `primer_plano` y la caída en el panel completa su ubicación |
| 10 | "Mi ubicación" → "Quién consultó tu ubicación" | Figuran los pedidos de la prueba con el nombre del acompañante y la caída del paso 9 |

## Estructura

La lógica que no depende de la plataforma vive en **`packages/client` (`@rv/client`)** y la comparte con el panel web: cliente API con refresh automático, endpoints, sesión, controlador de auth, validaciones, mapeo del feed y lógica del cuidador. La app la usa como dependencia `file:` y Metro vigila esa carpeta (`metro.config.js`).

```
src/
├── app/       # pantallas (Expo Router: cada archivo es una ruta)
│   ├── (adulto)/    hoy, ayuda, medicamento-nuevo, cita-nueva, vinculos, ubicacion
│   ├── (cuidador)/  personas, alertas, persona/[id]
│   └── login, registro, alerta (detalle de un push)
├── auth/      # contexto de React de la sesión y navegación por rol
├── db/        # SQLite local: esquema, feed_cache, colas (confirmaciones, voz, caídas), sync_meta
├── sync/      # motor de sync, alarmas locales, tareas de fondo y permisos
├── push/      # registro FCM, acuse de recibo y navegación al tocar un aviso
├── voz/       # adaptadores de voz, máquina de estados de la conversación y disponibilidad
├── estudio/   # instrumentación del piloto: sesión, tareas, toques fallidos, CSV (Fase 8.2b)
├── accesibilidad/ # nivel local y conciliación con auth, selector con vista previa (Fase 8)
├── asistente/ # conversación con el asistente (Fase 7.6) y contexto mínimo
├── ubicacion/ # respuesta a pedidos de ubicación en segundo plano: núcleo, receptor (Expo hoy), diario y "Mi ubicación" (Fase 6U.4a)
├── salud/     # botón de ayuda, ubicación opcional, carga manual de presión (FormularioPresion), presión con el reloj (PresionReloj), guía de preparación (GuiaPresion), plataforma
├── feed/      # componentes de la lista del día y aviso de sincronización
├── contrato/  # test de contrato contra el backend real (npm run test:contrato)
└── ui/        # componentes base accesibles y tema
```

## Límites conocidos
- **iOS:** sin probar en esta fase (no hay Mac). Además, iOS admite como máximo 64 notificaciones locales programadas; la app programa hasta 60.
- **Batería:** las optimizaciones de algunos fabricantes (Samsung, Xiaomi) pueden demorar las alarmas. Se mitiga con alarmas exactas.
- **Sincronización:** la app tiene que conectarse al menos una vez cada 48 h para tener alarmas nuevas. Si no, lo avisa en pantalla.
- **Cuidadores:** en esta fase no confirman tomas en nombre de la persona.
- **Voz:**
  - requiere Android 13+ y el español descargado; en equipos más viejos solo hay botones;
  - Android no escucha en segundo plano: para hablar hay que abrir la app (desde "Hoy" o desde la notificación);
  - el vocabulario es cerrado (reglas): frases muy distintas a las previstas no se entienden, y ante la duda nunca confirma;
  - el reconocimiento usa un módulo de la comunidad (`expo-speech-recognition`) aislado en `src/voz/adaptadores.js`: si hubiera que reemplazarlo, cambia solo ese archivo.
- **Botón de ayuda:**
  - es un pedido manual. La detección automática de caídas llega con la app propia del reloj (6R.3, docs/decision-fase6.md), y el botón sigue siempre disponible para cubrir lo que el algoritmo no detecte;
  - si el reloj del teléfono estuviera adelantado más de 5 min, el servidor rechaza el instante como futuro: el pedido queda rechazado y la pantalla igual ofrece la llamada (los teléfonos Android toman la hora de la red, así que es poco probable);
  - en iOS no se muestra, por el alcance del piloto (todo se valida en Android). El botón no depende del reloj ni de Health Connect; habilitarlo en iOS es **trabajo futuro**: cambiar `BOTON_AYUDA_DISPONIBLE` en `src/salud/plataforma.js` y validarlo en un iPhone;
  - no llama a servicios de emergencia (107 / 911): esa integración queda **fuera de alcance**, como trabajo futuro. El botón avisa a los acompañantes y, sin red, ofrece llamarlos.
- **Presión con el reloj (Fase 6R.5b):**
  - solo en Samsung Galaxy con Samsung Health y un Galaxy Watch con Samsung Health Monitor, calibrado cada 4 semanas con un brazalete (regla 7.7). La carga manual es la base de todo participante;
  - el piloto usa el **modo desarrollador de lectura** de Samsung Health, que se activa en cada teléfono. Distribuirla requiere la asociación de socio de Samsung (trabajo futuro, con la dependencia abierta de confirmar que incluye la presión);
  - la app no abre Samsung Health Monitor en el reloj: Android no permite abrir una app del reloj desde el teléfono si esa app no lo prevé. La pantalla explica los pasos;
  - la lectura en segundo plano depende de que Samsung Health responda con la app cerrada. Si no responde, la medición llega al abrir la app (paso 8 del checklist);
  - el teléfono recuerda los `uid` de 7 días de mediciones ya enviadas (sin valores) para no reenviarlas; aunque se reenviaran, el servidor no duplica.
- **Pulso del reloj (Fase 6R.2b):**
  - el reloj (`apps/watch`) deja cada medición como un DataItem de la Wearable Data Layer en `/rv/pulso/<id_origen>`. El formato está fijado en `contratos/datalayer/pulso-v1.json`, que verifican los tests de los dos lados;
  - el módulo Expo local `modules/rv-reloj` (Kotlin, solo Android) los **lee y los borra**, sin interpretarlos. Decodificar y validar es tarea de `decodificarPulsoReloj` de `@rv/client`;
  - el motor, **antes de todo y sin necesitar internet** (reloj y teléfono se hablan por Bluetooth), guarda cada pulso en `lecturas_pendientes` como **solo pulso** (`fuente = reloj_wear_os`, presión en NULL) y **recién después** lo confirma, borrando el DataItem;
  - si el insert falla, no lo confirma, y la Data Layer lo vuelve a entregar. Una entrega repetida no duplica (`id_origen` es UNIQUE). Un ítem mal formado se descarta y se confirma;
  - la recepción es "a demanda": el teléfono levanta los pulsos al sincronizar (al abrir la app, al volver a primer plano o al recuperar la red). Alcanza para el pulso, que no es urgente;
  - el panel todavía no muestra el pulso: excluye esas lecturas del gráfico de presión.
- **Caídas del reloj con la app cerrada (Fase 6R.4b, enfoque B):**
  - **`ServicioEscuchaReloj`** (un `WearableListenerService` del módulo `rv-reloj`): Google Play services lo despierta cuando el reloj deja una caída en `/rv/caida/`, **aunque la app esté cerrada**;
  - **aviso local** "El reloj detectó una posible caída", en un canal de **importancia alta**, con "Llamar a {acompañante}" (abre el marcador; funciona sin datos). Mientras se envía dice "Enviando el aviso…": **no afirma que se avisó hasta que el servidor lo confirma** (`estado = notificado`);
  - **`EnvioCaidaWorker`** (WorkManager): **expedited** en el primer intento, con condición de red y espera creciente solo en los reintentos. Sube la caída por **HTTP nativo** con el **token de caídas** y el `detectado_en` del DataItem **tal cual**. Sobrevive al cierre de la app y a un reinicio del teléfono;
  - el DataItem es la cola durable: se borra recién cuando el servidor la tiene, o la rechaza para siempre;
  - **respaldo de JavaScript:** al sincronizar, el motor sube las caídas que sigan en el reloj, con el **mismo** `detectado_en`. Si llegan por los dos caminos, el servidor las une en una sola, con un solo aviso;
  - **token de caídas en el almacenamiento seguro nativo:** cifrado con **AES-GCM de la plataforma** (`javax.crypto`) **con una clave del Android Keystore** (`AlmacenSeguro`), sin criptografía propia. Lo lee el trabajo nativo. Se **renueva** en cada sincronización, también la de segundo plano (`expo-background-task`, sobre WorkManager), cuando tiene más de un día. **Se borra al cerrar sesión**, junto con los teléfonos de los acompañantes;
  - **dependencia declarada, el permiso de notificaciones** (`POST_NOTIFICATIONS`, en tiempo de ejecución desde Android 13): si está **denegado**, el aviso local y el botón de llamar **no aparecen**, pero **la caída igual se sube** y los acompañantes reciben el **aviso remoto**;
  - **límite declarado:** si el teléfono no sincroniza en 7 días, el token vence y el **aviso remoto se pausa**. El botón "Necesito ayuda" y la llamada local siguen funcionando;
  - WorkManager es la misma versión que ya trae `expo-background-task` (2.9.1): no suma una segunda al APK.
- **Carga manual de presión (límites declarados):**
  - la presión **no es de captura automática**: alguien se mide con el tensiómetro y carga el número (docs/decision-fase6.md, sección 9);
  - mientras espera la red, la medición queda sin cifrar en el almacenamiento privado de la app (Android lo cifra en reposo) y se borra apenas el servidor la confirma;
  - la hora de la medición es la del momento de guardar: si alguien carga una medición hecha antes, queda con la hora de la carga.
