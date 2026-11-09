# App del reloj — Recordatorio Vital (Wear OS)

App nativa para el **Galaxy Watch 4 con Wear OS 6** (rediseño 6R, [`docs/decision-fase6.md`](../../docs/decision-fase6.md)). Kotlin y Jetpack Compose for Wear OS, en un proyecto Gradle propio, **fuera de los workspaces de npm y de la app React Native**.

- **6R.2a (esta etapa):** pulso **a demanda**.
- **6R.3:** detección de caídas.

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
