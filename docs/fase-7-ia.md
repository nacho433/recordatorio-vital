# Plan de la Fase 7: IA (aprobado el 2026-10-20)

## Contexto
El anteproyecto promete tres capacidades de IA:
1. **anticipar olvidos** de medicación (alerta proactiva 30–90 min antes);
2. **detectar tendencias** de presión arterial y sugerir consultar a un profesional;
3. **un asistente conversacional** que guía a la persona.

Hoy el servicio `prediction` (Python/FastAPI, puerto 8001) es un esqueleto con dependencias viejas sin usar. `health` ya guarda `vital_readings` cifradas. Los eventos `prediction.riesgo_adherencia` y `health.tendencia_pa_riesgo` existen en el catálogo, pero nadie los publica todavía.

**Hechos verificados en el código:**
- `reminders` ya publica `toma_confirmada` (con `programado_para`, `confirmado_en`, `canal`) y `toma_omitida`: alcanza para construir el historial de adherencia **sin leer el esquema `reminders`** (regla 3).
- Ya existe el patrón de REST interno con `X-Internal-Token` (`reports` → `reminders /internal/users/:id/adherencia`): `prediction` puede pedir así las próximas tomas.
- `notifications.escalation_rules.condicion` es VARCHAR **sin CHECK**: sumar `riesgo_adherencia` y `tendencia_pa_riesgo` son **filas nuevas** (reglas globales), no un cambio de esquema. El vocabulario se valida en la aplicación.
- Las tablas de `prediction` (`adherence_features`, `risk_predictions`, `model_registry`) no estaban en el repo. **Ignacio pasó sus columnas** desde el modelo de datos de la tesina (ver 7.1): se usan tal cual, sin inventar otras.
- Este plan está guardado en `docs/fase-7-ia.md` y referenciado desde CLAUDE.md.

## ¿Hay que instalar algo?
- **Python local: no.** Igual que en la Fase 6, todo corre y se prueba dentro de Docker (etapa `test` + `npm run test:prediction`). scikit-learn, pandas y numpy van en la imagen.
- **Una clave de la API de Claude:** solo para el asistente (7.6). Se crea una cuenta en console.anthropic.com con crédito. La clave va en una variable de entorno del backend, nunca en el repo ni en el teléfono. Los tests usan dobles; la clave hace falta solo para probarlo de verdad.
- **Nada nuevo en el teléfono ni en el panel**, salvo la pantalla del asistente.

## Principios
- **Una etapa = un commit** con tests en verde. 🚩 marca un punto de freno; antes de cada etapa se propone el enfoque.
- **Regla 7.1:** ninguna salida diagnostica. El riesgo de adherencia es "probabilidad de olvido"; la tendencia de presión es "cambio respecto de sus propias mediciones" y siempre sugiere consultar al médico. **Sin umbrales clínicos.**
- **Regla 7.2:** las alarmas locales no cambian. La alerta proactiva es un **extra con conexión**; si no llega, el recordatorio suena igual.
- **Regla 7.4:** la tendencia de presión se calcula **dentro de `health`** (descifra en memoria); el valor nunca sale del servicio. El evento solo lleva `user_id`, ventana y nivel.
- **Regla 7.8:** el modelo de adherencia se entrena con **escenarios sintéticos**, reproducibles con semilla.
- **Explicabilidad para la defensa:** modelos simples e interpretables antes que precisión marginal.

