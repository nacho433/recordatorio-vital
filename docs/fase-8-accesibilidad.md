# Plan de la Fase 8: motor de accesibilidad (aprobado el 2026-10-20)

> Plan versionado en `docs/fase-8-accesibilidad.md` y referenciado desde CLAUDE.md.

## Contexto
El anteproyecto promete que la app **se adapta a las capacidades de cada persona**. La regla 7.6 lo acota:
- reglas explícitas, no un modelo opaco;
- tres niveles discretos: `estandar`, `asistido` y `maximo`;
- **nunca reubica elementos ni altera la estructura** de la interfaz.

La sección 3 fija que el motor **corre en el cliente**.

**Lo que ya existe (verificado en el código):**
- `auth.accessibility_profiles` (Fase 1): `nivel_soporte` (los 3 niveles, con CHECK), `escala_fuente` NUMERIC(3,2), `nivel_contraste` VARCHAR(20), `densidad` VARCHAR(20), `ajuste_manual` BOOLEAN y `updated_at`. Se crea con valores por defecto al registrarse.
- `GET`/`PUT /accessibility-profile` en auth (solo el propio usuario). `nivel_contraste` y `densidad` se validan como "texto libre acotado hasta definir sus valores en la Fase 8".
- **No hay tabla de telemetría** en el modelo de datos.
- La app tiene un **tema estático**: `apps/mobile/src/ui/theme.js` (colores, `font`, `TOUCH_MIN = 56`), que 15 archivos importan dentro de `StyleSheet.create`. El texto ya es grande (20/24/28) y los toques amplios, que es la base del nivel `estandar`.
- Ya hay datos de comportamiento útiles en el teléfono: la demora en confirmar (`feed_cache.confirmado_en` vs `programado_para`), las métricas de voz (`interacciones_voz_pendientes`) y los pedidos de ayuda cancelados.

## ¿Hay que instalar algo?
Nada en la PC. En la app se suman `expo-sharing` y `expo-file-system` (oficiales de Expo) para exportar el CSV de las sesiones del piloto (8.2). Requieren recompilar la app, como en las fases 5 y 6.

## Principios
- **Una etapa = un commit** con tests en verde. 🚩 marca un punto de freno; antes de cada etapa se propone el enfoque.
- **Regla 7.6, lo que el motor SÍ puede cambiar** (presentación): tamaño de letra, contraste de colores, tamaño mínimo de los toques y espacio entre elementos.
- **Lo que NUNCA cambia:** el orden, la ubicación o la presencia de los elementos, la navegación y los textos. Un test lo verifica: la misma pantalla en los 3 niveles tiene el mismo árbol de elementos y en el mismo orden.
- **Reglas explícitas y explicables:** cada regla tiene una señal, un umbral, una ventana y un texto que explica por qué se sugiere el cambio. Son una tabla, no un modelo.
- **Offline-first (regla 7.2):** el nivel se aplica y se guarda en el teléfono al instante, y se sincroniza con auth cuando hay red.
- **Autonomía:** la persona siempre puede elegir su nivel a mano. `ajuste_manual = true` congela el motor.

## Decisiones técnicas
| Necesidad | Elección | Alternativa | Por qué |
|---|---|---|---|
| Tema por nivel | `TemaProvider` + hook `useTema()` y estilos generados por nivel (`crearEstilos(tema)`) | `PixelRatio`/escala global del sistema | Control explícito de cada token, testeable y sin depender del sistema operativo |
| Reglas | Funciones puras en `@rv/client` (`accesibilidad/reglas.js`) | Dentro de la app | Testeables con Vitest y reutilizables por el panel para mostrar el "por qué" |
| Valores de contraste y densidad | Vocabulario cerrado: `nivel_contraste` ∈ {`normal`, `alto`}; `densidad` ∈ {`normal`, `amplia`} | Texto libre | Cierra lo que la Fase 1 dejó abierto; **es validación, no migración** (las columnas ya son VARCHAR) |
| Telemetría | **Solo en el teléfono** (decisión de Ignacio): contadores agregados de 7 días en `sync_meta`, sin tabla nueva | Tabla en el servidor | Los datos no salen del dispositivo; coincide con "el motor corre en el cliente" (sección 3) |
| Cómo se aplica | **Sugiere y la persona acepta** (decisión de Ignacio): "¿Querés letras más grandes? Notamos que…", con Sí / No | Aplicarlo solo y avisar | Preserva la autonomía y explica el porqué; si dice que no, no vuelve a preguntar por 7 días |
| Panel | **Verlo siempre; cambiarlo con `gestion_completa`** (decisión de Ignacio) | Solo verlo / nada | Permite ayudar a configurarlo a distancia; la persona ve el cambio y puede volver atrás |

