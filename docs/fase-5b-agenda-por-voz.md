# Fase 5b: agendar por voz, aviso de resultado y atajo a la presión en el reloj

> Plan aprobado por Ignacio el 2026-11-25, antes de la Fase 9. Es una evolución de la Fase 5 (voz) con dos complementos: el aviso de resultado y el atajo del reloj a Samsung Health Monitor (Fase 6R.5).


## Contexto
Ignacio pidió tres complementos antes de la Fase 9:
1. **Agendar remedios y citas con la voz,** desde un botón fijo abajo, en el centro de "Hoy".
2. **Un aviso de resultado** que aparece y se va solo: verde con un ✓ si se guardó, rojo con una ✗ si falló.
3. **"Tomar presión arterial" en la app del reloj,** que abra Samsung Health Monitor para medir.

**Factibilidad:**
- **(1) Sí.** Ya existen el reconocimiento en el teléfono con resultados parciales (`apps/mobile/src/voz/adaptadores.js`), la voz (`expo-speech`), el intérprete por reglas en `@rv/client` (`packages/client/src/voz/interprete.js`, con `normalizar` e `interpretarRespuesta` para el sí y el no) y la máquina de estados de la conversación (`apps/mobile/src/voz/conversacion.js`). Falta un intérprete de "qué y cuándo" y una conversación nueva.
- **(2) Sí,** es solo interfaz.
- **(3) Probable, con un límite.** Abrir la app de Samsung Health Monitor desde el reloj es posible con un intent de lanzamiento (y `<queries>` en el manifiesto). Lo que **no está garantizado** es abrirla directamente en la medición de la presión: Samsung no documenta un intent público para eso. Primero se verifica con adb qué actividades exporta. Si no hay una directa, se abre su pantalla principal y la persona toca "Medir". Aclaración: "sin salir de la app" no es posible del todo, porque la medición la hace la app de Samsung (función regulada). Al terminar, el botón atrás vuelve a nuestra app.

## Reglas que se respetan
- **7.1, nunca diagnostica:** la voz solo registra lo que dice la persona. No sugiere dosis ni horarios y no juzga nada. La dosis es opcional y no se pregunta.
- **7.6, accesibilidad:** el botón nuevo es el mismo elemento, en el mismo lugar, en los 3 niveles; solo cambia su tamaño y su contraste. Se actualiza la referencia del test de estructura (cambio de diseño aprobado, no del motor).
- **Offline:** crear un remedio o una cita ya requiere red hoy, y se mantiene así. Sin red, el aviso rojo dice "Sin conexión. Probá de nuevo más tarde", y la voz lo dice también. Encolarlo offline queda como trabajo futuro, porque toca el motor de sync y el servidor.
- **Seguridad del dato:** **siempre se lee en voz alta lo entendido y se pide un "sí"** antes de guardar. Si el horario es ambiguo ("a las 8"), se pregunta "¿de la mañana o de la noche?". Nunca se adivina.

## Diseño

### A. Aviso de resultado (`AvisoResultado`)
- Componente en `apps/mobile/src/ui/components.js`:
  - banda centrada con un ícono (✓ o ✗) y un texto ("Remedio agendado", "Cita agendada", "No se pudo agendar");
  - **no depende solo del color:** lleva ícono y texto;
  - colores del tema (`useTema`) con contraste AA en los 3 niveles;
  - aparece con una animación corta (`Animated`) y se va solo: **1,5 s** el verde y **2 s** el rojo, para que dé tiempo a leerlo; no se toca para cerrar;
  - lo anuncia el lector de pantalla (`accessibilityLiveRegion` y `AccessibilityInfo.announceForAccessibility`).
- Se muestra con un contexto liviano (`AvisoProvider` y `useAviso().mostrar({ tipo, texto })`) en el layout de la app, para que el aviso sobreviva a la navegación ("guardar → volver a Hoy → se ve el verde").
- Se usa en `medicamento-nuevo.js` y `cita-nueva.js` (reemplaza el mensaje actual de éxito o error) y en la conversación de voz.

