# Instrumento de medición del piloto: sesiones de estudio en la app

> Material para el **anexo de metodología** de la tesina (sección 5.2). Describe cómo la app registra, en sesiones supervisadas, los **toques fallidos** y los **tiempos de tarea** que se comparten entre la **línea base** y el **uso del sistema**. Implementado en la Fase 8.2b (`apps/mobile/src/estudio/`); la tarea `cargar_presion` se sumó en la 6R.1, antes de que corriera el piloto.

**Qué no es:** este registro **no forma parte del modelo de datos del sistema**. No viaja al servidor ni lo usa ninguna función de la app: es un instrumento de medición local y anónimo.

## 1. Cuándo registra
- **Solo durante una sesión de estudio abierta por quien supervisa.** Fuera de una sesión no se guarda nada.
- La sesión se abre desde "Tamaño y contraste" → "Sesión de estudio (supervisada)", con el **código del piloto**.
- **Código del piloto:** se define al compilar la app (`EXPO_PUBLIC_CODIGO_PILOTO`) y no está en el repositorio.
  - **Límite:** queda dentro de la app compilada. Evita que la persona entre por accidente, **no es seguridad fuerte**. Es suficiente para una sesión supervisada, donde quien supervisa está presente.
- **Consentimiento informado:** la sesión se abre con el participante informado (consideraciones éticas, sección 9 de la tesina).

## 2. Anonimización
- Cada sesión se identifica con un **código de participante** (por ejemplo, `P07`): de 2 a 20 letras, números o guiones, sin espacios. Así no se puede escribir un nombre completo.
- **Las tablas no tienen columnas de identidad:** ni nombre, ni `user_id`, ni email, ni teléfono. Un test lo verifica.
- La correspondencia entre código y persona la lleva quien investiga, **fuera del teléfono y del sistema**.

## 3. Qué se mide
| Evento (`tipo_evento`) | Definición operativa |
|---|---|
| `toque_fallido` | Un toque que **ningún elemento tocable reclama** (cae fuera de botones, campos y opciones). Lo detecta una capa raíz transparente con el sistema de "responder" de React Native: solo recibe la consulta si nadie reclamó el toque, lo cuenta y no lo reclama. **No cambia la interfaz.** |
| `toque_accidental` | "No, fue sin querer" en el botón de ayuda, o un **doble toque** sobre el mismo botón (dos en menos de 600 ms). |
| `tarea` | Una tarea instrumentada, con inicio, fin, duración en milisegundos y éxito (1 o 0). |

**Tareas instrumentadas:**
| `tarea` | Empieza | Termina con éxito (1) | Termina sin éxito (0) |
|---|---|---|---|
| `confirmar_toma` | "Hoy" muestra una toma por confirmar (el reloj no se reinicia en cada recarga) | Se confirma con un toque | — (queda abierta hasta confirmar) |
| `cargar_remedio` | Se abre "Agregar remedio" | Se guarda | Se sale sin guardar |
| `pedir_ayuda` | Se abre "Pedir ayuda" | "Sí, pedir ayuda" | — (si cancela, se descarta) |
| `cancelar_ayuda` | Se abre "Pedir ayuda" (a la vez que la anterior) | "No, fue sin querer" | Se cierra sola a los 10 s o se vuelve atrás |
| `responder_voz` | Se abre la pantalla de voz | La respuesta se entendió (confirmó o negó) | Cae en los botones o se sale |
| `cargar_presion` | Se abre la pantalla "Mi presión" | Se acepta la confirmación ("Sí, guardar") y se guarda **sin haber usado "Corregir"** | Se guarda después de usar "Corregir", o se sale sin guardar (abandono) |

Cada evento guarda el **nivel de accesibilidad activo** (`estandar`, `asistido` o `maximo`) en ese momento.

## 4. Dónde se guarda
Son dos tablas locales SQLite del teléfono (migración local v4), con las columnas definidas por Ignacio (ver `docs/fase-8-accesibilidad.md`):
- `estudio_sesiones`: código de participante, fase (`linea_base` o `sistema`), inicio, cierre y exportación.
- `estudio_eventos`: los eventos de cada sesión. La clave foránea hacia la sesión borra en cascada.

**No se borran al cerrar sesión en la app.** Se borran solo después de exportar y confirmar, o a mano desde la pantalla de la sesión.

## 5. Exportación
- Se exporta un **CSV** (RFC 4180) con una fila por evento y estas columnas: `codigo_participante, fase, tipo_evento, tarea, inicio, fin, duracion_ms, exito, nivel_accesibilidad`.
- Se comparte con la hoja de compartir del teléfono (correo, Drive, etc.).
- Después se confirma que el archivo se guardó: recién ahí las sesiones quedan marcadas como exportadas y se pueden borrar.
- **Análisis sugerido:** comparar por participante y fase la cantidad de toques fallidos por sesión y la mediana de duración y la tasa de éxito por tarea.

## 6. Limitaciones del instrumento
- **Detección de toques:** un toque sobre un texto no tocable cuenta como fallido aunque la persona solo haya tocado para leer. Por eso conviene interpretarlo junto con la observación de quien supervisa.
- **`confirmar_toma`** mide desde que "Hoy" muestra la toma, no desde que suena la alarma. Las confirmaciones desde la notificación ("Ya la tomé") no pasan por una pantalla y no se miden como tarea.
- **`cargar_presion`** (sumada en la 6R.1):
  - el éxito mide si la persona confirmó lo que cargó **a la primera**;
  - un aviso "Revisá el número…" antes de la confirmación no cuenta como "Corregir": esos errores de tipeo quedan dentro de la duración;
  - salir sin guardar cuenta como **fracaso (abandono)**, igual que en `cargar_remedio`. Un fracaso puede ser entonces "corrigió" o "abandonó": quien supervisa puede anotar cuál fue, porque el registro no los distingue.
- **Relojes:** las marcas de tiempo salen del reloj del teléfono. Las duraciones son internas a un mismo teléfono, así que un desfase con otros relojes no las afecta.