## Decisiones técnicas
| Necesidad | Elección | Alternativa | Por qué |
|---|---|---|---|
| Modelo de adherencia | Regresión logística (scikit-learn), con un baseline de reglas para comparar | Gradient boosting | Coeficientes explicables ante el tribunal; con datos sintéticos, más complejidad no aporta |
| Persistencia del modelo | `joblib` + fila en `model_registry` (versión, métricas, fecha) | MLflow | Una dependencia menos; alcanza para un modelo |
| Tendencia de presión | Estadística: línea base personal (mediana de 28 días) vs últimos 7 días + pendiente Theil-Sen, nivel según la variabilidad propia | Modelo entrenado | No hay datos reales para entrenar; es honesto, explicable y no usa umbrales clínicos |
| Base de datos (Python) | `psycopg` 3, igual que `health` (se quitan SQLAlchemy y psycopg2 sin usar) | — | Un solo estilo en los servicios Python |
| Bus en Python | Publicador de `health/app/bus.py` + consumidor con grupos (XREADGROUP/XACK), compatible con el bus Node | Celery | Mismo Redis Streams |
| Asistente | `@anthropic-ai/sdk` (SDK oficial) en un endpoint Node del backend | fetch directo | SDK oficial: tipos y manejo de errores |
| Modelo del asistente | **Claude Haiku 5.5** (`claude-haiku-5-5`), elegido por Ignacio | Claude Opus 5.5 | US$0,10 / US$0,50 por millón de tokens y baja latencia; alcanza para frases simples. Se usa esfuerzo bajo. No tiene modelo de respaldo ante un rechazo: la app responde con la derivación al acompañante |
| Proxy del asistente | **Ruta en el servicio `voice`** (`/voice/asistente`), elegido por Ignacio | Servicio nuevo | Ya es el servicio conversacional; no suma contenedor |
| Destinatario de la alerta proactiva | **Solo la persona**, elegido por Ignacio | Persona y acompañantes | Preserva la autonomía; los acompañantes siguen enterándose si la toma se omite |
| Columnas de `prediction` | **Las pasa Ignacio** (documento de modelo de datos) | — | Igual que en las fases 5 y 6: no se inventan columnas |

---

## Etapa 7.0: Base del servicio `prediction`
- Misma base que `health` 6.0: config, JWT reverificado, errores uniformes, pool `psycopg`, publicador del bus.
- **Consumidor del bus en Python** (grupo `prediction`, ack, reintentos y dead-letter como el bus Node).
- Dockerfile multi-etapa con `test`, servicio `prediction-test` y `npm run test:prediction`.
- **Listo cuando:** pasan pytest y el contenedor responde `/health`.

## Etapa 7.1: Esquema `prediction` (columnas definidas por Ignacio)
**Se usan estas columnas; no se inventan otras.** Son referencias por ID (`user_id` → `auth.users`), sin claves foráneas entre esquemas (regla 3).

```sql
CREATE TABLE IF NOT EXISTS prediction.adherence_features (   -- variables calculadas por ventana
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL,
  ventana_inicio      TIMESTAMPTZ NOT NULL,
  adherencia_7d       NUMERIC,          -- 0..1
  demora_promedio_min NUMERIC,          -- minutos
  dia_semana          SMALLINT,         -- 0..6
  franja_horaria      VARCHAR(20),      -- manana / tarde / noche
  calculado_en        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS prediction.risk_predictions (     -- serie temporal
  id               UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL,
  objetivo_en      TIMESTAMPTZ NOT NULL,   -- la toma futura evaluada; columna de partición
  score_riesgo     NUMERIC,                -- 0..1
  version_modelo   VARCHAR(50),            -- enlaza con model_registry.version POR VALOR (sin FK)
  alerta_disparada BOOLEAN NOT NULL DEFAULT false,
  generado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id, objetivo_en)
) PARTITION BY RANGE (objetivo_en);
-- particiones anuales 2026 y 2027, mismo patrón que reminders.reminder_instances

CREATE TABLE IF NOT EXISTS prediction.model_registry (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre_modelo VARCHAR(100),
  version       VARCHAR(50),
  precision     NUMERIC,
  recall        NUMERIC,
  f1            NUMERIC,
  entrenado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);
```
- **Índices** (no agregan columnas): `adherence_features (user_id, ventana_inicio)` y `risk_predictions (user_id, objetivo_en)`, como el resto de las series temporales.
  - **Ajuste en la 7.1:** el índice de `risk_predictions (user_id, objetivo_en)` es **único**. Así la regla "una predicción por toma" la garantiza la base de datos y no solo el código. Incluye la columna de partición, como exige PostgreSQL. Dos remedios de la misma persona a la misma hora comparten una sola predicción, coherente con la granularidad persona + franja.

### Decisión de diseño: el modelo usa 4 variables
El modelo de adherencia usa **exactamente 4 variables**, las columnas de `adherence_features`:

