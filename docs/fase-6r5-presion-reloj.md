# Plan 6R.5 y 6R.6 — Presión desde el reloj y recordatorio de medición

**Estado:** APROBADO por Ignacio el 2026-11-12, con los ajustes de abajo. La 6R.6 sigue esperando las columnas de la tabla (D7).
**Fecha:** 2026-11-12

> **Ajustes al aprobar** (la decisión completa está en [`docs/decision-fase6.md`](decision-fase6.md) §13, que manda sobre este plan):
> - **Rol de cada fuente:** la carga manual es la **base garantizada** y la presión automática por SDK es el **agregado** en los Samsung compatibles.
> - **Reglas 7.5 y 7.7:** la redacción vigente es la de §13.3, que agrega que la app **no es un dispositivo médico**. La de la sección 2 de este plan queda como propuesta original.
> - **D2:** la tendencia usa una **serie continua de una sola fuente**, la de la lectura más reciente, en lugar de "la fuente con más lecturas".
> - **D6, corrección:** la cola local tiene un CHECK de `fuente`. Hace falta una **migración local v6** que solo amplía su vocabulario.
> - **Tiempo:** la conversión entre hora local e instante usa el `zoneOffset` de cada lectura. Los horarios de la 6R.6 usan la zona horaria del usuario que guarda `auth`.
> - **Escalabilidad y límites:** el piloto usa el modo desarrollador en cada teléfono; producción, la asociación de socio, con la dependencia abierta de confirmar que incluye la presión (§13.4 y §13.6).
> - **La falla del A55 está en la sincronización de Samsung,** una capa distinta y anterior al SDK.
**Relación:** modifica la decisión del rediseño 6R ([`docs/decision-fase6.md`](decision-fase6.md)) solo en lo que toca a la presión arterial. Las caídas y el pulso del reloj (6R.2 a 6R.4) **no cambian**.

---

## 1. Por qué se reabre la decisión

El rediseño 6R (2026-11-08) dejó la presión por **carga manual** porque la ruta Samsung Health Monitor + Health Connect "andaba mal". Ignacio necesita que la presión se obtenga **desde los dispositivos**, sin tipear valores.

La prueba del 2026-11-11 y 2026-11-12 mostró que **la falla era el teléfono, no el camino**, y encontró una vía mejor que Health Connect:

| Paso | Resultado |
|---|---|
| Medición en el Galaxy Watch 4 con Samsung Health Monitor (calibrado con brazalete) | ✅ |
| La medición aparece en Samsung Health del teléfono | ✅ casi al instante en el **Galaxy A52 (SM-A525M, Android 13)**; en el A55 no llegaba |
| Una app propia la lee con el **Samsung Health Data SDK v1.1.0**, en modo desarrollador de lectura | ✅ medición de las 14:55, leída a las 14:56 |

**Qué entrega cada lectura:**
- sistólica y diastólica (`Float`, mmHg) y pulso (`Int`, opcional);
- `startTime` con `zoneOffset`;
- un `uid` único;
- app de origen `com.samsung.android.shealthmonitor`.

La presión media llega en 0 y no se usa.

**Hallazgo para el diseño:** el dispositivo figura como el teléfono (`MOBILE`), no como el reloj, porque quien guarda el dato es la app de Samsung Health Monitor del teléfono. Por eso se filtra por la **app de origen** (`ReadSourceFilter.fromApplicationId`) y no por el tipo de dispositivo.

**Por qué el Data SDK y no Health Connect:** lee directo de Samsung Health, sin el salto de sincronización a Health Connect, y no necesita la app de Health Connect ni sus permisos.

---

## 2. Reglas que cambian (redacción propuesta, para revisar palabra por palabra)

### Regla 7.5 — redacción nueva propuesta

