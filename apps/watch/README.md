# App del reloj — Recordatorio Vital (Wear OS)

App nativa para el **Galaxy Watch 4 con Wear OS 6** (rediseño 6R, [`docs/decision-fase6.md`](../../docs/decision-fase6.md)). Kotlin y Jetpack Compose for Wear OS, en un proyecto Gradle propio, **fuera de los workspaces de npm y de la app React Native**.

- **6R.2a (esta etapa):** pulso **a demanda**.
- **6R.3a (hecha):** el detector de caídas, Kotlin puro y probado con escenarios sintéticos.
- **6R.3b (hecha):** el servicio en segundo plano, la cuenta regresiva "¿Estás bien?" y el envío al teléfono.

## Qué hace (6R.2a)
- Un botón **"Medir mi pulso"**. El sensor se enciende solo mientras mide, con Health Services en modo medición (`MeasureClient`), y se apaga al terminar o al cancelar. **No hay pulso continuo ni lectura en segundo plano** (decisión 6R.2, minimización de datos).
- **Un solo permiso: `READ_HEART_RATE`**, el permiso del sensor de pulso en Wear OS 6, pedido en tiempo de ejecución. No pide `BODY_SENSORS` ni `READ_HEALTH_DATA_IN_BACKGROUND`. `minSdk` 36: Wear OS 6 es la versión mínima soportada y la única probada.
- **Cómo se elige el valor:** se toman muestras hasta tener 5 confiables y se usa la **mediana**, que aguanta un valor aislado por movimiento.
  - Se descartan las muestras que el sensor marca como poco confiables y las que están fuera del rango técnico (20 a 250, el mismo que valida el servidor).
  - Si en 45 s no hay suficientes, dice "No se pudo medir" y **no inventa un valor**.
  - Si el reloj no está en la muñeca, lo avisa.
- **Cada medición es una lectura,** con un `id_origen` (UUID) que se genera **una sola vez**, al medir.
- La guarda como **DataItem de la Wearable Data Layer** en `/rv/pulso/<id_origen>`, con `{id_origen, frecuencia_cardiaca, medido_en, v: 1}` (contrato en `CodecPulso`).
  - El DataItem **persiste en el reloj** y se sincroniza solo cuando el teléfono vuelve a estar al alcance (buffer offline, regla 7.2).
  - El teléfono lo borra cuando ya lo guardó (6R.2b), y ese borrado es la confirmación.
- **Los textos muestran el número y nunca lo juzgan** (regla 7.1). Un test lo verifica.
- En compilaciones **debug** hay un botón **"Enviar un pulso de prueba"** (60), para probar el camino reloj → teléfono → servidor sin depender del sensor. **Usarlo solo con una cuenta de prueba**, porque llega como una lectura más. No aparece en la versión release.

## Detector de caídas (6R.3a)
`caidas/DetectorDeCaidas.kt`: un algoritmo **propio, explicable y ajustable**, sin dependencias de Android, sobre la magnitud de la aceleración. Es una máquina de estados con tres fases:
1. **Caída libre:** la magnitud baja de **0,6 g** durante al menos **40 ms**.
   - **Segunda vía:** un golpe **muy fuerte (≥ 6 g)** seguido de la inmovilidad alerta aunque no se haya medido la caída libre.
2. **Impacto:** un pico mayor a **2,5 g** dentro de **1 s** después de la caída libre.
3. **Inmovilidad:** pasado **1 s** desde el golpe, la magnitud se queda en **1 g ± 0,3 g** durante **2 s**.

Los umbrales están en `UmbralesCaida`. **Calibración en el Galaxy Watch 4 (2026-11-24)**, con el diagnóstico `RV-Caidas` (`DiagnosticoCaidas`, que resume cada movimiento brusco en el log) sobre un colchón: en la muñeca la caída libre real duró **20 a 80 ms** y el sensor entregó una muestra cada **20 a 83 ms** (no 50 Hz parejos). Con el arranque (0,5 g / 100 ms) una caída dura de **8,9 g con quietud perfecta se perdía**. Se pasó a 0,6 g / 40 ms y se sumó la vía del golpe muy fuerte (6 g). Las caídas "naturales" sobre el colchón (golpe de ~1,9 g, sin caída libre) siguen sin detectarse: el colchón amortigua y es un límite de la prueba, no del piso. Siguen siendo ajustables con el piloto.