| Variable | Qué mide | Tipo |
|---|---|---|
| `adherencia_7d` | proporción de tomas confirmadas en los últimos 7 días (0..1) | comportamiento reciente |
| `demora_promedio_min` | demora media en confirmar, en minutos | comportamiento reciente |
| `dia_semana` | día de la toma (0..6) | contexto |
| `franja_horaria` | mañana / tarde / noche | contexto |

**Se descartó la lista más larga del borrador original:** racha de omisiones, tasas de omisión a 14 y 28 días, proporción de confirmaciones por voz y hora exacta. Las razones:
1. **Variables de comportamiento y contexto:** el olvido depende sobre todo del comportamiento reciente (adherencia y demora) y del momento (día y franja).
   - **Evidencia.** Gu et al. (2021) encontraron que, en modelos de aprendizaje automático sobre datos de adherencia a gran escala, **el historial de comportamiento fue el predictor dominante** (concentró el 94 % de la importancia de las variables). Variables contextuales como el **día de la semana** también estuvieron entre las más relevantes. Esto va en línea con evidencia previa de que el comportamiento pasado es más predictivo que variables demográficas como la edad o el género.
   - **Lo que toma este proyecto.** Adopta esa orientación: prioriza variables de comportamiento y contexto sobre las demográficas. Pero, al trabajar con datos sintéticos y sin volumen real, opta por un modelo lineal con cuatro variables (adherencia reciente, demora promedio, día de la semana y franja horaria) para garantizar la explicabilidad (punto 2).
2. **Explicabilidad con datos sintéticos:** con escenarios sintéticos, más variables no aportan información real; agregarían complejidad y riesgo de que el modelo aprenda los supuestos del generador. Con 4 variables, cada coeficiente de la regresión logística se puede explicar ante el tribunal.
   - Los modelos de ensamble y de aprendizaje profundo de Gu et al. (2021) se justifican con datos reales a gran escala, que esta prueba de concepto no tiene (regla 7.8).
3. **Coherencia con el modelo de datos:** las variables son las columnas definidas en la tesina. No se agregan columnas para variables que el modelo no necesita.

**Referencia:** Gu, Y., Zalkikar, A., Liu, M., Kelly, L., Hall, A., Daly, K., & Ward, T. (2021). Predicting medication adherence using ensemble learning and deep learning models with large scale healthcare data. *Scientific Reports, 11*, 18961.
- **Consecuencias de estas columnas en el diseño:**
  - **las variables del modelo son exactamente las de `adherence_features`**: `adherencia_7d`, `demora_promedio_min`, `dia_semana` y `franja_horaria`. Se descarta la lista más larga que había en el borrador (racha, tasas de 14/28 días, proporción por voz);
  - **la granularidad es persona + franja**, no remedio: el riesgo se estima para la persona en esa franja;
  - **una predicción por toma:** se evita duplicar por `(user_id, objetivo_en)`, y `alerta_disparada` marca si ya se avisó. `risk_predictions` no guarda el id de la instancia; ese id viaja solo en el evento;
  - **`model_registry` guarda precision, recall y f1.** AUC y calibración quedan en el informe versionado en `docs/`, no en la tabla;
  - **el archivo del modelo** (`joblib`) no tiene columna: se guarda en un volumen como `modelos/<nombre_modelo>-<version>.joblib`, una convención de nombre que se documenta.
- **Franjas** (se propone en la 7.2 y se documenta): mañana de 05:00 a 11:59, tarde de 12:00 a 18:59, noche de 19:00 a 04:59, en la zona horaria de la persona.
- **Listo cuando:** la migración es idéntica a esta (test de columnas sentencia por sentencia, como en la 6.1) y la corre el job `migrate`.

## Etapa 7.2: Datos sintéticos 🚩
- Generador reproducible (semilla) de historiales de tomas con perfiles:
  - adherente;
  - olvidos nocturnos;
  - olvidos de fin de semana;
  - deterioro progresivo;
  - ruido aleatorio.
- Cada perfil queda documentado con su supuesto, para la defensa.
- **Listo cuando:** los tests verifican que cada perfil produce el patrón que declara.