> **7.5 — Origen de los signos vitales.** El sistema no calcula ni estima la presión arterial por su cuenta. La presión proviene de **una de dos fuentes, siempre almacenada con su procedencia**:
> (a) la **medición del Galaxy Watch con Samsung Health Monitor**, un algoritmo de Samsung con aprobación regulatoria, calibrado por el usuario con un tensiómetro de brazalete cada 4 semanas, y leída desde Samsung Health con el Samsung Health Data SDK; o
> (b) la **medición oscilométrica de un tensiómetro de brazalete**, ingresada a mano, que queda como respaldo.
> El pulso y las caídas se obtienen de la app propia en el Galaxy Watch (Wear OS), con las APIs estándar de Android. La entrada de presión sigue siendo de **fuente agnóstica**: puede sumarse en el futuro un tensiómetro Bluetooth que implemente el perfil estándar de presión de Bluetooth SIG, sin cambiar el resto del sistema. El sistema nunca diagnostica (regla 7.1): solo registra, detecta tendencias y sugiere consultar a un profesional.

### Regla 7.7 — redacción nueva propuesta

> **7.7 — Alcance de plataforma.** Las funciones de **caídas y pulso** requieren el Galaxy Watch con Wear OS. La **presión automática** requiere un teléfono Samsung Galaxy con Samsung Health y un Galaxy Watch compatible con Samsung Health Monitor. La **carga manual** funciona en cualquier teléfono y queda como respaldo.

**Cómo se defiende ante el tribunal:**
- el valor lo produce un algoritmo de Samsung con aprobación regulatoria, no uno propio;
- se guarda con su procedencia;
- el sistema no diagnostica;
- la carga manual queda como respaldo independiente de la marca.

---

## 3. Decisiones que tiene que tomar Ignacio

| # | Decisión | Recomendación |
|---|---|---|
| D1 | Valor nuevo de `fuente` | `samsung_health_monitor`: nombra a quien produce el dato, que es lo relevante para la trazabilidad. El SDK es solo el camino de lectura. El test de la 6R.0 que hoy **rechaza** ese valor se actualiza. |
| D2 | ¿La tendencia (7.5) mezcla fuentes? | **No: se calcula por fuente.** Dos métodos de medición distintos tienen sesgos distintos, y si la persona cambia de fuente podría aparecer una "tendencia" falsa. Si la ventana tiene lecturas de las dos fuentes, se usa la que tiene más lecturas. |
| D3 | `minSdk` de la app (hoy 26), porque el SDK exige 29 | **Subir a 29 (Android 10, 2019).** Es lo simple y seguro. La alternativa, `tools:overrideLibrary` con una guarda en tiempo de ejecución, conserva Android 8 y 9, pero suma un riesgo de cierre si la guarda falla. |
| D4 | ¿Dónde se guarda el `.aar` de Samsung? | **Fuera del repositorio** (en `.gitignore`), con instrucciones de descarga en el README. Antes hay que revisar la licencia del SDK, porque puede no permitir redistribuirlo. |
| D5 | ¿Cuándo se lee Samsung Health? | Al abrir la app, al volver de Samsung Health Monitor y en la sincronización de segundo plano. La lectura es incremental: se relee una ventana de 7 días desde la última marca, como hacía la 6.3b. |
| D6 | ¿Pasa por la cola local `lecturas_pendientes`? | **Sí.** La tabla ya tiene `fuente` y `id_origen`, así que **no hace falta migración local**. El `id_origen` es el `uid` de Samsung Health, y el reintento no duplica. |
| D7 | Columnas de la tabla de controles programados (6R.6) | **Las define Ignacio.** Hay un borrador en la sección 5 solo como punto de partida. |
| D8 | ¿El recordatorio de medición escala al acompañante si no se mide? | **No en esta etapa.** No es una toma de medicación, y escalarlo agrega ruido. Puede sumarse después. |
| D9 | ¿Guía de preparación también en el reloj? | **No en esta etapa.** La notificación del teléfono ya se repite en el reloj, y la guía queda en el teléfono. La guía propia en el reloj queda como trabajo futuro. |

---

## 4. Etapa 6R.5 — La presión llega sola desde el reloj

### 6R.5a — Servidor y contrato (un commit)
- **Migración** `services/health/migrations/1700000000011_health_fuente_shm.sql`: amplía el CHECK de `fuente` con `samsung_health_monitor`. No toca datos ni columnas.
- **`esquemas.py`:**
  - `fuente` acepta `samsung_health_monitor`;
  - exige la presión completa (sistólica y diastólica);
  - el pulso es opcional;
  - usa los mismos rangos que la carga manual (`RANGOS_LECTURA`).
