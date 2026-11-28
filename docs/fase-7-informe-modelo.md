# Informe del modelo de adherencia (adherencia_logistica v1)

Generado por `python -m app.ml.entrenar` (etapa 7.3, docs/fase-7-ia.md). Datos **sintéticos** (regla 7.8): las métricas validan el método, no la eficacia en personas reales.

## Datos
- **Semilla:** 20261020; 1000 personas sintéticas, 200 por perfil (adherente, nocturno, fin_de_semana, deterioro, ruido).
- **Tomas omitidas:** 15,0 % del total (clases desbalanceadas).
- **División por persona, estratificada por perfil** (ninguna persona está en dos grupos):
  - entrenamiento: 122591 tomas de 700 personas;
  - validación: 24734 tomas de 150 personas;
  - prueba: 24568 tomas de 150 personas.
- **Variables (4):** adherencia_7d, demora_promedio_min, dia_semana y franja_horaria, calculadas con app/variables.py (el mismo código que producción). Gu et al. (2021) encontraron que el historial de comportamiento fue el predictor dominante de la adherencia (94 % de la importancia de las variables), con el día de la semana entre las más relevantes. Este proyecto prioriza variables de comportamiento y contexto sobre las demográficas, pero con datos sintéticos usa un modelo lineal de cuatro variables, explicable. Detalle en docs/fase-7-ia.md.

## Comparación de candidatos
El corte de cada candidato se elige en **validación** (el que maximiza F1). Las métricas de abajo son de **prueba**.

| Candidato | Corte | Precision | Recall | F1 | AUC | Brier |
|---|---|---|---|---|---|---|
| baseline de reglas (1 - adherencia_7d) | 0,286 | 0,244 | 0,444 | 0,315 | 0,628 | 0,133 |
| regresión logística | 0,153 | 0,241 | 0,579 | 0,341 | 0,671 | 0,122 |
| regresión logística con class_weight='balanced' | 0,502 | 0,238 | 0,593 | 0,339 | 0,672 | 0,230 |
| **regresión logística con class_weight='balanced', recalibrada (Platt): modelo final** | 0,152 | 0,238 | 0,593 | 0,339 | 0,672 | 0,122 |

**Elegido por la regla del plan (mejor F1 en validación):** regresión logística con class_weight='balanced'. F1 en validación: 0,3382 con balanceo contra 0,3378 sin balanceo. **La diferencia es despreciable**: con estas 4 variables, el balanceo no mejora la decisión, solo mueve el corte.
El modelo final supera al baseline en prueba: F1 0,339 contra 0,315, AUC 0,672 contra 0,628.

## Intervalos de confianza (bootstrap por persona)
IC95 % por percentiles (2,5 y 97,5) con 2000 réplicas (semilla 20261020). Se remuestrean con reemplazo las 150 personas del grupo de prueba, no las tomas: las tomas de una persona están correlacionadas y remuestrearlas sueltas estrecharía el intervalo. El corte de cada candidato queda fijo (el elegido en validación); no se reoptimiza en cada réplica. AUC y Brier no dependen del corte.

| Candidato | Precision | Recall | F1 | AUC | Brier |
|---|---|---|---|---|---|
| baseline de reglas (1 - adherencia_7d) | 0,244 [0,225–0,262] | 0,444 [0,402–0,484] | 0,315 [0,290–0,340] | 0,628 [0,609–0,648] | 0,133 [0,124–0,143] |
| regresión logística | 0,241 [0,227–0,257] | 0,579 [0,539–0,618] | 0,341 [0,320–0,362] | 0,671 [0,651–0,689] | 0,122 [0,114–0,132] |
| regresión logística con class_weight='balanced' | 0,238 [0,224–0,253] | 0,593 [0,552–0,632] | 0,339 [0,319–0,360] | 0,672 [0,652–0,690] | 0,230 [0,221–0,238] |
| **regresión logística con class_weight='balanced', recalibrada (Platt): modelo final** | 0,238 [0,224–0,253] | 0,593 [0,552–0,632] | 0,339 [0,319–0,360] | 0,672 [0,652–0,690] | 0,122 [0,114–0,132] |

