#0 building with "default" instance using docker driver

#1 [prediction-test internal] load build definition from Dockerfile
#1 transferring dockerfile: 568B done
#1 DONE 0.0s

#2 [prediction-test internal] load metadata for docker.io/library/python:3.11-slim
#2 DONE 0.8s

#3 [prediction-test internal] load .dockerignore
#3 transferring context: 2B done
#3 DONE 0.0s

#4 [prediction-test base 1/5] FROM docker.io/library/python:3.11-slim@sha256:61e01f72680f86a5279ad510818ab7b2ee9f049822589d4e34e33e044360356c
#4 DONE 0.0s

#5 [prediction-test internal] load build context
#5 transferring context: 27.62kB done
#5 DONE 0.0s

#6 [prediction-test base 2/5] WORKDIR /app
#6 CACHED

#7 [prediction-test base 3/5] COPY requirements.txt ./
#7 CACHED

#8 [prediction-test base 4/5] RUN pip install --no-cache-dir -r requirements.txt
#8 CACHED

#9 [prediction-test base 5/5] COPY . .
#9 DONE 0.0s

#10 [prediction-test test 1/1] RUN pip install --no-cache-dir -r requirements-dev.txt
#10 0.672 Requirement already satisfied: fastapi<1,>=0.115 in /usr/local/lib/python3.11/site-packages (from -r requirements.txt (line 1)) (0.165.0)
#10 0.675 Requirement already satisfied: uvicorn<1,>=0.30 in /usr/local/lib/python3.11/site-packages (from uvicorn[standard]<1,>=0.30->-r requirements.txt (line 2)) (0.54.0)
#10 0.677 Requirement already satisfied: psycopg<4,>=3.2 in /usr/local/lib/python3.11/site-packages (from psycopg[binary,pool]<4,>=3.2->-r requirements.txt (line 3)) (3.3.9)
#10 0.679 Requirement already satisfied: PyJWT<3,>=2.9 in /usr/local/lib/python3.11/site-packages (from -r requirements.txt (line 4)) (2.15.1)
#10 0.681 Requirement already satisfied: redis<7,>=5 in /usr/local/lib/python3.11/site-packages (from -r requirements.txt (line 5)) (6.4.0)
#10 0.684 Requirement already satisfied: scikit-learn<2,>=1.5 in /usr/local/lib/python3.11/site-packages (from -r requirements.txt (line 7)) (1.9.1)
#10 0.686 Requirement already satisfied: numpy<3,>=1.26 in /usr/local/lib/python3.11/site-packages (from -r requirements.txt (line 8)) (2.4.6)
#10 0.688 Requirement already satisfied: joblib<2,>=1.4 in /usr/local/lib/python3.11/site-packages (from -r requirements.txt (line 9)) (1.6.0)
#10 0.689 Requirement already satisfied: tzdata>=2024.1 in /usr/local/lib/python3.11/site-packages (from -r requirements.txt (line 11)) (2026.6)
#10 0.975 Collecting pytest<9,>=8 (from -r requirements-dev.txt (line 2))
#10 1.090   Downloading pytest-8.4.2-py3-none-any.whl.metadata (7.7 kB)
#10 1.184 Collecting httpx<1,>=0.27 (from -r requirements-dev.txt (line 3))
#10 1.216   Downloading httpx-0.29.0-py3-none-any.whl.metadata (7.1 kB)
#10 1.270 Requirement already satisfied: starlette>=1.6.0 in /usr/local/lib/python3.11/site-packages (from fastapi<1,>=0.115->-r requirements.txt (line 1)) (1.10.0)
#10 1.272 Requirement already satisfied: anyio>=4.1.0 in /usr/local/lib/python3.11/site-packages (from fastapi<1,>=0.115->-r requirements.txt (line 1)) (4.16.0)
#10 1.277 Requirement already satisfied: pydantic>=2.9.0 in /usr/local/lib/python3.11/site-packages (from fastapi<1,>=0.115->-r requirements.txt (line 1)) (2.14.4)
#10 1.279 Requirement already satisfied: typing-extensions>=4.8.0 in /usr/local/lib/python3.11/site-packages (from fastapi<1,>=0.115->-r requirements.txt (line 1)) (4.16.0)
#10 1.281 Requirement already satisfied: typing-inspection>=0.4.2 in /usr/local/lib/python3.11/site-packages (from fastapi<1,>=0.115->-r requirements.txt (line 1)) (0.4.5)
#10 1.283 Requirement already satisfied: annotated-doc>=0.0.2 in /usr/local/lib/python3.11/site-packages (from fastapi<1,>=0.115->-r requirements.txt (line 1)) (0.0.7)
#10 1.284 Requirement already satisfied: opentelemetry-api>=1.44.0 in /usr/local/lib/python3.11/site-packages (from fastapi<1,>=0.115->-r requirements.txt (line 1)) (1.45.2)
#10 1.295 Requirement already satisfied: click>=7.0 in /usr/local/lib/python3.11/site-packages (from uvicorn<1,>=0.30->uvicorn[standard]<1,>=0.30->-r requirements.txt (line 2)) (8.5.1)
#10 1.298 Requirement already satisfied: h11>=0.8 in /usr/local/lib/python3.11/site-packages (from uvicorn<1,>=0.30->uvicorn[standard]<1,>=0.30->-r requirements.txt (line 2)) (0.16.0)
#10 1.340 Requirement already satisfied: scipy>=1.10.0 in /usr/local/lib/python3.11/site-packages (from scikit-learn<2,>=1.5->-r requirements.txt (line 7)) (1.17.1)
#10 1.342 Requirement already satisfied: narwhals>=2.0.1 in /usr/local/lib/python3.11/site-packages (from scikit-learn<2,>=1.5->-r requirements.txt (line 7)) (2.29.0)
#10 1.344 Requirement already satisfied: threadpoolctl>=3.5.0 in /usr/local/lib/python3.11/site-packages (from scikit-learn<2,>=1.5->-r requirements.txt (line 7)) (3.8.0)
#10 1.362 Requirement already satisfied: cloudpickle>=3.0 in /usr/local/lib/python3.11/site-packages (from joblib<2,>=1.4->-r requirements.txt (line 9)) (3.1.3)
#10 1.433 Collecting iniconfig>=1 (from pytest<9,>=8->-r requirements-dev.txt (line 2))
#10 1.471   Downloading iniconfig-2.3.1-py3-none-any.whl.metadata (2.8 kB)
#10 1.488 Requirement already satisfied: packaging>=20 in /usr/local/lib/python3.11/site-packages (from pytest<9,>=8->-r requirements-dev.txt (line 2)) (26.4)
#10 1.550 Collecting pluggy<2,>=1.5 (from pytest<9,>=8->-r requirements-dev.txt (line 2))
#10 1.582   Downloading pluggy-1.7.0-py3-none-any.whl.metadata (5.0 kB)
#10 1.669 Collecting pygments>=2.7.2 (from pytest<9,>=8->-r requirements-dev.txt (line 2))
#10 1.700   Downloading pygments-2.21.0-py3-none-any.whl.metadata (2.5 kB)
#10 1.799 Collecting certifi (from httpx<1,>=0.27->-r requirements-dev.txt (line 3))
#10 1.832   Downloading certifi-2026.11.20-py3-none-any.whl.metadata (2.5 kB)
#10 1.935 Collecting httpcore==1.* (from httpx<1,>=0.27->-r requirements-dev.txt (line 3))
#10 1.965   Downloading httpcore-1.0.9-py3-none-any.whl.metadata (21 kB)
#10 2.000 Requirement already satisfied: idna in /usr/local/lib/python3.11/site-packages (from httpx<1,>=0.27->-r requirements-dev.txt (line 3)) (3.20)
#10 2.028 Requirement already satisfied: psycopg-binary==3.3.9 in /usr/local/lib/python3.11/site-packages (from psycopg[binary,pool]<4,>=3.2->-r requirements.txt (line 3)) (3.3.9)
#10 2.031 Requirement already satisfied: psycopg-pool in /usr/local/lib/python3.11/site-packages (from psycopg[binary,pool]<4,>=3.2->-r requirements.txt (line 3)) (3.3.3)
#10 2.048 Requirement already satisfied: httptools>=0.8.0 in /usr/local/lib/python3.11/site-packages (from uvicorn[standard]<1,>=0.30->-r requirements.txt (line 2)) (0.9.0)
#10 2.051 Requirement already satisfied: python-dotenv>=0.13 in /usr/local/lib/python3.11/site-packages (from uvicorn[standard]<1,>=0.30->-r requirements.txt (line 2)) (1.2.4)
#10 2.054 Requirement already satisfied: pyyaml>=5.1 in /usr/local/lib/python3.11/site-packages (from uvicorn[standard]<1,>=0.30->-r requirements.txt (line 2)) (6.0.4)
#10 2.058 Requirement already satisfied: uvloop>=0.15.1 in /usr/local/lib/python3.11/site-packages (from uvicorn[standard]<1,>=0.30->-r requirements.txt (line 2)) (0.23.0)
#10 2.060 Requirement already satisfied: watchfiles>=0.20 in /usr/local/lib/python3.11/site-packages (from uvicorn[standard]<1,>=0.30->-r requirements.txt (line 2)) (1.3.0)
#10 2.062 Requirement already satisfied: websockets>=13.0 in /usr/local/lib/python3.11/site-packages (from uvicorn[standard]<1,>=0.30->-r requirements.txt (line 2)) (17.4)
#10 2.124 Requirement already satisfied: annotated-types>=0.6.0 in /usr/local/lib/python3.11/site-packages (from pydantic>=2.9.0->fastapi<1,>=0.115->-r requirements.txt (line 1)) (0.8.0)
#10 2.125 Requirement already satisfied: pydantic-core==2.50.5 in /usr/local/lib/python3.11/site-packages (from pydantic>=2.9.0->fastapi<1,>=0.115->-r requirements.txt (line 1)) (2.50.5)
#10 2.275 Downloading pytest-8.4.2-py3-none-any.whl (365 kB)
#10 2.374    ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 365.8/365.8 kB 3.9 MB/s eta 0:00:00
#10 2.406 Downloading httpx-0.29.0-py3-none-any.whl (73 kB)
#10 2.426    ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 73.5/73.5 kB 4.0 MB/s eta 0:00:00
#10 2.473 Downloading httpcore-1.0.9-py3-none-any.whl (78 kB)
#10 2.483    ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 78.8/78.8 kB 9.5 MB/s eta 0:00:00
#10 2.513 Downloading iniconfig-2.3.1-py3-none-any.whl (7.6 kB)
#10 2.545 Downloading pluggy-1.7.0-py3-none-any.whl (27 kB)
#10 2.596 Downloading pygments-2.21.0-py3-none-any.whl (1.3 MB)
#10 2.722    ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 1.3/1.3 MB 10.2 MB/s eta 0:00:00
#10 2.752 Downloading certifi-2026.11.20-py3-none-any.whl (127 kB)
#10 2.774    ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 127.9/127.9 kB 7.7 MB/s eta 0:00:00
#10 3.009 Installing collected packages: pygments, pluggy, iniconfig, certifi, pytest, httpcore, httpx
#10 4.205 Successfully installed certifi-2026.11.20 httpcore-1.0.9 httpx-0.29.0 iniconfig-2.3.1 pluggy-1.7.0 pygments-2.21.0 pytest-8.4.2
#10 4.205 WARNING: Running pip as the 'root' user can result in broken permissions and conflicting behaviour with the system package manager. It is recommended to use a virtual environment instead: https://pip.pypa.io/warnings/venv
#10 4.432 
#10 4.432 [notice] A new release of pip is available: 24.0 -> 26.3
#10 4.432 [notice] To update, run: pip install --upgrade pip
#10 DONE 4.6s

#11 [prediction-test] exporting to image
#11 exporting layers 0.1s done
#11 writing image sha256:1460e1f3d6c439b8197b5295b2b0c630511a9405a765a76d77822a520ee23c7e done
#11 naming to docker.io/library/recordatorio-vital-prediction-test done
#11 DONE 0.1s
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

