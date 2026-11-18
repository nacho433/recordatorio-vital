# Panel web del cuidador — Recordatorio Vital

SPA en React + Vite. Habla solo con el gateway.

**Reutiliza el mismo código que la app móvil:** el cliente API con refresh automático, los endpoints, la sesión, el controlador de auth, el contexto de React (`@rv/client/react`), las validaciones y los mapeos vienen de `packages/client` (`@rv/client`). No hay una segunda implementación.

## Qué hace
- **Personas:** resumen de hoy de cada persona acompañada (tomadas, pendientes, sin confirmar, próxima toma) e invitación por email.
- **Detalle de una persona:** su día, sus remedios con horarios y días, y sus próximas citas.
- **Gestión remota** (solo con permiso `gestion_completa`; con `lectura` no se ofrecen acciones y el gateway igual las rechaza): alta, edición y baja de remedios; alta, edición y cancelación de citas.
- **Avisos:** reglas de escalamiento propias de la persona sobre la tabla `escalation_rules` de la Fase 2.5 (`condicion`, `demora_minutos`, `accion`). Las reglas del sistema se muestran sin edición; las caídas no se personalizan.
- **Tamaño y contraste en su teléfono** (Fase 8.3, en el detalle de la persona): nivel de accesibilidad actual, sus valores y si se eligió a mano. Con `gestion_completa` se cambia entre los 3 niveles, con confirmación; el cambio siempre cuenta como ajuste manual (así el motor del teléfono no lo pisa) y llega en la próxima sincronización. **La persona siempre puede volver a cambiarlo desde su teléfono**, y la app le avisa del cambio con la opción de volver al anterior. El panel no muestra el "por qué" de las sugerencias: esas señales no salen del teléfono.
- **Alertas:** historial de 7 días.
- **Reporte de tomas** de cada persona:
  - porcentaje de 7 y 30 días con su base ("9 de 11 tomas confirmadas");
  - gráfico diario de tomadas y sin confirmar, con leyenda, tooltip y tabla como alternativa accesible;
  - aclara que no es una evaluación médica;
  - la librería de gráficos (recharts) se carga recién al abrir el reporte.
- **Salud** de cada persona (Fase 6.4, desde "Ver presión y caídas"):
  - **presión de los últimos 30 días:** líneas de sistólica y diastólica en un solo eje (mmHg) y tiempo real, con leyenda, etiqueta al final de cada línea, tooltip y tabla. Arriba, la leyenda fija "Medición cargada a mano desde un tensiómetro; no reemplaza la consulta médica" (desde la 6R.1). La tabla muestra el origen de cada lectura (carga manual, o "Reloj (anterior)" para las históricas de Health Connect). **Sin umbrales ni colores de riesgo** (regla 7.1). Los colores son los del reporte, validados con el script de paleta;
  - **pedidos de ayuda de los últimos 90 días:** estado con texto (Detectada / Avisada / Atendida). Con `gestion_completa` aparece "Marcar como atendida", con confirmación. Un pedido nuevo llega en vivo;
  - **ubicación:** el enlace "Ver en el mapa" abre OpenStreetMap en una pestaña nueva (`rel="noopener noreferrer"`). **Las coordenadas solo se envían a OSM si el cuidador hace clic**; la página no incrusta mapas ni hace pedidos con la ubicación;
  - **alertas de salud** con su prioridad como texto (prioriza el aviso; no es un diagnóstico);
  - las fechas se muestran en la hora local del navegador, como en el resto del panel.
- **Ubicación del teléfono** (Fase 6U.5, en el detalle de la persona y en Salud):
  - el permiso "Puede ver mi ubicación" de este acompañante, con su procedencia ("Lo activó Rosa el …", "Lo activaste vos, como apoyo, el …");
  - con `gestion_completa`, "Activar como apoyo" o "Desactivar el permiso", con confirmación. La persona siempre puede desactivarlo desde su app;
  - con el permiso, **"Ver ubicación del teléfono"**: pide la posición (la persona recibe "X consultó tu ubicación") y espera hasta 60 s, en vivo (`health.ubicacion_lista`) y con un sondeo de respaldo cada 5 s;
  - si no llega, muestra la **última ubicación conocida con su antigüedad** ("hace 2 h") o que no hay ninguna;
  - el mapa es solo un enlace a OpenStreetMap: las coordenadas no se muestran en texto ni se cargan mapas;
  - una caída reciente sin ubicación se vuelve a consultar cada 10 s durante 3 minutos, así también la ve un acompañante de solo lectura (excepción de emergencia);
  - la lista de alertas no lleva el botón: por minimización no guarda de qué persona es cada aviso. El botón está junto a los anuncios en vivo de la ficha y de Salud;
  - **es de mejor esfuerzo, nunca una garantía**: el panel lo aclara ("Es la ubicación del teléfono, no necesariamente la de la persona…") y no reemplaza otras medidas de cuidado.