### Enfoque aprobado (2026-10-20)
- **Población: 1000 personas sintéticas, 200 por perfil**, para cumplir con los "más de 1000 escenarios" que promete el anteproyecto. Cada una tiene 90 días con 1 a 3 tomas diarias en horarios fijos, y todo es reproducible con una semilla.
- **Supuestos por perfil:**

  | Perfil | Supuesto |
  |---|---|
  | adherente | ~5 % de omisión |
  | olvidos nocturnos | ~35 % de omisión de noche, ~5 % en el resto |
  | fin de semana | ~30 % de omisión sábados y domingos |
  | deterioro progresivo | la omisión pasa de 5 % a 40 % a lo largo de los 90 días |
  | ruido aleatorio | ~15 % de omisión sin patrón |

- **Demora al confirmar:** distribución log-normal. Supuesto: quien tiende a olvidar también confirma más tarde.
- **El generador produce los mismos hechos que publica `reminders`** (toma confirmada con su demora, o toma omitida). **Las 4 variables se calculan con el mismo código que usa producción** (7.4): el modelo se entrena con exactamente lo que después va a ver.
- **Franjas:** mañana de 05:00 a 11:59, tarde de 12:00 a 18:59, noche de 19:00 a 04:59, en la zona horaria de la persona.

### Resultado de la 7.2 (semilla 20261020)
- **Población generada:** 1000 personas y 186.390 tomas.
- **Dataset para la 7.3:** 171.893 filas. Son las tomas con al menos 7 días de historia previa; las 4 variables se calculan con `app/variables.py`, el código de producción.
- **El 15,0 % de las tomas del dataset son omisiones:** las clases están desbalanceadas, y eso confirma que hay que evaluar `class_weight='balanced'` en la 7.3.
- **Tasa de omisión observada por perfil y franja** (coincide con cada supuesto):

  | Perfil | Mañana | Tarde | Noche |
  |---|---|---|---|
  | adherente | 5,0 % | 5,2 % | 5,2 % |
  | nocturno | 4,7 % | 5,2 % | **35,3 %** |
  | fin de semana | 11,8 % | 11,8 % | 11,8 % |
  | deterioro | 22,2 % | 22,8 % | 22,1 % |
  | ruido | 15,1 % | 15,4 % | 15,2 % |

  - **Fin de semana:** el 11,8 % es el promedio de toda la semana (~30 % sábados y domingos y ~5 % el resto).
  - **Deterioro:** el promedio de los 90 días (crece de ~5 % a ~40 %).
- **Definiciones del cálculo de variables** (`app/variables.py`):
  - `adherencia_7d` y `demora_promedio_min` se calculan **por persona y franja**, sobre los 7 días previos a la toma;
  - solo se usan tomas anteriores: nunca información del futuro;
  - sin historia en la franja, valen `None` (la 7.3 decide cómo completarlas);
  - `dia_semana` usa 0 = domingo, como `reminders.dias_semana`.
- **Dependencia nueva: `tzdata`.** Trae la base de zonas horarias IANA (América/Argentina/Buenos_Aires), que la imagen `python:3.11-slim` no incluye. La alternativa era instalar el paquete del sistema en el Dockerfile; el de pip queda versionado con el resto de las dependencias.

## Etapa 7.3: Modelo de adherencia 🚩
- **Variables:** exactamente las columnas de `adherence_features`: `adherencia_7d`, `demora_promedio_min`, `dia_semana` y `franja_horaria` (codificada por categoría).
- **Para evaluar (nota del 2026-10-20):** `class_weight='balanced'` en la regresión logística, porque las clases están desbalanceadas (la mayoría de las tomas se confirman). Se compara con y sin balanceo sobre las mismas métricas antes de elegir.
- **Entrenamiento:** `python -m app.ml.entrenar`, con validación separada por persona sintética (sin fuga de datos).
- **Métricas:**
  - precision, recall y f1 se guardan en `model_registry`;
  - AUC y calibración (Brier) van al informe en `docs/`;
  - todo se compara con el baseline de reglas.