**Límites declarados:**
- **Apunta a caídas duras.** Un desmayo lento o un deslizamiento, sin caída libre ni golpe, **no se detecta**. El respaldo es el botón "Necesito ayuda" del teléfono.
- **Solo ve aceleración:** el reloj suelto que se cae al piso tiene el mismo patrón que una caída. Lo filtra el servicio con el sensor de muñeca (6R.3b).
- **Puede perder caídas o dar falsas alarmas.** Por eso hay una cuenta regresiva para descartar (6R.3b) y el botón de ayuda siempre disponible.

**Escenarios sintéticos** (`DetectorDeCaidasTest`, una fila por test, para la tesina):

| Escenario sintético (50 Hz) | ¿Alerta? | Por qué |
|---|---|---|
| Caída real: caída libre, golpe y quietud | **Sí**, una vez, con el instante del golpe | Cumple las tres fases |
| Dos caídas separadas | **Sí**, dos veces | Después de alertar vuelve a vigilar |
| Sentarse de golpe | No | Hay golpe, pero sin caída libre previa, y después se acomoda sin quietud |
| Caminar (0,6 a 1,8 g) | No | Sus valles de 0,6 g ya cuentan como caída libre (calibración), pero nunca pasa de 2,5 g ni se queda quieto |
| Trotar (0,3 a 2,1 g) | No | Bajones demasiado breves, sin golpe fuerte y sin quietud |
| Aplaudir o golpear la muñeca | No | Picos sin caída libre |
| Apoyar el reloj en la mesa | No | Sin caída libre ni golpe |
| Caerse y levantarse enseguida | No | Falta la quietud (queda el botón de ayuda) |
| **Límite:** desmayo lento o deslizamiento | **No se detecta** | Sin caída libre ni golpe: el detector apunta a caídas duras |
| **Límite:** el reloj suelto que se cae al piso | El detector alerta | Mismo patrón; lo filtra el servicio con el sensor de muñeca (6R.3b) |
| Caída libre de 20 ms (una muestra) | No | Menos que el mínimo de 40 ms |
| Golpe muy fuerte (8,9 g) con caída libre de 20 ms y quietud (intento 3 real) | **Sí** | Vía del golpe muy fuerte (≥ 6 g) |
| Golpe muy fuerte y después se mueve | No | Falta la quietud |
| Golpe de 4 g sin caída libre | No | No llega a 6 g y no hubo caída libre |
| Golpe 1,5 s después de la caída libre | No | Fuera de la ventana de 1 s |
| Quietud interrumpida a la mitad | No | Se movió |

**Qué fase rechaza cada escenario** (tests de atribución en `DetectorDeCaidasTest`). Para cada "no alerta" se aflojan los umbrales de una fase, o de varias, y se comprueba qué hace falta para que el mismo escenario pase a alertar. Así los "no alerta" no pasan por casualidad. Aflojar una fase es: caída libre con umbral de 1,1 g y 10 ms; impacto con umbral de 1,2 g y ventana de 3 s; quietud con ±1,0 g durante 500 ms.

| Escenario | Lo rechaza | Comprobado |
|---|---|---|
| Caída libre de 20 ms | Solo la caída libre (duración mínima) | Aflojar esa fase alcanza |
| Golpe 1,5 s después | Solo el impacto (ventana) | Aflojar esa fase alcanza |
| Caerse y levantarse enseguida | Solo la quietud | Aflojar esa fase alcanza |
| Aplaudir (10 aplausos) | Solo la caída libre | Aflojar esa fase alcanza |
| Quietud interrumpida | Solo la quietud | Aflojar esa fase alcanza |
| Sentarse de golpe | La caída libre **y** la quietud | Ninguna fase sola alcanza; las dos juntas, sí |
| Desmayo lento (límite) | La caída libre **y** el impacto | Ninguna fase sola alcanza; las dos juntas, sí |
| Caminar | El impacto **y** la quietud | Con la calibración, sus valles cuentan como caída libre; ninguna de las otras dos sola alcanza, las dos juntas, sí |
| Trotar | Las tres fases | No alerta ni aflojando las tres: se aparta de 1 g más que la quietud aflojada |
| Apoyar el reloj en la mesa | La caída libre y el impacto | No alerta ni aflojando las tres: su pico (1,1 g) queda debajo del impacto aflojado |

Los umbrales se pueden calibrar, por ejemplo exigiendo 4 g de impacto.