### B1. Intérprete de agenda (`packages/client/src/voz/agenda.js`, puro y con tests)
- `interpretarTipo(texto)` → `medicacion | cita | no_entendido`. Entiende "medicación", "remedio", "pastilla", "turno", "cita", "médico", "estudio" y "análisis".
- `interpretarMedicacion(texto)` → `{ nombre, horarios[], faltaPrimeraHora?, ambigua? }`:
  - **horas:** "a las 8", "8 y media", "8 y cuarto", "menos cuarto", "8:30", "20 hs", "de la mañana, tarde o noche", "mediodía", "medianoche" y números dichos con palabras (de uno a doce);
  - **varias horas:** "a las 8 y a las 20";
  - **"cada N horas"** con N ∈ {4, 6, 8, 12, 24}, que dividen el día. Se expande desde la primera hora: "cada 8 hs desde las 8" → 08:00, 16:00 y 00:00. Si no dice desde cuándo, la conversación pregunta "¿A qué hora es la primera toma?". Un N que no divide el día (por ejemplo 5) → "No entendí cada cuánto";
  - **"una vez, dos veces o tres veces por día"** → cada 24, 12 u 8 horas, con la primera hora preguntada;
  - **nombre:** el texto antes de "a las" o "cada", sin muletillas ("tomar", "el", "la");
  - salida validada con `validarMedicamento` y `normalizarHora` (`packages/client/src/validaciones.js`).
- `interpretarCita(texto, ahora)` → `{ titulo, categoria, fecha, hora, ambigua? }`:
  - **fecha:** "hoy", "mañana", "pasado mañana", "el martes" (el próximo) y "el 3 de diciembre";
  - **hora:** el mismo intérprete de horas;
  - **categoría:** inferida ("estudio", "análisis"; si no, la consulta médica);
  - validada con `validarCita` y armada con `fechaHoraLocalAISO`.
- `describir(...)` arma la lectura de confirmación ("Vas a agendar Enalapril a las 8 de la mañana, a las 4 de la tarde y a las 12 de la noche. ¿Está bien?").
- Textos nuevos en `packages/client/src/voz/textos.js`, incluidos los pedidos por Ignacio:
  - "¿Querés agendar un turno o una medicación?";
  - "Para agendar una nueva medicación, decí el nombre de la medicación y la hora de consumo".
- Tests con frases reales, como las que devolvió el reconocedor es-US en la línea base.

### B2. Conversación y pantalla
- `apps/mobile/src/voz/agenda.js`: una máquina de estados nueva, con el mismo estilo que `conversacion.js` y los mismos adaptadores `tts` y `stt`:
  1. pregunta el tipo;
  2. pide los datos;
  3. pide lo que falte (la primera hora, la mañana o la noche, el día);
  4. lee lo entendido y pide "sí";
  5. guarda con `endpoints.createMedication` o `endpoints.createAppointment`;
  6. dice el resultado y muestra el aviso.
- **Hasta 2 intentos por paso** (`MAX_INTENTOS`). Después: "Podés cargarlo con el formulario", con un botón al formulario. Un "no" en la confirmación vuelve a pedir los datos.
- Pantalla `/agendar-voz` en `(adulto)`: muestra lo que se escucha (parcial), lo entendido y los botones "Sí, guardar", "No" y "Cancelar", que también funcionan con un toque, sin voz.
- **Botón fijo "Agendar con la voz"** (ícono de micrófono y texto) abajo, en el centro de `hoy.js`:
  - posición absoluta sobre el `ScrollView`, encima de la barra de navegación (`useMargenInferior`);
  - el `ScrollView` suma un relleno inferior igual a su alto, para que no tape el último botón (la falla 1 de la línea base);
  - solo si la voz está disponible (`disponibilidad.js`, Android 13+); si no, no se muestra y quedan los formularios;
  - solo en la vista del adulto mayor.