### Niveles (propuesta; los valores se validan con el script de contraste)
| | `estandar` | `asistido` | `maximo` |
|---|---|---|---|
| `escala_fuente` | 1,00 | 1,25 | 1,50 |
| `nivel_contraste` | normal (≥ 4,5:1, AA) | alto (≥ 7:1, AAA) | alto (≥ 7:1, AAA) |
| `densidad` | normal | amplia | amplia |
| Toque mínimo | 56 dp | 64 dp | 72 dp |
| Espacio entre elementos | 16 | 20 | 24 |

---

## Etapa 8.0: Vocabulario y validación en auth
- `nivel_contraste` y `densidad` pasan a enum en la validación de `PUT /accessibility-profile`. Sin migración.
- Las combinaciones por nivel quedan en `@rv/client` (`accesibilidad/niveles.js`), compartidas por la app y el panel.
- **Listo cuando:** pasan los tests de auth y de `@rv/client`.

## Etapa 8.1: Tema dinámico en la app (los 3 niveles, sin reestructurar) 🚩
- `TemaProvider` y `useTema()`. Los 15 archivos que usan `theme.js` pasan a `crearEstilos(tema)`: **mismo árbol de elementos, solo cambian los valores**.
- Paletas de contraste normal y alto, validadas con el script de contraste.
- **Persistencia:**
  - el nivel se guarda en `sync_meta` y se aplica al abrir, también sin red;
  - el motor de sync lo sube a auth con `PUT` y lo baja al iniciar sesión;
  - si hay conflicto, gana el `updated_at` más reciente.
- **Pantalla "Tamaño y contraste":** la persona elige su nivel a mano, con vista previa. Elegir a mano marca `ajuste_manual = true`.
- **El test de estructura corre durante todo el refactor, no solo al final** (pedido de Ignacio):
  - se escribe **primero**, antes de tocar los 15 archivos, y deja fijado el árbol actual de cada pantalla principal;
  - el refactor avanza por grupos chicos: componentes base, "Hoy" y tarjetas, formularios, salud y voz, asistente y cuidador;
  - **después de cada grupo** se corren el test de estructura y la suite de la app. No se pasa al grupo siguiente con algo en rojo.
- **Listo cuando:**
  - un test de estructura muestra que cada pantalla principal tiene el mismo árbol en los 3 niveles;
  - los contrastes validan;
  - el nivel persiste sin red.

### Resultado de la 8.1 (2026-10-20)
- **Test de estructura primero:** se fijó la referencia de 9 pantallas y componentes **antes** del refactor. El refactor se hizo en 5 grupos (componentes base; "Hoy", tarjetas y layouts; formularios; salud y voz; asistente y cuidador), con el test de estructura y la suite completa después de cada uno. Ningún grupo avanzó en rojo.
- **`theme.js` estático eliminado:** no queda ningún color fijo en los componentes. Se sumaron dos tokens: `bordeTarjeta` y `primarioFondo`.
- **Hallazgo previo a la Fase 8, corregido:** el borde de los campos del nivel estándar (`#9e9e9e`) daba **2,68:1**, por debajo del mínimo WCAG de 3:1 para controles (1.4.11). Pasó a `#767676` (4,54:1).
- **Contraste por función:** el texto normal es ≥ 4,5:1 (la peor combinación, 5,75:1) y el alto contraste ≥ 7:1 (la peor, 8,52:1). Se miden 20 pares de texto y 3 de controles.
- **Un cambio deliberado de la referencia:** "Hoy" sumó el botón "Tamaño y contraste". Se verificó que la diferencia fueran solo líneas agregadas, ninguna quitada ni movida.
- **Conciliación sin relojes cruzados:** el teléfono recuerda la última versión del servidor que vio. Los relojes solo se comparan si cambiaron los dos lados (es la lección de la Fase 7).
- **El acompañante también tiene su nivel:** el motor concilia el perfil para cualquier rol.