## Servicio de detección de caídas (6R.3b)
- **Opcional, con consentimiento explícito.** En la pantalla principal, "Detección de caídas" explica qué hace y **declara los límites**:
  - no es un dispositivo médico;
  - puede no detectar una caída, sobre todo si es lenta, o avisar sin que haya una;
  - el botón "Necesito ayuda" del teléfono sigue siempre disponible;
  - el movimiento no sale del reloj;
  - gasta más batería.

  La persona elige "Activar" o "Ahora no", y puede apagarla cuando quiera. Para activarla hace falta el permiso de notificaciones: sin él no se puede preguntar "¿Estás bien?".
- **Servicio en primer plano de tipo `health`** (`ServicioCaidas`), con el aviso permanente "Detección de caídas activa". Se vuelve a activar al reiniciar el reloj, si estaba activado.
- **Sensores:**
  - el **acelerómetro estándar** a **50 Hz** con **lote por hardware** de hasta 3 s. Se prefiere la versión que despierta al procesador;
  - cada muestra entra al detector con **su propia marca de tiempo** (`event.timestamp`), no con la llegada del lote, así el lote no distorsiona las ventanas de las fases;
  - el **sensor de muñeca** (`TYPE_LOW_LATENCY_OFFBODY_DETECT`): con el reloj sacado no se alerta, y es lo que separa el reloj suelto que se cae de una caída real. Si el reloj no tuviera ese sensor, no se podría filtrar (límite declarado).
- **Permisos:**
  - `FOREGROUND_SERVICE_HEALTH`, más `HIGH_SAMPLING_RATE_SENSORS` como requisito previo del tipo `health`. Se otorga al instalar y así la detección no depende del permiso de pulso; el muestreo real es de 50 Hz;
  - `POST_NOTIFICATIONS`, `USE_FULL_SCREEN_INTENT`, `VIBRATE` y `RECEIVE_BOOT_COMPLETED`;
  - **el acelerómetro no requiere permiso de salud**: el único sigue siendo `READ_HEART_RATE`.
- **"¿Estás bien?":** vibra y pregunta, con **dos botones** ("Estoy bien" y "Necesito ayuda") en la notificación y en la pantalla, más una **cuenta regresiva de 45 s** (`ControladorAlerta.CUENTA_REGRESIVA_MS`, calibrable). La pantalla completa depende de que Wear OS la conceda; si no, queda la notificación con los botones.
  - "Estoy bien": se descarta y **no sale nada del reloj**;
  - "Necesito ayuda", o 45 s sin respuesta: se avisa;
  - una detección durante la cuenta se ignora.
- **Qué sale del reloj:** solo el evento, como DataItem urgente en `/rv/caida/<id_origen>` con `{id_origen, detectado_en, v: 1}`, donde `detectado_en` es el instante del golpe. **Nunca el acelerómetro crudo.**
  - El contrato está en `contratos/datalayer/caida-v1.json` y lo verifican los dos lados: `ContratoCaidaTest` en el reloj y `decodificarCaidaReloj` en `@rv/client`. Se comprobó que agregarle un campo al archivo hace fallar a los dos.
  - Si guardar el DataItem falla, se reintenta con el mismo evento.
  - Cómo reacciona el teléfono con la app cerrada es de la 6R.4.
- **Procesador despierto durante la cuenta regresiva:** con la pantalla apagada, un temporizador no avanza si el procesador se duerme. Por eso el servicio toma un **WakeLock parcial** (`WAKE_LOCK`, que se otorga al instalar) solo durante la cuenta y el envío, con un **tope de 60 s**, y lo suelta al resolverse. Tiene conteo de referencias: el envío de una caída no suelta el de otra que empezó después. Lo verifica el paso 8b del checklist.
- **Contadores para calibrar, solo en el reloj y nunca enviados:** detecciones, "Estoy bien", "Necesito ayuda" y sin respuesta, con "Reiniciar contadores".
- **Diagnóstico para el checklist:** si el sensor despierta al procesador, el tamaño del FIFO (el lote de 3 s son 150 muestras), si hay sensor de muñeca y si se permite la pantalla completa.

## Firma: igual que el teléfono
La Data Layer solo comunica el reloj con el teléfono si las dos apps tienen el **mismo `applicationId`** (`com.recordatoriovital.app`) y la **misma firma**.
- En desarrollo, el reloj se firma con `apps/mobile/android/app/debug.keystore`, que se genera al compilar la app del teléfono (`npx expo run:android`). **Compilá primero el teléfono.**
- Si ese archivo no existe, la compilación avisa que la Data Layer no va a conectar.