### C. Reloj: "Tomar presión arterial"
1. **Verificación previa con adb, solo lectura:** `pm list packages | grep shealth` y `dumpsys package com.samsung.android.shealthmonitor`, para ver si hay una actividad exportada de la presión.
2. `AndroidManifest.xml`: suma `<package android:name="com.samsung.android.shealthmonitor" />` en `<queries>`.
3. `MainActivity.kt`: botón `Boton("Tomar presión arterial")` que lanza la actividad directa si existe y es exportada; si no, `getLaunchIntentForPackage`. Si la app no está instalada, muestra el mensaje "Samsung Health Monitor no está instalado en el reloj".
4. Lógica de elegir el intent en una función pura, con tests en la JVM; textos en `Textos`.
5. El valor medido sigue el camino que ya existe: Samsung Health → Samsung Health Data SDK en el teléfono (6R.5). No se agrega ningún camino de datos nuevo. Antes, en el reloj, se muestra "Cuando termines, la medición llega a tu teléfono por Samsung Health".

## Etapas (un commit por etapa, tests en verde, OK antes de cada push)
- **V.0 Documentación:** `docs/fase-5b-agenda-por-voz.md` con este plan, las decisiones y los límites; referencia en CLAUDE.md.
- **V.1 Aviso de resultado (A):** `AvisoResultado` y `AvisoProvider`; los formularios lo usan; tests (aparece, se va solo a los 1,5 y 2 s con temporizadores falsos, anuncia, estructura en los 3 niveles).
- **V.2 Intérprete (B1):** `agenda.js` en `@rv/client` y textos, con tests extensos.
- **V.3 Conversación, pantalla y botón (B2):** máquina de estados con adaptadores falsos, pantalla, botón fijo; referencia del test de estructura actualizada; contrato contra el backend real (crear un remedio "cada 8 hs" por la conversación y verificar los 3 horarios).
- **V.4 Reloj (C):** verificación con adb, manifiesto, botón, tests en la JVM.
- **V.5 Integración en dispositivo:** compilar la release del teléfono (`release.ps1`) y el APK del reloj; checklists nuevos en `apps/mobile/README.md` y `apps/watch/README.md`; corrida en el A52 y el Watch 4.

## Riesgos y límites a declarar
- **El reconocedor puede devolver los números en palabras o mal separados** ("a las ocho y media" o "830"). Se cubre con los tests sobre frases reales y con la confirmación leída; el formulario queda como respaldo.
- **Sin red no se agenda** (ya era así); se avisa en rojo y con la voz.
- **Samsung Health Monitor puede no abrir directo en la medición** y puede cambiar entre versiones: es un atajo de comodidad, no un camino garantizado.
- **La tesina** suma un párrafo en Desarrollo (voz y reloj) y una fila en Validación cuando pase el checklist.

## Verificación
- **Pruebas automáticas:**
  - `npm test` en la raíz (incluye `@rv/client`);
  - `npx jest` en `apps/mobile` (aviso, conversación, estructura en los 3 niveles);
  - `npm run test:contrato`;
  - `./gradlew :app:testDebugUnitTest` en `apps/watch`.
- **En el A52:**
  - "Agendar con la voz", luego "medicación", luego "Enalapril cada 8 horas desde las 8" → confirmación leída → "sí" → aviso verde y 3 tomas en "Hoy" (08:00, 16:00, 00:00);
  - "a las 8" → pregunta la mañana o la noche;
  - cita "dentista el martes a las 10" → aviso verde y aviso de la cita programado;
  - modo avión → aviso rojo "Sin conexión";
  - los formularios muestran el aviso;
  - en los 3 niveles, el botón no tapa nada.
- **En el Watch 4:** "Tomar presión arterial" abre Samsung Health Monitor; al medir, la lectura llega al teléfono por el camino de la 6R.5.