- **Leyenda y origen:**
  - la leyenda general pasa a un texto neutro: "Mediciones registradas; no reemplazan la consulta médica";
  - cada lectura muestra su origen:
    - "Medida con el reloj (Samsung Health Monitor)";
    - "Cargada a mano desde un tensiómetro".
- **Tendencia por fuente (D2):** el cálculo se separa por fuente. Los tests verifican que un cambio de fuente no genera una alerta.
- **`@rv/client`:** el valor nuevo de fuente y las etiquetas. El contrato verifica que el servidor acepta el valor nuevo.
- **Tests:**
  - el vocabulario nuevo;
  - el rechazo de una lectura `samsung_health_monitor` sin presión;
  - la idempotencia por `id_origen`;
  - la tendencia por fuente.

### 6R.5b — La app lee Samsung Health (un commit)
- **Módulo Expo local nuevo, `apps/mobile/modules/rv-samsung-salud`** (Kotlin), separado de `rv-reloj`, para que la dependencia de Samsung quede aislada y se pueda quitar sin tocar nada más. Es delgado:
  - `disponible()`: hay Samsung Health instalado, en una versión compatible;
  - `pedirPermiso()`: solo `BLOOD_PRESSURE` de lectura (minimización);
  - `leerPresion(desde)`: filtra por la app de origen `com.samsung.android.shealthmonitor` y devuelve `{uid, sistolica, diastolica, pulso, medido_en}`.
- **Dependencias** (D3, D4): el `.aar` del SDK, `gson 2.9.0`, el plugin `kotlin-parcelize` y data binding. Las cuatro las exige el SDK, porque el `.aar` local no declara sus dependencias.
- **Motor de sincronización:** un paso "recibir de Samsung Health" que encola en `lecturas_pendientes` (D6) y no necesita red para leer.
- **Pantalla "Mi presión":**
  - una tarjeta "Conectar Samsung Health" que pide el permiso, con su explicación;
  - el botón "Medir con el reloj", que abre Samsung Health Monitor (si no se puede abrir, indica cómo hacerlo en el reloj);
  - la carga manual sigue disponible.
- **Plataforma:** solo Android con Samsung Health. En cualquier otro teléfono la tarjeta no aparece y queda la carga manual.
- **Tests:**
  - en Kotlin: el mapeo del punto de Samsung al objeto de la app, con datos sintéticos;
  - en JS: el motor, con el módulo simulado (duplicados, ventana incremental, fallos).
- **Hay que recompilar** la app.

---

## 5. Etapa 6R.6 — Recordatorio de medición de presión

### Modelo de datos (columnas a definir por Ignacio, D7)
Borrador, **solo como punto de partida**:
- tabla `reminders.controles_presion`:
  - `id`, `user_id`, `hora TIME`;
  - `cada_n_dias SMALLINT` (1 = todos los días, 2 = día por medio…) **o** `dias_semana SMALLINT[]`, como en los horarios de medicación;
  - `fecha_inicio DATE`, `activo BOOLEAN`, `created_at`;
- `reminder_instances.tipo_origen` suma `medicion_presion`;
- `canal_confirmacion`: definir si suma `automatico`, para cuando la lectura llega sola desde el reloj.

### Comportamiento
- La **frecuencia la indica el médico** y la carga la persona o un acompañante con `gestion_completa`. El sistema nunca la sugiere (regla 7.1).
- **Alarma local offline** como las tomas (regla 7.2): "Es hora de tomarte la presión".
- **Guía de preparación** en el teléfono, con lectura en voz alta opcional:
  - qué evitar 30 minutos antes;
  - cómo sentarse y cómo apoyar el brazo;
  - **5 minutos de reposo con cuenta regresiva**;
  - no hablar ni moverse durante la medición.

  El texto se toma de una guía reconocida y **se cita**. La fuente se verifica antes de escribirlo.
- **Cumplido:** el recordatorio queda cumplido cuando llega una lectura de presión dentro de su ventana, desde el reloj o cargada a mano. Lo resuelve la app al guardar la lectura, sin cruzar el esquema `health` (regla 3) y sin un evento nuevo en el bus.
- **No afecta la adherencia a la medicación:** los reportes y el modelo de la Fase 7 siguen contando solo `medicacion`.
- **No escala** al acompañante (D8).
- **Panel:** configurar el control y ver si la medición se hizo.