## Etapa 8.2: Telemetría local y motor de reglas 🚩
- **Telemetría solo en el teléfono:** contadores diarios agregados de los últimos 7 días en `sync_meta` (JSON). Nunca sale del dispositivo; se borra al cerrar sesión.
- **Reglas explícitas** (`@rv/client/accesibilidad/reglas.js`, funciones puras). Son hipótesis que el piloto tiene que ajustar:

  | Regla | Señal | Umbral (ventana de 7 días) | Sugerencia |
  |---|---|---|---|
  | R1 | Escala de letra del sistema operativo | ≥ 1,3 → `asistido`; ≥ 1,6 → `maximo` | Al primer uso |
  | R2 | Demora en confirmar las tomas | Mediana > 20 min en ≥ 4 días | Subir un nivel |
  | R3 | Toques accidentales ("No, fue sin querer", doble toque, cancelar) | ≥ 3 | Subir un nivel |
  | R4 | Voz que no entiende | ≥ 50 % de no entendidas, con ≥ 6 intentos | Subir un nivel |

- **Histéresis:**
  - hacen falta al menos 4 días con datos;
  - **el motor nunca baja de nivel solo** (bajar es siempre decisión de la persona);
  - con `ajuste_manual = true`, el motor no sugiere nada.
- **Cómo se aplica: sugerencia que la persona acepta.**
  - Muestra una tarjeta en "Hoy": "¿Querés letras más grandes? Notamos que…", con el motivo de la regla en lenguaje simple y Sí / No.
  - Si acepta, se aplica y se sincroniza.
  - Si dice que no, no se vuelve a preguntar por 7 días.
  - Nunca interrumpe una alarma ni el botón de ayuda.
- **Listo cuando:** los tests con historiales simulados disparan cada regla y solo esa, el rechazo silencia 7 días y `ajuste_manual` congela el motor.

### Telemetría exportable para las sesiones supervisadas del piloto (pedido de Ignacio, sección 5.2 de la tesina)
La ventana móvil de 7 días alcanza para el motor, pero **no para la evaluación**: la tesina compara toques fallidos y tiempos de tarea entre la **línea base** y el **uso del sistema**. Por eso hay un registro separado, que no se borra al cerrar sesión y se exporta.

- **Modo "sesión de estudio":**
  - lo activa quien supervisa, desde una sección protegida por un código del piloto en "Tamaño y contraste";
  - la sesión se etiqueta con un **código de participante anónimo** (nunca nombre ni `user_id`, por la anonimización de la sección 9) y una fase: `linea_base` o `sistema`.
- **Qué se mide durante la sesión:**
  - **toques fallidos:** toques que no caen en ningún elemento tocable, capturados por una capa raíz que solo cuenta y no altera nada (regla 7.6);
  - **toques accidentales:** "No, fue sin querer" y toques repetidos o cancelados;
  - **tiempos de tarea:** inicio y fin de tareas instrumentadas: confirmar una toma (desde que se abre la notificación o la tarjeta), cargar un remedio, pedir y cancelar ayuda, y responder por voz;
  - el nivel de accesibilidad activo en cada momento.
- **Dónde se guarda: dos tablas locales, migración local v4** (definidas por Ignacio; se usan tal cual).
  - **No se borran al cerrar sesión.** Se borran después de exportar (`exportada_en`) o a mano.
  - Son **instrumentación del piloto, local y anónima**: no forman parte del modelo de datos del sistema, pero se documentan como instrumento de medición (anexo de metodología).