## Compilar y testear
Requiere Android Studio (SDK con la plataforma 37). Compila con el JDK 25 que trae Android Studio; si una versión futura fallara con ese JDK, apuntar `JAVA_HOME` a un JDK 21.
```bash
cd apps/watch
./gradlew :app:testDebugUnitTest   # tests en la JVM (sin reloj)
./gradlew :app:assembleDebug       # APK en app/build/outputs/apk/debug/
```

## Instalar en el Galaxy Watch 4 (depuración por Wi-Fi)
1. En el reloj: Ajustes → Información del reloj → Información de software → tocar 7 veces **Versión de software**. Se habilitan las **Opciones de desarrollador**.
2. Ajustes → Opciones de desarrollador:
   - activar **Depuración ADB** y **Depuración inalámbrica**;
   - en esta última, **Vincular nuevo dispositivo**: muestra una IP, un puerto y un código.
3. En la PC, en la misma red Wi-Fi:
   ```bash
   adb pair <ip>:<puerto-de-vinculación>    # pide el código
   adb connect <ip>:<puerto-de-depuración>
   adb devices                              # el reloj aparece en la lista
   ./gradlew :app:installDebug              # con un solo dispositivo conectado; si no: adb -s <reloj> install …
   ```

## Tests (JVM)
| Test | Qué cubre |
|---|---|
| `SelectorDePulsoTest` | Mediana, valores aislados, muestras poco confiables, extremos del rango técnico |
| `CodecPulsoTest` | Ruta y campos exactos del DataItem, hora en milisegundos, ida y vuelta, rechazo de versiones y mapas mal formados |
| `ControladorMedicionTest` | Una medición = una lectura con un id generado una vez; el sensor se apaga; fuera de la muñeca; sin muestras suficientes (con tiempo virtual); error al guardar; pulso de prueba |
| `TextosTest` | Ningún texto juzga el valor (regla 7.1); una lectura fuera de rango no se puede crear |
| `ContratoPulsoTest` | El DataItem de pulso coincide con el contrato compartido con el teléfono (`contratos/datalayer/pulso-v1.json`) |
| `DetectorDeCaidasTest` | Los 13 escenarios de la tabla del detector, qué fase (o qué fases) rechaza cada "no alerta", la alerta al completar la quietud y que los umbrales se pueden calibrar (26 tests) |
| `VigilanteDeCaidasTest` | El filtro de muñeca: el reloj suelto que se cae no alerta; sacarse el reloj a mitad del patrón lo reinicia; sin sensor de muñeca no se puede filtrar (límite) |
| `ControladorAlertaTest` | Cuenta regresiva de 45 s: sin respuesta avisa una vez, con el instante del golpe; "Estoy bien" no envía nada; "Necesito ayuda" avisa enseguida; una detección durante la cuenta se ignora; reintento con el mismo evento; los contadores (con tiempo virtual) |
| `ContratoCaidaTest` | El DataItem de caída coincide con el contrato compartido y no lleva datos del acelerómetro |
| `RelojSensorYTextosTest` | La marca de cada muestra pasa a hora de pared; los textos no juzgan; el consentimiento declara todos los límites acordados |

El reparto real reloj ↔ teléfono **solo se verifica en dispositivo**. El lado del teléfono, con DataItem sintéticos, se testea en la 6R.2b.

## Checklist en el reloj (6R.2a)
| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Instalar y abrir la app | Pide **solo** el permiso de pulso (frecuencia cardíaca). No aparece ningún otro permiso de salud |
| 2 | Denegar el permiso | "Sin permiso no se puede medir…", sin errores |
| 3 | Darlo desde los ajustes del reloj, abrir la app y "Medir mi pulso", quieto y con el reloj puesto | En menos de 45 s muestra "Tu pulso: …" y "Guardado…". El número es parecido al de la app de Samsung |
| 4 | "Medir mi pulso" con el reloj sobre la mesa | "No se detecta el reloj en la muñeca…" o "No se pudo medir…", nunca un número |
| 5 | Empezar a medir y tocar "Cancelar" | Vuelve al botón y el sensor se apaga (la luz verde de abajo del reloj se apaga) |
| 6 | Mirar los textos | Muestran el número; nunca dicen "alto", "bajo" ni "normal" |
| 7 | (6R.2b) Con el teléfono vinculado, "Enviar un pulso de prueba" | Se verifica en el checklist 6R.2b de `apps/mobile/README.md`: la lectura llega a `vital_readings` como solo pulso |
| 8 | Batería: varias mediciones en un día | El consumo no cambia de forma notable. Como no hay medición continua, se espera un impacto bajo |