### Commits
- **6R.6a:** migración, servidor y `@rv/client` (generación de instancias de `medicion_presion`, endpoints, tests).
- **6R.6b:** app y panel (alarma, guía, cumplido automático, configuración, tests).

### Decisiones de Ignacio al aprobar la 6R.6 (2026-11-14)
- **Tabla `reminders.controles_presion`:** columnas definidas por Ignacio, aplicadas sin cambios en la migración `1700000000012`. El borrador de arriba queda como historial.
- **A1, ventana:** cumple el control una lectura cuyo **`medido_en`** está entre 60 min antes y 4 h después de la hora; la hora de sincronización no cuenta. `VENTANA_MEDICION` en `@rv/client`, con el mismo valor que el job de omisión.
- **A2, vencimiento:** el job de omisión **ramifica por `tipo_origen`**. Un control sin medición pasa a `omitido` 4 h después, **en silencio**: nunca `toma_omitida` y ningún aviso al acompañante (D8). El panel muestra "No se midió". Una lectura tardía con `medido_en` en la ventana igual lo cumple.
- **A3, canal:**
  - `automatico` es la medición **con registro**;
  - `toque` y `voz` son autorreporte ("medido en otro equipo"), **sin registro**;
  - el panel y el análisis los distinguen, y en el piloto solo `automatico` cuenta como medición con dato.
- **A4:** `AUTOMATICO` se suma a `CONFIRM_CHANNEL` de `@rv/shared`. El servicio lo rechaza para `medicacion` (400): un remedio nunca se da por tomado solo.
- **Aislamiento de la adherencia:** una medición confirmada no publica `toma_confirmada`, y todo lo de adherencia filtra `tipo_origen = 'medicacion'`. Lo verifican los tests de `reminders` y el contrato.
- **"Cada N días":** se cuenta por fecha ISO local, con el mismo recorrido de días que los remedios (`dailyOccurrences` y `localTimeToInstant`). El test incluye el cambio de horario de Madrid del 29/03/2026.

### Hallazgo al implementar la 6R.6a (resuelto el 2026-11-14)
- **El problema:** el CHECK original **aceptaba `dias_semana = '{}'`** (arreglo vacío). `array_length('{}', 1)` devuelve `NULL` en lugar de 0, y un CHECK que da `NULL` no rechaza. La API ya lo rechazaba, pero la base sola no.
- **Decisión de Ignacio:** usar `cardinality(dias_semana) >= 1`, que da 0 para el arreglo vacío, en la **misma migración `012`**, porque no estaba publicada. Se reaplicó en las bases de desarrollo y de test.
- **Verificación:** `test/controles.test.js` comprueba que la base rechaza `'{}'`.

### Decisiones de Ignacio para la 6R.6b (2026-11-14)
- **B1:** una lectura en la ventana de dos controles cumple **solo el más cercano** a su `medido_en`. Si está a la misma distancia de los dos, gana **el programado más temprano**.
- **B2:** `confirmado_en` del cumplido automático es el **`medido_en` de la lectura**.
- **B3, fuente de la guía:** el **Consenso Argentino de Hipertensión Arterial 2025** (FAC-SAHA-SAC; edición que se cita: *Rev Argent Cardiol* 2025; 93 Supl. 10: 1-70, DOI 10.7775/rac.es.v93.s10) es la fuente principal: equipo oscilométrico de brazo validado y la tabla de medición domiciliaria (era la "Tabla 3" en la edición de la FAC, *Rev Fed Arg Cardiol* 2025; 54 Supl. 6, que se leyó primero; falta confirmar su número en la edición de la SAC). La técnica paso a paso sale de las **Guías de la SAHA** (p. 17 y 19) y del capítulo 83 del **Libro de Hipertensión de la SAHA** (Barochiner, p. 396). AHA/ACC 2017 y ESH 2023 quedan como respaldo de alineación internacional. Detalle de la cita en `docs/decision-fase6.md` §13.8.
- **B4:** la cuenta de 5 minutos es visible y se puede saltear.
- **B5:** no se agrega una tarea nueva al piloto. La guía entra al test de estructura en los 3 niveles.
- **C2, avisos del reloj:**
  - el reloj sigue siendo opción de primera en la guía;
  - **aviso permanente:** "Medición aproximada del reloj; para mayor precisión usá un tensiómetro de brazo". En el panel, en tercera persona;
  - **aviso de verificación, solo en el momento:** "Este valor es llamativo y el reloj es aproximado. Confirmalo con un tensiómetro de brazo". No muestra el número, no se guarda, no se envía y no escala.
