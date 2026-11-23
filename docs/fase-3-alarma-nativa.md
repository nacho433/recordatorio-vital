# Alarma nativa para tomas y controles de presión (evolución de la Fase 3)

Aprobado por Ignacio el 2026-11-23, durante la línea base en el Galaxy A52 (fila 1).

## Motivo
En la fila 1, la toma de las 20:14 llegó sin red y "Ya la tomé" funcionó, pero llegó como una **notificación**: suena y vibra una sola vez, con el sonido de notificación. Un adulto mayor no mira el teléfono todo el tiempo; si no lo tiene a mano, se la pierde. El recordatorio tiene que comportarse como **la alarma del despertador**.

## Qué ve y oye la persona
- A la hora de una toma o de un control de presión, aunque el teléfono esté bloqueado: se **enciende la pantalla**, aparece una pantalla completa **sobre el bloqueo** con el título y el nombre en letra grande, y **suena en bucle con el sonido de alarma** (volumen de alarma) y vibra hasta que la persona responde.
- Botones, grandes:
  - **toma:** "Ya la tomé", "Avisame en 10 minutos" y "Responder con la voz";
  - **control de presión:** "Ver cómo prepararme" y "Avisame en 10 minutos".
- Ícono de alarma en la barra de estado, como el despertador.
- **Sin respuesta:** suena **2 minutos**, se calla y **vuelve a sonar a los 10 minutos**, hasta **3 veces** en total; después queda una notificación quieta. El aviso de toma omitida al acompañante no cambia (servidor).
- **Citas:** siguen como **notificación** (un aviso no debería sonar como despertador). Se suma un aviso **30 minutos antes**, para que la persona tenga tiempo de salir: quedan 24 h, 2 h y 30 min (`APPOINTMENT_NOTICES_H` en `reminders`, sin migración).
- **Reloj:** el Galaxy Watch replica las notificaciones del teléfono (Galaxy Wearable), así que la alarma **vibra en la muñeca** sin código propio. Que suene como alarma en el reloj queda como trabajo futuro.

## Diseño
### Módulo nativo `modules/rv-alarmas` (Kotlin, Expo Modules, como `rv-reloj`)
- **Programación:** `AlarmManager.setAlarmClock` (exacta, funciona en Doze, ícono de alarma). Cada alarma se guarda en el teléfono (`SharedPreferences`) para **reprogramarla al reiniciar** (receptor de `BOOT_COMPLETED`).
- **Al sonar:** una notificación de categoría alarma con *full-screen intent*, en un canal propio con sonido de alarma (`USAGE_ALARM`) en bucle (`FLAG_INSISTENT`), y la pantalla `AlarmaActivity` sobre el bloqueo (`showWhenLocked`, `turnScreenOn`), con letra grande fija (es nativa: no usa los niveles del tema).
- **Reintentos:** al apagarse sin respuesta, se programa la próxima a los 10 min, hasta 3 sonidos. "Avisame en 10 minutos" programa una nueva a los 10 min.
- **"Ya la tomé":** se guarda primero en el teléfono (no se pierde con la app cerrada y sin red) y se lanza una tarea *headless JS* de React Native que llama a `motor.confirmar(id, 'toque')`: cola offline y subida con red, como hoy. Si la tarea no llega a correr, el motor recoge las confirmaciones guardadas al abrir la app y en la sincronización de fondo (mismo patrón que el pulso del reloj).
- **"Responder con la voz"** y **"Ver cómo prepararme"** abren la app en `/voz/<id>` y `/medir-presion/<id>`.

### JS
- `src/sync/alarmas.js` conserva su interfaz (`configurar`, `reprogramar`, `cancelar`, `cancelarTodas`). En Android, tomas y controles van al módulo nativo; las citas siguen con expo-notifications. El motor de sincronización no cambia.
- **Permiso de pantalla completa** (`USE_FULL_SCREEN_INTENT`): en Android 14+ se da a mano; la app lo explica y lleva al ajuste, como las alarmas exactas. En Android 13 (A52) viene dado.

## Etapas (un commit cada una, tests en verde)
- **A1:** módulo nativo (programación, guardado y reinicio, notificación y pantalla, sonido, reintentos) con tests de JVM de la lógica pura.
- **A2:** integración JS (elección nativo/expo, confirmación *headless*, recolección, enlaces, permiso) con tests; aviso de cita 30 min antes en `reminders`.
- **A3:** checklist de dispositivo en `apps/mobile/README.md`, CLAUDE.md, recompilación y prueba en el A52. Después se repiten las filas 1, 2, 4g y 10 de la línea base.

## Riesgos y límites (a declarar)
- Android 14+ sin el permiso de pantalla completa: la alarma **suena en bucle igual**, pero se ve como notificación.
- "No molestar": las alarmas suenan en el modo normal (están permitidas por defecto); con "silencio total" elegido por la persona, no.
- Nada del servidor cambia salvo el aviso de cita de 30 min: tomas, `canal_confirmacion = 'toque'`, escalamiento y regla 7.2 (offline) siguen igual.