```sql
-- Local SQLite del teléfono (migración v4). Instrumentación del piloto, anónima.

CREATE TABLE IF NOT EXISTS estudio_sesiones (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo_participante TEXT NOT NULL,          -- código anónimo; nunca nombre ni user_id
  fase               TEXT NOT NULL CHECK (fase IN ('linea_base','sistema')),
  iniciada_en        TEXT NOT NULL,           -- ISO 8601
  cerrada_en         TEXT,                     -- ISO 8601, null mientras está abierta
  exportada_en       TEXT,                     -- ISO 8601, cuándo se exportó (para borrar luego)
  creado_en          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS estudio_eventos (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  sesion_id           INTEGER NOT NULL REFERENCES estudio_sesiones(id) ON DELETE CASCADE,
  tipo_evento         TEXT NOT NULL CHECK (tipo_evento IN ('tarea','toque_fallido','toque_accidental')),
  tarea               TEXT,                    -- confirmar_toma | cargar_remedio | pedir_ayuda | cancelar_ayuda | responder_voz; null si no es 'tarea'
  inicio              TEXT,                    -- ISO 8601 (para 'tarea', el inicio; para toques, el instante)
  fin                 TEXT,                    -- ISO 8601 (solo 'tarea')
  duracion_ms         INTEGER,                 -- solo 'tarea'
  exito               INTEGER,                 -- 0/1, si la tarea se completó (solo 'tarea')
  nivel_accesibilidad TEXT NOT NULL CHECK (nivel_accesibilidad IN ('estandar','asistido','maximo')),
  creado_en           TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_estudio_eventos_sesion ON estudio_eventos (sesion_id);
```
  - **La FK real entre las dos tablas es válida:** están en la misma base local del teléfono. Es el mismo criterio del proyecto, que admite FK reales dentro de un mismo esquema.
    - SQLite solo aplica las FK con `PRAGMA foreign_keys = ON`; se activa al abrir la base.
  - **Anonimización:** nunca se guarda el nombre ni el `user_id`, solo el código de participante (sección 9).
- **Exportación:**
  - un CSV que une las dos tablas: de la sesión, `codigo_participante` y `fase`; de cada evento, `tipo_evento`, `tarea`, `inicio`, `fin`, `duracion_ms`, `exito` y `nivel_accesibilidad`;
  - los toques fallidos se cuentan por sesión (filas con `tipo_evento = 'toque_fallido'`) y van en el resumen;
  - se comparte con la hoja de compartir del teléfono, y al confirmar se marca `exportada_en`;
  - **dependencia nueva: `expo-sharing`** (oficial de Expo), con `expo-file-system` para escribir el archivo. La alternativa, mostrarlo en pantalla y copiarlo, sirve como respaldo;
  - un resumen en pantalla por sesión, con totales y medianas, para chequear en el momento.
- **Consentimiento:** solo se registra con una sesión activa, iniciada por quien supervisa, con el participante informado (consideraciones éticas, sección 9). Fuera de las sesiones solo existe la ventana de 7 días del motor.
- **Listo cuando:**
  - los tests cubren abrir y cerrar una sesión, el conteo de toques fallidos y de tiempos de tarea, que el registro sobreviva al cierre de sesión y el formato del CSV (columnas y anonimización);
  - la capa de conteo no cambia el árbol de elementos (test de estructura).

### Ajustes aprobados al empezar la 8.2 (2026-10-20)
- **Se parte en dos commits:**
  - **8.2a:** telemetría del motor, reglas y sugerencias;
  - **8.2b:** instrumentación del piloto (`estudio_sesiones` / `estudio_eventos`, toques fallidos, tareas y exportación).