- **Banda de verificación (`verificarLecturaReloj` en `@rv/client`):** es relativa a la persona y a la calidad de la medición. **No usa umbrales clínicos.**
  - **a)** una sistólica a 25 mmHg o más, o una diastólica a 15 mmHg o más, de la mediana de 30 días de sus lecturas de brazo. Esa mediana la calcula `health` (`GET /salud/users/:id/referencia-presion`), con un mínimo de 3 lecturas, y la app la cachea en `sync_meta`;
  - **b)** una diferencial (máxima menos mínima) menor que 20 o mayor que 100 mmHg;
  - **c)** sin referencia, solo se aplica el criterio b.
  - Los valores 25, 15, 20 y 100 son **parámetros de calidad del dato, no de salud**, ajustables en `PARAMETROS_VERIFICACION`. La diferencial mayor que 100 puede ser frecuente en adultos mayores (diferencial ancha), así que se calibra en el piloto.
- **Confirmación tardía sobre un control omitido:** el servidor la acepta y la pasa a confirmada de forma idempotente (test de la 6R.6a). El teléfono sube las confirmaciones antes de bajar el feed, como con los remedios.

### Para la 6R.6b (verificado al cerrar la 6R.6a)
- Las tablas locales `feed_cache` y `confirmaciones_pendientes` **no tienen CHECK** de `tipo_origen` ni de canal: el tipo `medicion_presion` y el canal `automatico` entran **sin migración local**.
- `puedeConfirmarse` ("Ya la tomé") sigue siendo **solo para remedios**. El control necesita su propia acción.

---

## 6. Límites que se declaran en la tesina
- **Calibración:** la presión del reloj necesita una calibración con un tensiómetro de brazalete cada 4 semanas. Se usa una vez por mes, no en cada medición.
- **Ecosistema Samsung:** la presión automática solo funciona con un teléfono Galaxy y un Galaxy Watch. Por eso la carga manual sigue como respaldo.
- **Modo desarrollador:** el piloto usa el modo desarrollador de lectura del SDK. Distribuir la app a otras personas exige pedir la asociación con Samsung, y queda como trabajo futuro.
- **Teléfono probado:** en el Galaxy A55 la medición no llegaba a Samsung Health; en el A52 sí. Se declara el equipo probado.
- **Calibración y datos:** según Ignacio, los valores del brazalete que se cargan al calibrar **no quedan guardados** como mediciones; las 5 lecturas de la prueba son mediciones del reloj. El checklist 6R.5 lo vuelve a verificar en la próxima calibración: después de calibrar, la lectura no debe traer valores nuevos.

## 7. Riesgos
- **Samsung puede cambiar el SDK o el modo desarrollador:** el módulo aislado (`rv-samsung-salud`) limita el impacto.
- **Licencia del `.aar`:** hay que revisarla antes de la 6R.5b (D4).
- **Alcance:** son 4 commits antes de la línea base. Se pueden recortar dejando la 6R.6 para después de la línea base, si hace falta.

## 8. Impacto en la línea base de dispositivo
- **Teléfono de la corrida:** Galaxy A52 (SM-A525M), Android 13. El A55 deja de ser el teléfono de la línea base.
- **Checklists nuevos** en `docs/requisito-fase-9-linea-base-dispositivo.md`:
  - 6R.5: presión desde el reloj;
  - 6R.6: recordatorio de medición.
- La línea base se corre **después** de la 6R.6, con una sola compilación.

## 9. Archivos de la prueba (fuera del repositorio)
- `C:\ProyectoTesina\pruebas\samsung-health-data-sdk\1.1.0\`: el SDK, con el `.aar`, DataViewer y los docs.
- `C:\ProyectoTesina\pruebas\prueba-presion-app\`: la app de prueba (`com.recordatoriovital.pruebapa`), que se desinstala al terminar.