- **En vivo:** el panel se conecta por Socket.IO al gateway.
  - El dashboard, el detalle de una persona y las alertas se actualizan solos.
  - Un anuncio accesible informa la novedad; si es una posible caída, el anuncio es urgente y queda fijo hasta cerrarlo.
  - El indicador del encabezado muestra "En vivo" o "Reconectando…".

Los cambios llegan al teléfono de la persona en su próxima sincronización.

## Desarrollo

```bash
docker compose up -d        # backend (en la raíz)
npm run dev -w @rv/web      # http://localhost:5173
```

En desarrollo, `/api/*` y `/socket.io` pasan por el proxy de Vite al gateway (`localhost:3000`), así que no hace falta CORS.

## Sesión
- Se usa la sesión de `@rv/client` sobre **`sessionStorage`** (`src/almacenamiento.js`): se borra al cerrar la pestaña.
- Una cookie `httpOnly` protegería mejor contra XSS, pero requiere cambiar el servicio auth; queda como mejora.

## Producción
- `VITE_API_URL=https://<gateway> npm run build -w @rv/web` genera `apps/web/dist`, que son archivos estáticos.
- El gateway tiene que permitir el origen del panel en `CORS_ORIGIN`.

## Tests

```bash
npm test -w @rv/web   # Vitest + Testing Library (jsdom)
```

Los matchers de jest-dom se registran a mano en `src/testing/setup.js`: `@testing-library/jest-dom/vitest` a veces se resolvía a su versión CJS, que los registraba en otra instancia de `expect` (fallas intermitentes "Invalid Chai property").

## Prueba manual en el navegador (checklist de la Fase 4)

Preparación:
- `docker compose up -d` y `npm run dev -w @rv/web`;
- dos pestañas: **A** = panel del cuidador; **B** = consola o `curl`, para actuar como el adulto mayor por la API. El script `scripts/e2e-tiempo-real.mjs` hace lo mismo de forma automática.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Crear una cuenta de acompañante en el panel | Entra a "Personas que acompañás"; el encabezado dice **En vivo** |
| 2 | Invitar por email a un adulto mayor ya registrado; aceptar desde la API con permiso `lectura` | Aparece su tarjeta con el resumen de hoy |
| 3 | Con permiso `lectura`, abrir su detalle | No hay botones de agregar, editar ni dar de baja |
| 4 | Cambiar el permiso a `gestion_completa` (API) y esperar 30 s | Aparecen las acciones; agregar un remedio con días y horarios |
| 5 | Desde la API, confirmar una toma del adulto | El panel se actualiza **sin recargar** y anuncia "… confirmó la toma de las …" |
| 6 | En "Cómo y cuándo se avisa", agregar "toma sin confirmar → avisar a quienes acompañan, 30 minutos" | Se ve en "Reglas propias" y la regla del sistema figura como reemplazada |
| 7 | Abrir "Ver reporte de tomas" | Indicadores de 7 y 30 días, gráfico diario legible (etiquetas sin superponerse, tooltip al pasar el mouse) y tabla en "Ver los datos como tabla" |
| 8 | Publicar una caída sintética (paso 8 de `scripts/e2e-fase2.sh`) | Anuncio urgente en rojo, fijo hasta tocar "Entendido" |
| 9 | Revocar el vínculo desde la API con el panel abierto | Al minuto deja de recibir eventos de esa persona |
| 10 | Detener el gateway (`docker compose stop gateway`) y volver a levantarlo | El indicador pasa a "Reconectando…" y vuelve solo a "En vivo" |

## Prueba manual de tamaño y contraste (checklist de la Fase 8.3)

Con el entorno levantado, una persona vinculada y su teléfono con la app.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Con permiso "Solo ver", abrir la persona | "Tamaño y contraste en su teléfono" muestra el nivel y sus valores, el texto "siempre puede volver a cambiarlo desde su teléfono" y ningún selector |
| 2 | Con "Ver y ayudar a cargar", elegir "Máximo" → "Guardar nivel" → Aceptar | La confirmación aclara que la persona puede volver a cambiarlo; aparece "Le llega a su teléfono la próxima vez que se conecte" y "Se eligió a mano" |
| 3 | En el teléfono, sincronizar (deslizar hacia abajo en "Hoy") | La app pasa a Máximo, sin elementos movidos, y "Hoy" muestra la tarjeta del cambio con "Volver a Estándar" |
| 4 | Tocar "Volver a Estándar" | La app vuelve a Estándar; después de sincronizar, el panel (al recargar) muestra Estándar |