- **La demora se registra al confirmar:** la copia local del feed solo guarda 48 h, así que no alcanza para la ventana de 7 días de la regla R2.
- **Toques fallidos (8.2b):** se cuentan con el sistema de "responder" de React Native. Una capa raíz invisible solo recibe el toque si ningún elemento tocable lo reclamó; lo cuenta y no lo reclama. No mueve ni tapa nada (regla 7.6).
- **Código de acceso del piloto:**
  - se define al compilar, con la variable de entorno `EXPO_PUBLIC_CODIGO_PILOTO`, **fuera del repo**;
  - **límite honesto:** queda dentro de la app compilada. **Evita la entrada accidental de la persona, pero no es seguridad fuerte.** Es suficiente para una sesión supervisada, donde quien supervisa está presente.

### Resultado de la 8.2a (2026-10-20)
- **Reglas R1 a R4** como funciones puras en `@rv/client` (`accesibilidad/reglas.js`), con la tabla en el propio código. Los tests prueban que cada regla dispara con su historial y solo esa, la histéresis, que nunca baja, el silencio de 7 días y `ajuste_manual`.
- **Telemetría solo local:** un test verifica que nada de la telemetría viaje al servidor.
- **Aceptar una sugerencia no marca `ajuste_manual`:** el motor puede volver a sugerir subir más adelante. Elegir a mano sí lo marca y congela el motor.
- **R1 se mira una sola vez,** al primer uso: si la letra del sistema no es grande, no se vuelve a evaluar.
- **El doble toque se cuenta en el botón base sin cambiar lo que hace:** un contexto opcional que, sin proveedor, no cuenta nada.
- **Estructura:** las 9 referencias previas siguen idénticas; se sumaron la tarjeta de sugerencia y el selector de nivel (11 casos).

### Resultado de la 8.2b (2026-10-20)
- **Tus dos tablas** quedaron tal cual como migración local v4, con `PRAGMA foreign_keys = ON` al abrir la base. Un test compara columna por columna.
- **Toques fallidos:** la capa raíz se probó como función: cuenta y devuelve `false` (no reclama). La negociación real de toques se verifica en el teléfono (checklist 8.2b).
- **Las 5 tareas están instrumentadas,** con definiciones operativas documentadas.
- **El registro sobrevive al cierre de sesión de la app:** hay un test que lo verifica.
- **La exportación CSV no incluye identidad:** hay un test.
- **Descripción del instrumento para el anexo de metodología:** [`docs/instrumento-piloto.md`](instrumento-piloto.md).

## Etapa 8.3: Panel (ver siempre; cambiar con `gestion_completa`)
- **auth:**
  - `GET` / `PUT /accessibility-profile/users/:userId`;
  - el gateway suma `accessibility-profile` a su control por vínculo: `lectura` para ver y `gestion_completa` para cambiar;
  - el endpoint propio de la persona no cambia.
- **Panel:** en el detalle de la persona, "Tamaño y contraste en su teléfono" muestra el nivel actual, si lo eligió a mano y la vista de los valores. Con `gestion_completa` hay un selector de los 3 niveles.
- **Un cambio desde el panel cuenta como ajuste manual** (`ajuste_manual = true`), así el motor no lo pisa. Llega al teléfono en la próxima sincronización y la persona puede volver atrás desde su pantalla.
- **Límite (por la telemetría local):** el panel no muestra el "por qué" de una sugerencia, porque las señales no salen del teléfono.
- **Listo cuando:**
  - los tests de auth y del gateway cubren el permiso;
  - los tests del panel cubren ver y cambiar según el permiso;
  - el contrato verifica que un cambio desde el panel llega al teléfono.

### Resultado de la 8.3 (2026-10-20)
- **auth:** `GET`/`PUT /accessibility-profile/users/:userId`. Se reverifica el vínculo en el servicio (`lectura` para ver, `gestion_completa` para cambiar), además del gateway. **Un PUT de otra persona siempre guarda `ajuste_manual = true`**, aunque el cuerpo diga `false`: lo fuerza el servidor, no el panel.
- **gateway:** `accessibility-profile` se suma al control por vínculo, con el mismo criterio que el resto. El perfil propio no pasa por ese control.
- **Panel:** la sección "Tamaño y contraste en su teléfono" en el detalle de la persona:
  - muestra el nivel, sus valores y si se eligió a mano;
  - con `gestion_completa`, un selector de los 3 niveles con confirmación;
  - tiene su propia carga: si falla, el resto del detalle sigue visible.