- **Registro:** fila en `model_registry` (`nombre_modelo`, `version`) y archivo `modelos/<nombre_modelo>-<version>.joblib`.
- **Listo cuando:** el modelo supera al baseline en validación y el informe de métricas queda versionado en `docs/`.

### Resultado de la 7.3 (informe completo en [`docs/fase-7-informe-modelo.md`](fase-7-informe-modelo.md))
- **Elegido por la regla del plan:** regresión logística con `class_weight='balanced'`. El F1 en validación queda **prácticamente empatado** con la versión sin balanceo (0,3382 contra 0,3378): con 4 variables, el balanceo no mejora la decisión, solo mueve el corte.
- **Calibración:** el balanceo empeoró el Brier de 0,122 a 0,230, y `score_riesgo` se define como probabilidad estimada.
  - Se aplicó la rama prevista en el plan ("si el balanceo gana… recalibro"): **recalibración de Platt** ajustada en validación. El Brier vuelve a 0,122, con el mismo AUC y las mismas decisiones.
  - El modelo guardado incluye la recalibración (`probabilidad()` en `app/ml/entrenar.py`).
- **Prueba (personas que el modelo nunca vio):**
  - modelo: precision 0,238, recall 0,593, F1 0,339, AUC 0,672;
  - baseline de reglas: F1 0,315 y AUC 0,628.
- **Coeficientes coherentes con los perfiles:** la adherencia reduce el riesgo, la demora lo aumenta, el fin de semana y la noche lo aumentan. La tabla completa está en el informe.
- **Registro:** `prediction.model_registry` guarda `adherencia_logistica v1` con las métricas de prueba. El archivo está en el volumen `modelos` (`docker compose run --rm prediction python -m app.ml.entrenar`).

## Etapa 7.4: Inferencia y alerta proactiva
- `prediction` consume `toma_confirmada` / `toma_omitida` y recalcula `adherence_features` de la persona en esa franja: una fila por ventana, con `ventana_inicio` y `calculado_en`.
- **Job cada 15 min:**
  - pide a `reminders` las tomas de los próximos 30–90 min (endpoint interno nuevo, mismo patrón que `/internal/users/:id/adherencia`);
  - calcula el riesgo con las últimas variables de esa persona y franja;
  - guarda en `risk_predictions` (`objetivo_en` = hora de la toma, `version_modelo` = la versión vigente del registro);
  - si supera el corte elegido en validación y `alerta_disparada` es false, publica `prediction.riesgo_adherencia` con `instance_id`, `user_id` y `objetivo_en`, y marca `alerta_disparada = true`. Así hay una sola alerta por toma.
- **`notifications`:** suma `riesgo_adherencia` a sus suscripciones, con una regla global sembrada por migración de **datos** (`notificar_usuario`, demora 0). El aviso es amable: "En un rato te toca tu Enalapril".
- **Listo cuando:** un test de contrato verifica toma omitida → features → predicción → aviso en `notification_log`.

## Etapa 7.5: Tendencia de presión (en `health`)
- **Job diario por persona** con suficientes lecturas: compara la línea base personal con los últimos 7 días y calcula la pendiente.
  - Si hay un cambio sostenido, registra `health_alerts` (`tendencia_pa`, `ventana_inicio`/`fin`, nivel) y publica `health.tendencia_pa_riesgo` **sin valores**.
- **`notifications`:** regla global hacia la persona y sus acompañantes. Texto: "Notamos un cambio en las mediciones del reloj de los últimos días. Conviene comentarlo con su médico."
- **Panel:** la alerta aparece en "Salud" (6.4); el gráfico marca la ventana sin colores de riesgo.
- **Listo cuando:** los tests con series simuladas (estable, cambio sostenido, un pico aislado) solo alertan en el cambio sostenido.

### Enfoque aprobado (2026-10-20)
- **Datos mínimos:** al menos 8 lecturas en la base (los 28 días anteriores a la última semana) y al menos 4 en los últimos 7 días. Con menos, no hay análisis.
- **La persona se compara consigo misma**, por separado en sistólica y diastólica:
  - z = (mediana de los últimos 7 días − mediana de la base) / desvío robusto de la base (1,4826 × MAD);
  - **sostenido** significa que al menos el 70 % de las lecturas recientes están del mismo lado de la mediana de la base. Un pico aislado no alcanza;
  - la **pendiente de Theil-Sen** (base + última semana) tiene que ir en la misma dirección.