## Prueba manual de salud (checklist de la Fase 6.4)

Con el entorno levantado y una persona vinculada que ya tenga lecturas y un pedido de ayuda (por ejemplo, con `npm run test:contrato` en `apps/mobile` o desde la app).

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Desde la persona, "Ver presión y caídas" | Gráfico con dos líneas, leyenda fija de no reemplazo arriba, sin líneas de referencia ni colores de riesgo |
| 2 | Pasar el mouse sobre el gráfico | Tooltip con fecha, hora y los dos valores en mmHg |
| 3 | Abrir "Ver los datos como tabla" | Una fila por lectura |
| 4 | En un pedido de ayuda con ubicación, "Ver en el mapa" | Abre OpenStreetMap en una pestaña nueva con el marcador; antes del clic, la pestaña de red del navegador no muestra pedidos a openstreetmap.org |
| 5 | Con permiso "Solo ver" | No aparece "Marcar como atendida" |
| 6 | Con "Ver y ayudar a cargar", "Marcar como atendida" → Aceptar | El estado pasa a "Atendida" |
| 7 | Con la página abierta, pedir ayuda desde la app | Anuncio urgente y el pedido aparece en la lista sin recargar |

## Prueba manual de los controles de presión (checklist de la Fase 6R.6)

Requiere una persona vinculada con `gestion_completa` y otra con permiso de `lectura`, y la app del teléfono para cumplir los controles (checklist 6R.6 de `apps/mobile/README.md`).

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Salud de la persona → "Agregar un control de presión" | El formulario arranca **sin frecuencia elegida**, con el texto "La frecuencia la indica el médico" |
| 2 | Guardar sin elegir la frecuencia | "Elegí la frecuencia que indicó el médico." No se guarda |
| 3 | "Cada cierta cantidad de días" con 2, y guardar | En Salud aparece "Cada 2 días a las HH:MM · configurado por vos" |
| 4 | Editarlo a "Algunos días de la semana" (lunes y jueves) | "Lunes y jueves a las HH:MM". El teléfono lo toma en su próxima sincronización |
| 5 | Con la cuenta de **lectura** | Ve los controles y el historial, pero **no** "Agregar", "Editar" ni "Dar de baja". La dirección del formulario muestra "No tenés permiso para hacer cambios" |
| 6 | Cumplir controles desde el teléfono (tensiómetro, reloj y "otro equipo") y dejar uno sin medir | En "¿Se midió?": "Se midió (con registro)", "Dijo que se midió (sin registro)" y "No se midió", en texto y sin colores de riesgo. No llega **ningún aviso** por el que no se midió |
| 7 | Una lectura del reloj en la presión | En la tabla y en el tooltip: "Medición aproximada del reloj; para mayor precisión, se recomienda un tensiómetro de brazo." |
| 8 | "Dar de baja" un control | Desaparece de la lista y el historial se conserva |
| 9 | Reporte de adherencia | No cambió: los controles no cuentan como tomas |

## Prueba manual de la ubicación del teléfono (checklist de la Fase 6U.5)

Se corre en la compilación conjunta con el A52, junto con el checklist 6U.4a de la app. Requiere una cuenta de prueba de la persona y dos acompañantes de prueba, uno con `gestion_completa` y otro con `lectura`.

| # | Paso | Resultado esperado |
|---|---|---|
| 1 | Sin el permiso, abrir el detalle de la persona | "Ubicación del teléfono": dice que no dio permiso y que lo puede activar desde su app. **No** aparece "Ver ubicación" |
| 2 | Con `gestion_completa`: "Activar como apoyo" y confirmar | Aparece "Lo activaste vos, como apoyo, el …". En la app de la persona, "Lo activó …, que te acompaña" |
| 3 | "Ver ubicación del teléfono" con la app de la persona cerrada | "Buscando…"; en menos de 60 s, "Ubicación del teléfono: hace …" y el enlace al mapa. La persona recibe "… consultó tu ubicación" |
| 4 | Repetir con el teléfono en modo avión | A los 60 s: "El teléfono no respondió todavía" y la última conocida con su antigüedad |
| 5 | La persona desactiva el permiso desde su app; en el panel, "Ver ubicación" | "Ya no tenés permiso para ver su ubicación." Al recargar, ya no aparece el botón |
| 6 | Con la cuenta de `lectura`, una caída del reloj | La caída aparece "Sin ubicación" y, cuando responde el teléfono, se completa sola con "Ver en el mapa" (excepción de emergencia), aunque no tenga el permiso |
| 7 | Revisar la página | No hay mapas incrustados ni coordenadas en texto; el aviso de mejor esfuerzo está visible |