Diferencias con las mismas réplicas (bootstrap pareado), IC95 % con 4 decimales:
- modelo final menos baseline: F1 [0,0139 a 0,0369], AUC [0,0334 a 0,0543];
- con ponderación menos sin ponderación (cada una con su corte): F1 [−0,0033 a 0,0011], AUC [−0,0001 a 0,0015].

Si el intervalo de una diferencia no incluye el 0, la diferencia no se explica solo por cuáles personas quedaron en el grupo de prueba.

## Calibración (Brier)
El Brier mide qué tan cerca están las probabilidades de lo que pasó (0 es perfecto; menos es mejor). Importa porque `score_riesgo` se define en el modelo de datos como **probabilidad estimada de incumplimiento (0..1)**.

- Regresión logística sin balanceo: Brier 0,122.
- Regresión logística con `class_weight='balanced'`: Brier 0,230. El balanceo deforma las probabilidades: sobrestima el riesgo de todas las tomas.
- **Recalibrada con Platt** (ajustada en validación): Brier 0,122. Es una transformación monótona: no cambia el orden de las tomas ni el AUC. El corte se vuelve a elegir en validación sobre la escala calibrada.

Por eso el modelo final guarda el clasificador balanceado **más** su recalibración: `score_riesgo` vuelve a ser una probabilidad honesta, como pide el modelo de datos.

## Lectura honesta de las métricas
- **Precision de 23,8 %:** de cada 4 alertas, aproximadamente 1 corresponde a una toma que se iba a olvidar. Es aceptable porque la alerta es un recordatorio amable a la persona, no un aviso a terceros.
- **Recall de 59,3 %:** se anticipa más de la mitad de los olvidos. Los demás siguen cubiertos por la alarma local y el aviso de toma omitida.
- **AUC moderado:** con 4 variables y perfiles que incluyen ruido puro, el techo es bajo. Más precisión exigiría más variables, que se descartaron a propósito por explicabilidad.

## Coeficientes (explicabilidad)
Regresión logística: cada coeficiente es el cambio en el log-odds de olvido. La razón de odds es su exponencial (mayor que 1 aumenta el riesgo; menor que 1 lo reduce). Las numéricas están estandarizadas: el efecto es por desvío estándar. Las categorías se comparan contra domingo y contra la mañana.

| Variable | Coeficiente | Razón de odds |
|---|---|---|
| intercepto | 0,029 | 1,030 |
| adherencia_7d (por desvío estándar) | -0,378 | 0,685 |
| demora_promedio_min (por desvío estándar) | 0,229 | 1,258 |
| dia_semana = lunes (vs domingo) | -0,430 | 0,650 |
| dia_semana = martes (vs domingo) | -0,415 | 0,660 |
| dia_semana = miercoles (vs domingo) | -0,376 | 0,687 |
| dia_semana = jueves (vs domingo) | -0,402 | 0,669 |
| dia_semana = viernes (vs domingo) | -0,378 | 0,686 |
| dia_semana = sabado (vs domingo) | 0,052 | 1,053 |
| franja_horaria = tarde (vs mañana) | 0,015 | 1,015 |
| franja_horaria = noche (vs mañana) | 0,383 | 1,467 |

Los coeficientes son del clasificador balanceado, **antes** de la recalibración. Como Platt es monótona, el signo y el peso relativo de cada variable se mantienen (qué aumenta o reduce el riesgo, y cuánto más que otra); lo que cambia es la escala final de la probabilidad.

**Lectura:** más adherencia reciente en la franja reduce el riesgo y más demora lo aumenta. De lunes a viernes el riesgo es menor que el fin de semana. La noche es la franja de más riesgo. Son los patrones que los perfiles sintéticos declaran: el modelo los aprende y se pueden explicar uno por uno.

## Uso en producción (7.4)
- Archivo: `modelos/adherencia_logistica-v1.joblib`, registrado en `prediction.model_registry` con las métricas de prueba (precision, recall, f1).
- Corte de alerta: 0,152.
- Sin 7 días de historia en la franja no hay predicción: no se avisa sin base.
- Nunca diagnostica (regla 7.1): estima la probabilidad de olvidar una toma para recordarla antes.

## Referencias
- Gu, Y., Zalkikar, A., Liu, M., Kelly, L., Hall, A., Daly, K., & Ward, T. (2021). Predicting medication adherence using ensemble learning and deep learning models with large scale healthcare data. *Scientific Reports, 11*, 18961.