- **Nivel según |z|:** 1,5 a 2 es bajo, 2 a 3 es medio y 3 o más es alto.
  - En términos estadísticos, z≈2 está cerca del percentil 95 y z≈3 del 99,7.
  - El piso de 1,5 busca detectar temprano en un sistema de alerta, no de diagnóstico. **Es un parámetro ajustable:** si en las pruebas hay demasiadas alertas de nivel bajo, se sube a 2,0.
  - Los frenos contra el exceso de alertas son el 70 % sostenido y no repetir en 7 días.
- **Las dos direcciones, subida y bajada (decisión de Ignacio):** en adultos mayores, una baja sostenida de la presión (hipotensión) es tan relevante como una subida. Puede causar mareos, caídas y desmayos, y ser señal de deshidratación o de un efecto de la medicación. El texto del aviso es neutro y sirve para las dos.
- **Sin umbrales clínicos** (nunca 140/90): el cambio se mide respecto de la propia variabilidad de la persona.
- **No se repite** si ya hubo una alerta de tendencia en los últimos 7 días. Si el bus falla, la alerta queda con `notificado = false` y el job siguiente reintenta.
- **El evento no lleva valores:** solo `user_id`, la ventana y el nivel. Las lecturas se descifran en memoria dentro de `health` (regla 7.4).
- **Destinatarios (persona y acompañantes)**, distinto de la alerta proactiva de 7.4, que va solo a la persona. Es coherente:
  - el aviso de adherencia es un **empujón amable** que preserva la autonomía;
  - una tendencia sostenida de presión es una **señal de salud real** que amerita que la red de cuidado se entere, como las caídas y las omisiones.
- **Panel:** la ventana se sombrea en gris neutro sobre el gráfico, sin colores de riesgo.

### Evidencia para el piso de 1,5 (simulación de la 7.5)

> **Actualización del 2026-11-19: la evidencia vigente es la del guion versionado.** La simulación de abajo se corrió al hacer la etapa, pero su código no quedó en el repositorio y su diseño no se registró completo. La reemplaza `services/health/app/simulacion_tendencia.py` (commit `dcae781`), que evalúa cada serie con el `analizar()` real del servicio. Diseño citado: `--desplazar sistolica` (solo la máxima se desplaza, el caso más conservador), una lectura por día, valores enteros, semilla 20261119 y 1000 series por escenario.
>
> | Escenario | Piso 1,5 | De ellas, nivel bajo | Piso 2,0 |
> |---|---|---|---|
> | sin cambio real (falsas alertas) | 27 (2,7 %) | 16 (1,6 %) | 11 (1,1 %) |
> | +5 mmHg | 347 (34,7 %) | 171 (17,1 %) | 176 (17,6 %) |
> | +8 mmHg | 796 (79,6 %) | 231 (23,1 %) | 565 (56,5 %) |
> | +12 mmHg | 990 (99,0 %) | 56 (5,6 %) | 934 (93,4 %) |
> | −8 mmHg (bajada) | 813 (81,3 %) | 223 (22,3 %) | 590 (59,0 %) |
>
> El piso de 2,0 es el de 1,5 menos el nivel bajo. Con `--desplazar ambas`, +8 mmHg se detecta en el 96,0 % de las series con el piso de 1,5. **El piso de 1,5 se mantiene:** suma 1,6 puntos de falsas alertas, todas de nivel bajo, y detecta +8 mmHg en el 79,6 % de las series, contra el 56,5 %. La tabla siguiente queda solo como historial.

**Historial (simulación original, sin versionar):**
Son 1000 series simuladas por escenario: 35 días de lecturas alrededor de 125/80 con ruido normal (desvío de 4 mmHg), y la última semana desplazada.

| Escenario | Alertas con piso 1,5 | Alertas con piso 2,0 |
|---|---|---|
| sin cambio real (falsas alertas) | 2,8 % (1,3 % de nivel bajo) | 1,5 % |
| +5 mmHg | 34 % | 18 % |
| +8 mmHg | 81 % | 58 % |
| +12 mmHg | 99 % | 95 % |
| −8 mmHg (bajada) | 80 % | 58 % |