## Checklist del atajo a la presión (5b)
Plan: [`docs/fase-5b-agenda-por-voz.md`](../../docs/fase-5b-agenda-por-voz.md). Requiere Samsung Health Monitor instalado y calibrado en el reloj (6R.5).

| # | Paso | Resultado esperado |
|---|---|---|
| 0 | **Antes de compilar**, con el reloj por adb: `adb shell cmd package query-activities -a android.intent.action.MAIN com.samsung.android.shealthmonitor` y `adb shell dumpsys package com.samsung.android.shealthmonitor` | Anotar si hay una actividad **exportada** de la presión. Si la hay, declararla en `ACTIVIDAD_PRESION` (`presion/AtajoPresion.kt`) y recompilar; si no, se usa la pantalla principal. **Resultado (2026-11-25, Watch 4):** solo `MainActivity` está exportada; la presión expone tiles y una acción de modo tienda protegida por firma → `ACTIVIDAD_PRESION = null` |
| 1 | Abrir la app del reloj | Debajo del pulso, "Tomar presión arterial" y el aviso de medición aproximada |
| 2 | Tocarlo | Se abre Samsung Health Monitor (en la medición, o en su pantalla principal si no hay actividad directa) |
| 3 | Medir la presión en Samsung Health Monitor y volver con atrás | Se vuelve a la app del reloj |
| 4 | En el teléfono, abrir "Medir mi presión con el reloj" | La medición llega por el camino de la 6R.5, con el aviso permanente de medición aproximada |
| 5 | Desinstalar o deshabilitar Samsung Health Monitor (si se puede) y tocar el botón | "Samsung Health Monitor no está instalado en el reloj." |

## Checklist de detección de caídas (6R.3b)
Usar un colchón o un sillón para las caídas simuladas: **nunca una caída real**.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Abrir la app → "Detección de caídas" | Se ve el consentimiento con todos los límites. "Activar" pide el permiso de notificaciones |
| 2 | Denegar las notificaciones | "Sin permiso de notificaciones…" y la detección no se activa |
| 3 | Activarla | Aparece el aviso permanente "Detección de caídas activa" |
| 4 | Mirar el **diagnóstico** | Anotar si el sensor despierta al procesador, el FIFO (tiene que ser ≥ 150 para no perder el golpe en un lote de 3 s), si hay sensor de muñeca y si hay pantalla completa |
| 5 | Con el reloj puesto y la pantalla apagada, dejarse caer sobre el colchón y quedarse quieto | En pocos segundos vibra y pregunta "¿Estás bien?". **Anotar la demora** (golpe → vibración): es la latencia del lote |
| 6 | "Estoy bien" | Se cierra; el contador "Estoy bien" suma 1; en el teléfono no llega nada |
| 7 | Repetir la caída y tocar "Necesito ayuda" | El contador suma 1; el DataItem queda en el reloj (se verifica de punta a punta en la 6R.4) |
| 8 | Repetir y no responder | A los 45 s se cierra sola; el contador "Sin respuesta" suma 1 |
| 8b | **Vencimiento sin interacción, con la pantalla apagada y el reloj en reposo:** provocar la detección, no tocar nada, dejar que la pantalla se apague y el reloj quede quieto. Medir con un cronómetro | El aviso sale **a los 45 s y no más tarde**, sin abrir la app ni encender la pantalla: el contador "Sin respuesta" suma 1 y el DataItem queda guardado. El temporizador y el envío corren en el servicio, no en la pantalla de Compose |
| 9 | Sacarse el reloj y dejarlo caer sobre el colchón | **No pregunta** (filtro de muñeca) |
| 10 | Caminar, sentarse de golpe y aplaudir durante unos minutos | No pregunta (si pregunta, anotar el movimiento: es una falsa alarma para calibrar) |
| 11 | Reiniciar el reloj | La detección vuelve a estar activa sola |
| 12 | "Apagar" | Desaparece el aviso permanente y no vuelve a preguntar |
| 13 | Batería: un día completo con la detección activa | Anotar el consumo comparado con un día sin la detección |
| 14 | Calibración | Con los contadores y las anotaciones de los pasos 5 y 10, decidir si ajustar `UmbralesCaida` o la cuenta regresiva |