- **La persona siempre puede revertir el nivel desde su teléfono** (pedido de Ignacio). Queda explícito en tres lugares:
  - en el panel, con el texto fijo "{nombre} siempre puede volver a cambiarlo desde su teléfono" y en la confirmación del cambio;
  - en "Tamaño y contraste" de la app: "Siempre decidís vos";
  - en "Hoy", con una tarjeta cuando el nivel cambió desde afuera: "Volver a {anterior}" o "Así está bien". Volver es un toque y cuenta como elección manual de la persona.
  - El aviso se guarda como `cambio_remoto` dentro del valor JSON del perfil en `sync_meta`: no es una columna nueva. No se avisa en el primer sync ni si el nivel no cambió.
- **Tests:** auth (permiso, `ajuste_manual` forzado, reversión por la persona, validación), gateway (lectura/gestión y uuid), panel (5 casos) y app (aviso, volver, descartar y la tarjeta en el test de estructura, igual en los 3 niveles).
- **Contrato** contra el backend real: un extraño recibe 403; con `lectura` se ve pero no se cambia; con `gestion_completa` se cambia. El cambio llega al teléfono con el aviso, la persona lo revierte y el panel ve el nivel revertido.
- **Límite que se mantiene:** el panel no muestra el "por qué" de una sugerencia, porque la telemetría es local.

## Cierre
- Checklist en el teléfono (Android): los 3 niveles en "Hoy", el botón de ayuda, la voz y el asistente, sin elementos movidos.
- **Verificación visual en el nivel `maximo` (1,5x), pedido de Ignacio:** a ojo, en el teléfono, que **ningún texto se corte** y que **el desplazamiento (scroll) funcione** donde haga falta. El test de estructura comprueba el orden y la presencia de los elementos, pero no ve el desbordamiento visual.
- `docs/fase-8-accesibilidad.md`, CLAUDE.md y el commit `Fase 8: motor de accesibilidad completo`.

### Resultado del cierre (2026-10-20)
- **Fase 8 completa en código:** 8.0, 8.1, 8.2a, 8.2b y 8.3, cada una en su commit con los tests en verde.
- **Verificación final:** `npm test` de la raíz en verde; la app con 197 tests y 12 casos del test de estructura (iguales en los 3 niveles); el contrato contra el backend real con 17 de 17.
- **Checklist en el teléfono:** "Cierre de la Fase 8: recorrido en los 3 niveles" en `apps/mobile/README.md`, junto con los checklists 8.1, 8.2b y 8.3. Incluye la verificación visual en `maximo` y las capturas de "Hoy" en los 3 niveles para el anexo.
- **Pendiente en dispositivo:** ese recorrido y los checklists 8.1, 8.2b y 8.3. La fase queda cerrada en código. Igual que en las fases 3, 5 y 6, lo que falta es propio del teléfono: desbordamiento visual, negociación real de los toques y legibilidad con luz real.
- **Equilibrio autonomía/cuidador, para la defensa:**
  - el motor solo sugiere y nunca baja de nivel;
  - el panel puede cambiar el nivel solo con `gestion_completa`, y **el servidor** fuerza `ajuste_manual = true` para que el motor no lo pise;
  - la persona recibe el aviso del cambio y lo revierte con un toque, también sin red;
  - todo sin tablas nuevas: el aviso vive en `sync_meta`.

## Riesgos y límites (para la defensa)
- **Refactor del tema (15 archivos):** es el mayor costo de la fase; el test de estructura evita romper la regla 7.6.
- **Umbrales sin datos reales:** se fijan con criterio y se documentan como hipótesis que el piloto tiene que ajustar.
- **Texto muy grande puede necesitar más desplazamiento:** el motor no reordena; si algo no entra, se desplaza (scroll), nunca se mueve.