- **Conclusión: no hay exceso de alertas de nivel bajo y el piso queda en 1,5.** Suma 1,3 puntos de falsas alertas y a cambio detecta un cambio moderado (8 mmHg) en el 81 % de los casos, contra el 58 % del piso de 2,0.
- **Límite:** las cifras son por análisis. El job corre a diario con ventanas que se superponen y "no repetir en 7 días" frena las repeticiones, así que la tasa por persona y por mes de uso real hay que medirla en el piloto.

## Etapa 7.6: Asistente conversacional 🚩
- **Endpoint en el backend (proxy):** la clave vive solo ahí.
  - el cliente envía las últimas N vueltas;
  - **el servidor no guarda el texto de las conversaciones**, solo métricas sin contenido (retención mínima, sección 9).
- **Prompt de sistema con las reglas:**
  - no diagnosticar ni sugerir dosis, y derivar cualquier consulta médica al médico o al acompañante;
  - frases cortas y simples, en español rioplatense.
  - Se suma un filtro previo por reglas que detecta consultas médicas y responde con la derivación sin llamar al modelo.
- **Contexto mínimo:** solo lo necesario de la persona (nombre y tomas de hoy), nunca datos de salud cifrados.
- **Límites:** `max_tokens` bajo, límite de mensajes por persona y por día (Redis) y manejo de `stop_reason` (`refusal`, `max_tokens`).
- **App:** pantalla "Asistente" en texto, con la opción de responder en voz (reusa TTS de la Fase 5). Solo con conexión: sin red lo dice y ofrece llamar al acompañante.
- **Listo cuando:** los tests con el SDK simulado verifican la derivación médica, que no se guarda texto y los límites; hay una prueba manual con la clave real.

### Enfoque aprobado (2026-10-20)
- **Endpoint `POST /voice/asistente`**, solo para el adulto mayor.
  - La app envía las últimas 6 vueltas (hasta 500 caracteres cada una).
  - La respuesta dice su origen: `modelo`, `derivacion`, `limite` o `sin_servicio`.
- **Defensa en dos capas:**
  1. **Filtro por reglas antes del modelo**, que no llama a Claude:
     - consultas médicas (dosis, "cuánto tomo", "puedo dejar", síntomas, dolores, mezclar remedios) → derivación al médico o al acompañante;
     - emergencias ("me caí", "no puedo respirar", "dolor de pecho") → "Usá el botón Necesito ayuda". Sin números de emergencia: fuera de alcance.
  2. **Prompt de sistema restrictivo:** no diagnostica ni sugiere dosis, deriva siempre, usa frases cortas en español rioplatense y nunca dice que hizo algo en la app (no toma acciones).
- **Contexto mínimo:** el nombre de pila y las tomas de hoy (remedio, hora y estado), enviadas por la app desde su copia local. Nunca datos de salud cifrados.
- **Ampliación del contexto (2026-11-28, al grabar el video):**
  - **Problema:** al preguntar por los turnos, el asistente respondía que no había ninguno, aunque la persona tenía una cita cargada para ese día. No los veía porque no estaban en su contexto, pero no lo decía. Para una persona mayor eso es peor que no saber.
  - **Ampliación:** además de las tomas de hoy, viajan la fecha local de hoy, las tomas de mañana (de la copia local, que cubre 48 h) y las citas de los próximos 7 días (del servidor, porque el asistente ya necesita red), hasta 10. De cada cita van solo el título, la fecha y la hora; nunca las notas, el lugar, el profesional ni ningún ID. Su sensibilidad es comparable a la del nombre de un remedio, que ya viajaba.
  - **Si fallan las citas, falla la pregunta:** nunca se envía una lista de citas vacía que haga decir "no tenés turnos".
  - **Prompt:** el asistente solo conoce lo que figura en esos datos. Si le preguntan por otra cosa, dice que no lo puede ver y que lo revise en la app o con su acompañante; nunca dice que algo no existe.
  - **Filtro:** "¿qué tengo?" sigue siendo una consulta médica, pero ya no lo es cuando pregunta por la agenda ("¿qué tengo que tomar hoy?", "¿qué tengo esta semana?"). Antes esas preguntas se derivaban al médico.
