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

### Activar el push real (FCM)
1. `google-services.json` en `apps/mobile/` y volver a compilar (`npm run android`).
2. La clave de la cuenta de servicio en `secrets/firebase-service-account.json`, en la raíz del repo (está en `.gitignore`).
3. En `services/notifications/.env.example`, cambiar `PUSH_PROVIDER=fcm` y reiniciar: `docker compose up -d notifications`.

Sin estos pasos, la app funciona igual: los recordatorios son locales y el backend usa el push simulado (stub).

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
- **Presión del reloj vía Health Connect (Fase 6.3b, solo Android):**
  - una tarjeta en "Hoy" explica en lenguaje simple qué se comparte (con la leyenda "no reemplaza un tensiómetro ni la consulta médica"), guía a instalar Health Connect si falta y deja posponerlo ("Ahora no");
  - se pide **un solo permiso**: leer presión arterial. La app no muestra ni interpreta valores; los ve el acompañante en el panel;
  - solo se toman lecturas de **Samsung Health** (`dataOrigin`), validadas con las mismas reglas técnicas que el servidor; las inválidas se descartan para no trabar la subida;
  - **lectura incremental:** la primera vez, los últimos 30 días; después se relee una ventana de 7 días desde la última marca (`sync_meta`) y se envían solo los registros agregados después de esa marca (`lastModifiedTime`). Así entran también las mediciones que el reloj pasa a Health Connect horas más tarde, sin reenviar las ya subidas; el servidor es idempotente por `hc_record_id`;
  - **no hay tabla local para las lecturas:** Health Connect es el almacén del teléfono. Sin red, la marca no avanza y se reintenta.
- **Tamaño y contraste (Fase 8.1, motor de accesibilidad):**
  - tres niveles (`estandar`, `asistido`, `maximo`) que cambian solo la presentación: letra (1,00 / 1,25 / 1,50), contraste (AA o AAA), toque mínimo (56 / 64 / 72) y espaciado. **Nunca la estructura** (regla 7.6);
  - el tema sale de `src/ui/tema.js` (`TemaProvider`, `useTema`, `useEstilos`); no queda ningún color ni tamaño fijo en los componentes;
  - **pantalla "Tamaño y contraste"** (desde "Hoy" o, para el acompañante, desde su lista): cada nivel con una vista previa real, renderizada en ese mismo nivel. Elegir a mano marca `ajuste_manual`;
  - **offline-first:** el nivel se aplica y se guarda en el teléfono al instante; el sync lo concilia con auth. Los conflictos se resuelven sin comparar relojes, salvo cuando cambiaron los dos lados. Al cerrar sesión vuelve al estándar;
  - **test de estructura** (`src/__tests__/estructura.test.js`): 9 pantallas y componentes con el mismo árbol en los 3 niveles y contra una referencia fijada antes del refactor;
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
- **Orden del motor de sync:** pedidos de ayuda → confirmaciones → métricas de voz → lecturas de presión → feed y acompañantes → alarmas.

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

## Prueba manual de la presión del reloj (checklist de la Fase 6.3b)

Requiere un **Galaxy Watch 4 o posterior** con Samsung Health Monitor (calibrado en las últimas 4 semanas), un teléfono Android con Samsung Health y Health Connect, y la app recompilada con `npm run android`.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Verificar que Samsung Health Monitor esté disponible en el país para tu modelo de reloj | La app de presión abre en el reloj (si no, no hay lecturas que probar: ver Límites) |
| 2 | En Samsung Health, activar la sincronización con Health Connect | La presión aparece en Health Connect → Datos → Presión arterial |
| 3 | En "Hoy", tarjeta de la presión → "Permitir leer la presión" | El diálogo de Health Connect pide **solo** "Presión arterial" (lectura); al aceptar, figura "Presión del reloj conectada." |
| 4 | Medir la presión con el reloj y abrir la app | La lectura llega al servidor; en el panel la ve el acompañante con la leyenda |
| 5 | Medir con **modo avión**, abrir la app y después quitar el modo avión | Al volver la red se sube la lectura pendiente, una sola vez |
| 6 | En un teléfono sin Health Connect (Android 13 o anterior) | La tarjeta ofrece "Instalar Health Connect" y abre la tienda |
| 7 | Tocar "Ahora no" | La tarjeta se reduce a "Conectar la presión del reloj" |
| 8 | Quitar el permiso desde Health Connect | La app vuelve a ofrecer conectarla; el resto del sync sigue funcionando |

## Estructura

La lógica que no depende de la plataforma vive en **`packages/client` (`@rv/client`)** y la comparte con el panel web: cliente API con refresh automático, endpoints, sesión, controlador de auth, validaciones, mapeo del feed y lógica del cuidador. La app la usa como dependencia `file:` y Metro vigila esa carpeta (`metro.config.js`).

```
src/
├── app/       # pantallas (Expo Router: cada archivo es una ruta)
│   ├── (adulto)/    hoy, ayuda, medicamento-nuevo, cita-nueva, vinculos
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
├── salud/     # botón de ayuda, ubicación opcional, Health Connect (adaptador, lecturas, tarjeta), plataforma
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
  - es un pedido manual, no una detección automática de caídas (Health Connect no tiene ese dato);
  - si el reloj del teléfono estuviera adelantado más de 5 min, el servidor rechaza el instante como futuro: el pedido queda rechazado y la pantalla igual ofrece la llamada (los teléfonos Android toman la hora de la red, así que es poco probable);
  - en iOS no se muestra, por el alcance del piloto (todo se valida en Android). El botón no depende del reloj ni de Health Connect; habilitarlo en iOS es **trabajo futuro**: cambiar `BOTON_AYUDA_DISPONIBLE` en `src/salud/plataforma.js` y validarlo en un iPhone;
  - no llama a servicios de emergencia (107 / 911): esa integración queda **fuera de alcance**, como trabajo futuro. El botón avisa a los acompañantes y, sin red, ofrece llamarlos.
- **Presión del reloj (decisiones de privacidad, mínimo de permisos):**
  - solo se sincroniza **con la app abierta**: no se pide `READ_HEALTH_DATA_IN_BACKGROUND` (la tarea de fondo saltea Health Connect). Health Connect conserva las mediciones, así que no se pierden: llegan cuando la persona abre la app;
  - **no se envía pulso**: no se pide `READ_HEART_RATE` y el registro de presión de Health Connect no lo trae (`frecuencia_cardiaca_enc` queda vacía);
  - solo Samsung Health como origen; otras apps que escriban presión en Health Connect se ignoran;
  - la presión del reloj **no es de grado médico** (regla 7.5) y Samsung Health Monitor depende del país y del modelo: hay que verificarlo en Argentina;
  - el aviso de privacidad que Health Connect abre desde su diálogo de permisos lleva a la pantalla principal de la app; una política de privacidad propia queda para la publicación (Fase 9).