- **Modelo:**
  - `claude-haiku-5-5` con esfuerzo bajo y un máximo de 400 tokens, con el SDK oficial `@anthropic-ai/sdk`;
  - ante un rechazo (`refusal`) o una respuesta cortada (`max_tokens`), se devuelve un mensaje seguro que deriva al acompañante;
  - **sin prompt caching:** el prompt de sistema es más corto que el mínimo cacheable, así que no ahorraría nada.
- **Límites y retención:**
  - **50 mensajes por persona por día**, con un contador en Redis que vence al día siguiente;
  - **no se guarda texto**, ni en la base ni en los logs: solo ese contador.
  - **Límite honesto:** Anthropic conserva lo que recibe según su política de retención. Por eso solo viaja el nombre de pila, nunca el ID ni datos de salud.
- **Clave:** `ANTHROPIC_API_KEY`, solo en el entorno del servicio `voice`. Nunca en el repo ni en el teléfono.
- **App:**
  - pantalla "Asistente" en texto, con la opción de escuchar la respuesta (TTS de la Fase 5);
  - sin red lo dice y ofrece llamar al acompañante.
  - **El código queda multiplataforma, pero la validación es en Android**, por coherencia con el piloto (decisión de Ignacio): iOS no se puede probar.

## Cierre
- `bash scripts/e2e-ia.sh`: escenario sintético → alerta proactiva; serie de presión → alerta de tendencia; asistente (con la clave, opcional).
- Plan guardado en `docs/fase-7-ia.md` (UTF-8 sin BOM) y referenciado desde CLAUDE.md.
- Commit `Fase 7: IA completa`.

## Estado del cierre (2026-10-20)
- **Completa en código.** Todas las etapas están commiteadas con sus tests en verde: 7.0, 7.1, 7.2, 7.3, 7.4, 7.5 y 7.6.
- **Script e2e: `bash scripts/e2e-ia.sh`.** Encadena la alerta proactiva (`e2e-prediccion.sh`), la tendencia de presión (`e2e-tendencia.sh`) y el asistente. Del asistente verifica:
  - el filtro por el gateway, sin clave;
  - una respuesta real del modelo, si el servicio `voice` tiene la clave;
  - que el log no contenga texto de la conversación.
- **Correcciones de robustez al cerrar:**
  - el test de contrato y el e2e de salud ya no comparan el reloj de la PC con el del contenedor: cuentan los avisos antes y después;
  - la verificación de "cifrado en reposo" dejó de buscar subcadenas de 2 bytes en datos aleatorios (falso positivo ~1 de cada 2000). Ahora verifica la estructura de AES-GCM y que ningún valor sea legible (`services/health/tests/utiles.py`).
- **Pendiente:**
  - la prueba manual del asistente con la clave real (checklist 7.6 en `apps/mobile/README.md`);
  - los checklists de dispositivo de las fases anteriores.
- **Bibliografía resuelta (2026-10-20):** la referencia genérica a "Chen et al." se reemplazó por Gu et al. (2021), con la cita completa en la decisión de diseño de las 4 variables y en el informe del modelo.

## Riesgos y límites (para la defensa)
- **Datos sintéticos:** las métricas validan el método, no la eficacia en personas reales.
- **La tendencia de presión no es un modelo entrenado:** es detección estadística de cambio respecto de la propia persona, y depende de que el reloj mida con regularidad.
- **Asistente:** depende de un servicio externo pago y de conexión; puede equivocarse, por eso tiene filtro previo, prompt restrictivo y nunca toma acciones.
- **Desarrollador único:** 7.5 y 7.6 son independientes y podrían recortarse si el tiempo aprieta.

## Verificación
- `npm run test:prediction` y `npm run test:health` (pytest en Docker); `npm test` en la raíz; `npm test` y `npm run test:contrato` en `apps/mobile`; vitest del panel.
- `bash scripts/e2e-ia.sh` con el entorno levantado.
- Prueba manual del asistente con la clave real.
