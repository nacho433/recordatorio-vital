"""Entrenamiento del modelo de adherencia (etapa 7.3, docs/fase-7-ia.md).

    python -m app.ml.entrenar [--sin-registro] [--informe RUTA]

1. Datos: población sintética de la 7.2 (1000 personas), variables calculadas
   con app/variables.py (el código de producción).
2. División POR PERSONA, estratificada por perfil: 70 % entrenamiento,
   15 % validación, 15 % prueba. Ninguna persona está en dos grupos.
3. Candidatos: baseline de reglas (riesgo = 1 - adherencia_7d), regresión
   logística y regresión logística con class_weight='balanced'.
4. Elección: mejor F1 en validación, con el corte que maximiza F1 en
   validación. Las métricas finales salen de prueba (que no se usa antes).
5. Calibración: el balanceo mejora el recall pero deforma las probabilidades;
   el informe compara el Brier de cada candidato.
6. Registro: model_registry (precision, recall, f1), archivo
   modelos/<nombre_modelo>-<version>.joblib e informe con AUC, Brier y la
   tabla de coeficientes.
"""
import argparse
import math
import os
import random
import sys
from dataclasses import dataclass
from pathlib import Path

import joblib
import numpy as np
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, f1_score, precision_recall_curve, precision_score, recall_score, roc_auc_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import FunctionTransformer, OneHotEncoder, StandardScaler

from app.ml.sinteticos import PERFILES, POR_PERFIL, SEMILLA, construir_dataset, generar_poblacion
from app.variables import FRANJAS

NOMBRE_MODELO = "adherencia_logistica"
VERSION = "v1"
NUMERICAS = ["adherencia_7d", "demora_promedio_min"]
CATEGORICAS = ["dia_semana", "franja_horaria"]
VARIABLES = NUMERICAS + CATEGORICAS
DIAS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"]
# Referencia del marco teórico de la tesina (variables del modelo, docs/fase-7-ia.md)
REFERENCIA_GU_2021 = (
    "Gu, Y., Zalkikar, A., Liu, M., Kelly, L., Hall, A., Daly, K., & Ward, T. (2021). Predicting medication adherence "
    "using ensemble learning and deep learning models with large scale healthcare data. *Scientific Reports, 11*, 18961."
)


# --- Datos -----------------------------------------------------------------

def dividir_por_persona(filas: list[dict], semilla: int = SEMILLA, proporciones=(0.70, 0.15, 0.15)):
    """Asigna cada PERSONA a entrenamiento, validación o prueba, por perfil."""
    rng = random.Random(semilla)
    grupo_de: dict[str, str] = {}
    for perfil in sorted({f["perfil"] for f in filas}):
        personas = sorted({f["persona"] for f in filas if f["perfil"] == perfil})
        rng.shuffle(personas)
        n_ent = round(len(personas) * proporciones[0])
        n_val = round(len(personas) * proporciones[1])
        for i, p in enumerate(personas):
            grupo_de[p] = "entrenamiento" if i < n_ent else "validacion" if i < n_ent + n_val else "prueba"
    grupos = {"entrenamiento": [], "validacion": [], "prueba": []}
    for f in filas:
        grupos[grupo_de[f["persona"]]].append(f)
    return grupos


def a_matriz(filas: list[dict]):
    X = np.array([[f["adherencia_7d"], f["demora_promedio_min"], f["dia_semana"], f["franja_horaria"]] for f in filas], dtype=object)
    y = np.array([f["omitida"] for f in filas], dtype=int)
    return X, y


def _a_float(X):
    # Las columnas numéricas llegan como objeto (pueden traer None): se pasan a
    # float con NaN para que el imputador las complete. Función de módulo para
    # que el pipeline se pueda guardar con joblib.
    return np.array([[np.nan if v is None else float(v) for v in fila] for fila in X], dtype=float)


def crear_pipeline(class_weight=None, semilla: int = SEMILLA) -> Pipeline:
    preparacion = ColumnTransformer([
        ("num", Pipeline([("float", FunctionTransformer(_a_float)), ("imputar", SimpleImputer(strategy="median")),
                          ("escalar", StandardScaler())]), [0, 1]),
        ("cat", OneHotEncoder(categories=[list(range(7)), list(FRANJAS)], drop="first", handle_unknown="ignore"), [2, 3]),
    ])
    modelo = LogisticRegression(max_iter=1000, class_weight=class_weight, random_state=semilla)
    return Pipeline([("preparacion", preparacion), ("modelo", modelo)])


# --- Candidatos -----------------------------------------------------------

@dataclass
class Candidato:
    nombre: str
    puntuar: object  # función X -> probabilidad de omisión
    pipeline: Pipeline | None = None


def baseline(entrenamiento_X) -> Candidato:
    """Regla simple: el riesgo es lo que la persona viene olvidando en esa franja."""
    mediana = float(np.nanmedian(_a_float(entrenamiento_X[:, [0]])))

    def puntuar(X):
        adherencia = _a_float(X[:, [0]])[:, 0]
        return 1 - np.where(np.isnan(adherencia), mediana, adherencia)
    return Candidato("baseline de reglas (1 - adherencia_7d)", puntuar)


def logistica(X, y, class_weight=None) -> Candidato:
    p = crear_pipeline(class_weight).fit(X, y)
    nombre = "regresión logística" + (" con class_weight='balanced'" if class_weight else "")
    return Candidato(nombre, lambda Z: p.predict_proba(Z)[:, 1], p)


class Platt:
    """Recalibración de Platt: una regresión logística de una variable sobre el
    log-odds del puntaje original. Transformación monótona (no cambia el orden)."""

    def fit(self, score, y):
        self._lr = LogisticRegression().fit(self._logit(score), y)
        return self

    @staticmethod
    def _logit(score):
        p = np.clip(np.asarray(score, dtype=float), 1e-6, 1 - 1e-6)
        return np.log(p / (1 - p)).reshape(-1, 1)

    def transformar(self, score):
        return self._lr.predict_proba(self._logit(score))[:, 1]


def probabilidad(modelo: dict, X) -> np.ndarray:
    """Probabilidad estimada de olvido con un modelo guardado (la usa la 7.4)."""
    score = modelo["pipeline"].predict_proba(X)[:, 1]
    return modelo["calibracion"].transformar(score) if modelo.get("calibracion") else score


# --- Métricas -------------------------------------------------------------

def mejor_umbral(y, score) -> float:
    """Corte que maximiza F1 (se elige en validación)."""
    precision, recall, umbrales = precision_recall_curve(y, score)
    f1 = 2 * precision[:-1] * recall[:-1] / np.clip(precision[:-1] + recall[:-1], 1e-12, None)
    return float(umbrales[int(np.argmax(f1))])


def metricas(y, score, umbral) -> dict:
    pred = (score >= umbral).astype(int)
    return {
        "precision": float(precision_score(y, pred, zero_division=0)),
        "recall": float(recall_score(y, pred, zero_division=0)),
        "f1": float(f1_score(y, pred, zero_division=0)),
        "auc": float(roc_auc_score(y, score)),
        "brier": float(brier_score_loss(y, np.clip(score, 0, 1))),
    }


REPLICAS_BOOTSTRAP = 2000
METRICAS = ("precision", "recall", "f1", "auc", "brier")


def metricas_rapidas(y, score, umbral) -> dict:
    """Las mismas métricas que `metricas`, sin la validación de entrada de
    scikit-learn, para las 2000 réplicas del bootstrap. Un test verifica que
    coinciden con `metricas`. El AUC usa rangos promedio (empates como sklearn)."""
    from scipy.stats import rankdata
    y = np.asarray(y)
    score = np.asarray(score, dtype=float)
    pred = score >= umbral
    vp = int(np.sum(pred & (y == 1)))
    pp, positivos = int(np.sum(pred)), int(np.sum(y == 1))
    precision = vp / pp if pp else 0.0
    recall = vp / positivos if positivos else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    negativos = len(y) - positivos
    rangos = rankdata(score)
    auc = (rangos[y == 1].sum() - positivos * (positivos + 1) / 2) / (positivos * negativos) if positivos and negativos else float("nan")
    brier = float(np.mean((np.clip(score, 0, 1) - y) ** 2))
    return {"precision": precision, "recall": recall, "f1": f1, "auc": float(auc), "brier": brier}


def bootstrap_por_persona(y, personas, puntajes: dict, umbrales: dict, replicas: int = REPLICAS_BOOTSTRAP,
                          semilla: int = SEMILLA) -> dict:
    """IC95 % por percentiles con bootstrap a nivel de PERSONA.

    Se remuestrean con reemplazo las personas del grupo de prueba, no las tomas:
    las tomas de una persona están correlacionadas, y remuestrearlas sueltas
    estrecharía el intervalo de forma engañosa. Cada réplica toma todas las
    tomas de cada persona sorteada (una persona sorteada dos veces cuenta dos
    veces). El corte de cada candidato queda FIJO (el elegido en validación):
    no se reoptimiza en cada réplica. Todas las réplicas son las mismas para
    todos los candidatos (bootstrap pareado), así que también dan el intervalo
    de la diferencia entre dos candidatos.

    Devuelve {"ic": {candidato: {métrica: (inf, sup)}}, "replicas": {candidato: {métrica: array}},
    "personas": n, "n_replicas": replicas}.
    """
    y = np.asarray(y)
    personas = np.asarray(personas)
    unicas, inversa = np.unique(personas, return_inverse=True)
    orden = np.argsort(inversa, kind="stable")
    cortes = np.cumsum(np.bincount(inversa))[:-1]
    indices_de = np.split(orden, cortes)
    rng = np.random.default_rng(semilla)
    valores = {c: {m: np.empty(replicas) for m in METRICAS} for c in puntajes}
    for r in range(replicas):
        elegidas = rng.integers(0, len(unicas), len(unicas))
        idx = np.concatenate([indices_de[k] for k in elegidas])
        for c, score in puntajes.items():
            m = metricas_rapidas(y[idx], score[idx], umbrales[c])
            for nombre in METRICAS:
                valores[c][nombre][r] = m[nombre]
    ic = {c: {m: tuple(float(v) for v in np.percentile(valores[c][m], [2.5, 97.5])) for m in METRICAS} for c in puntajes}
    return {"ic": ic, "replicas": valores, "personas": len(unicas), "n_replicas": replicas}


def ic_diferencia(boot: dict, a: str, b: str, metrica: str) -> tuple[float, float]:
    """IC95 % por percentiles de (a - b) con las réplicas pareadas."""
    d = boot["replicas"][a][metrica] - boot["replicas"][b][metrica]
    return tuple(float(v) for v in np.percentile(d, [2.5, 97.5]))


def coeficientes(pipeline: Pipeline) -> list[tuple[str, float, float]]:
    """(variable, coeficiente, razón de odds) en el espacio preparado.
    El orden de salida de la preparación es fijo: las 2 numéricas y después
    las categorías sin la de referencia (domingo y mañana, por drop='first')."""
    codificador = pipeline.named_steps["preparacion"].named_transformers_["cat"]
    dias, franjas = (list(c[1:]) for c in codificador.categories_)
    nombres = ["adherencia_7d (por desvío estándar)", "demora_promedio_min (por desvío estándar)"]
    nombres += [f"dia_semana = {DIAS[d]} (vs domingo)" for d in dias]
    nombres += [f"franja_horaria = {f} (vs mañana)" for f in franjas]
    modelo = pipeline.named_steps["modelo"]
    assert len(nombres) == len(modelo.coef_[0]), "la preparación cambió: revisar los nombres de las variables"
    filas = [("intercepto", float(modelo.intercept_[0]), math.exp(modelo.intercept_[0]))]
    filas += [(n, float(c), math.exp(c)) for n, c in zip(nombres, modelo.coef_[0])]
    return filas


# --- Entrenamiento completo ---------------------------------------------------

def entrenar(semilla: int = SEMILLA, por_perfil: int = POR_PERFIL, replicas_bootstrap: int = REPLICAS_BOOTSTRAP) -> dict:
    filas = construir_dataset(generar_poblacion(semilla, por_perfil))
    grupos = dividir_por_persona(filas, semilla)
    (X_ent, y_ent), (X_val, y_val), (X_pru, y_pru) = (a_matriz(grupos[g]) for g in ("entrenamiento", "validacion", "prueba"))

    candidatos = [baseline(X_ent), logistica(X_ent, y_ent), logistica(X_ent, y_ent, "balanced")]
    resultados = []
    for c in candidatos:
        s_val = c.puntuar(X_val)
        umbral = mejor_umbral(y_val, s_val)
        resultados.append({"candidato": c, "umbral": umbral,
                           "validacion": metricas(y_val, s_val, umbral),
                           "prueba": metricas(y_pru, c.puntuar(X_pru), umbral)})

    # Se elige entre los modelos (no el baseline), por F1 en validación
    elegido = max((r for r in resultados if r["candidato"].pipeline is not None), key=lambda r: r["validacion"]["f1"])
    elegido = {**elegido, "calibracion": None, "prueba_sin_recalibrar": None}

    # El balanceo deforma las probabilidades, y score_riesgo se define como
    # "probabilidad estimada de incumplimiento": se recalibra (Platt) con
    # validación. Es monótona: no cambia el orden de las tomas ni el AUC.
    if elegido["candidato"].pipeline.named_steps["modelo"].class_weight == "balanced":
        c = elegido["candidato"]
        platt = Platt().fit(c.puntuar(X_val), y_val)
        s_val = platt.transformar(c.puntuar(X_val))
        umbral = mejor_umbral(y_val, s_val)
        elegido.update({
            "calibracion": platt,
            "umbral": umbral,
            "validacion": metricas(y_val, s_val, umbral),
            "prueba_sin_recalibrar": elegido["prueba"],
            "prueba": metricas(y_pru, platt.transformar(c.puntuar(X_pru)), umbral),
        })

    # IC95 % de las métricas de prueba: bootstrap por persona, corte fijo
    puntajes = {f"c{i}": r["candidato"].puntuar(X_pru) for i, r in enumerate(resultados)}
    umbrales = {f"c{i}": r["umbral"] for i, r in enumerate(resultados)}
    if elegido["calibracion"]:
        puntajes["final"] = elegido["calibracion"].transformar(elegido["candidato"].puntuar(X_pru))
        umbrales["final"] = elegido["umbral"]
    else:
        i = next(i for i, r in enumerate(resultados) if r["candidato"] is elegido["candidato"])
        puntajes["final"], umbrales["final"] = puntajes[f"c{i}"], umbrales[f"c{i}"]
    personas_prueba = [f["persona"] for f in grupos["prueba"]]
    bootstrap = bootstrap_por_persona(y_pru, personas_prueba, puntajes, umbrales, replicas_bootstrap, semilla)
    return {
        "semilla": semilla,
        "tamanos": {g: (len(grupos[g]), len({f["persona"] for f in grupos[g]})) for g in grupos},
        "tasa_omision": float(np.mean([f["omitida"] for f in filas])),
        "resultados": resultados,
        "elegido": elegido,
        "baseline": resultados[0],
        "coeficientes": coeficientes(elegido["candidato"].pipeline),
        "bootstrap": bootstrap,
    }


def guardar_modelo(res: dict, carpeta: Path) -> Path:
    carpeta.mkdir(parents=True, exist_ok=True)
    ruta = carpeta / f"{NOMBRE_MODELO}-{VERSION}.joblib"
    e = res["elegido"]
    joblib.dump({"nombre_modelo": NOMBRE_MODELO, "version": VERSION, "pipeline": e["candidato"].pipeline,
                 "calibracion": e["calibracion"], "umbral": e["umbral"], "variables": VARIABLES,
                 "candidato": e["candidato"].nombre}, ruta)
    return ruta


def cargar_modelo(ruta: Path) -> dict:
    return joblib.load(ruta)


def registrar(conexion, res: dict):
    """Fila en prediction.model_registry con las métricas de PRUEBA."""
    m = res["elegido"]["prueba"]
    conexion.execute(
        """INSERT INTO prediction.model_registry (nombre_modelo, version, precision, recall, f1)
           VALUES (%s, %s, %s, %s, %s)""",
        (NOMBRE_MODELO, VERSION, round(m["precision"], 4), round(m["recall"], 4), round(m["f1"], 4)),
    )


# --- Informe ------------------------------------------------------------------

def informe(res: dict) -> str:
    pct = lambda v: f"{v * 100:.1f} %".replace(".", ",")  # noqa: E731
    num = lambda v: f"{v:.3f}".replace(".", ",")  # noqa: E731
    e = res["elegido"]
    t = res["tamanos"]
    lineas = [
        f"# Informe del modelo de adherencia ({NOMBRE_MODELO} {VERSION})",
        "",
        "Generado por `python -m app.ml.entrenar` (etapa 7.3, docs/fase-7-ia.md). Datos **sintéticos** (regla 7.8): "
        "las métricas validan el método, no la eficacia en personas reales.",
        "",
        "## Datos",
        f"- **Semilla:** {res['semilla']}; 1000 personas sintéticas, 200 por perfil ({', '.join(PERFILES)}).",
        f"- **Tomas omitidas:** {pct(res['tasa_omision'])} del total (clases desbalanceadas).",
        "- **División por persona, estratificada por perfil** (ninguna persona está en dos grupos):",
        f"  - entrenamiento: {t['entrenamiento'][0]} tomas de {t['entrenamiento'][1]} personas;",
        f"  - validación: {t['validacion'][0]} tomas de {t['validacion'][1]} personas;",
        f"  - prueba: {t['prueba'][0]} tomas de {t['prueba'][1]} personas.",
        "- **Variables (4):** adherencia_7d, demora_promedio_min, dia_semana y franja_horaria, calculadas con app/variables.py "
        "(el mismo código que producción). Gu et al. (2021) encontraron que el historial de comportamiento fue el predictor "
        "dominante de la adherencia (94 % de la importancia de las variables), con el día de la semana entre las más "
        "relevantes. Este proyecto prioriza variables de comportamiento y contexto sobre las demográficas, pero con datos "
        "sintéticos usa un modelo lineal de cuatro variables, explicable. Detalle en docs/fase-7-ia.md.",
        "",
        "## Comparación de candidatos",
        "El corte de cada candidato se elige en **validación** (el que maximiza F1). Las métricas de abajo son de **prueba**.",
        "",
        "| Candidato | Corte | Precision | Recall | F1 | AUC | Brier |",
        "|---|---|---|---|---|---|---|",
    ]
    def fila(nombre, umbral, m):
        return (f"| {nombre} | {num(umbral)} | {num(m['precision'])} | {num(m['recall'])} | "
                f"{num(m['f1'])} | {num(m['auc'])} | {num(m['brier'])} |")
    for r in res["resultados"]:
        lineas.append(fila(r["candidato"].nombre, r["umbral"], r["prueba"]))
    if e["calibracion"]:
        lineas.append(fila(f"**{e['candidato'].nombre}, recalibrada (Platt): modelo final**", e["umbral"], e["prueba"]))
    sin, con = res["resultados"][1], res["resultados"][2]
    f1 = lambda r: f"{r['validacion']['f1']:.4f}".replace(".", ",")  # noqa: E731
    lineas += [
        "",
        f"**Elegido por la regla del plan (mejor F1 en validación):** {e['candidato'].nombre}. "
        f"F1 en validación: {f1(con)} con balanceo contra {f1(sin)} sin balanceo. "
        "**La diferencia es despreciable**: con estas 4 variables, el balanceo no mejora la decisión, solo mueve el corte.",
        f"El modelo final supera al baseline en prueba: F1 {num(e['prueba']['f1'])} contra {num(res['baseline']['prueba']['f1'])}, "
        f"AUC {num(e['prueba']['auc'])} contra {num(res['baseline']['prueba']['auc'])}.",
    ]
    b = res["bootstrap"]
    con_ic = lambda v, ic: f"{num(v)} [{num(ic[0])}–{num(ic[1])}]"  # noqa: E731
    lineas += [
        "",
        "## Intervalos de confianza (bootstrap por persona)",
        f"IC95 % por percentiles (2,5 y 97,5) con {b['n_replicas']} réplicas (semilla {res['semilla']}). Se remuestrean "
        f"con reemplazo las {b['personas']} personas del grupo de prueba, no las tomas: las tomas de una persona están "
        "correlacionadas y remuestrearlas sueltas estrecharía el intervalo. El corte de cada candidato queda fijo (el "
        "elegido en validación); no se reoptimiza en cada réplica. AUC y Brier no dependen del corte.",
        "",
        "| Candidato | Precision | Recall | F1 | AUC | Brier |",
        "|---|---|---|---|---|---|",
    ]
    filas_ic = [(r["candidato"].nombre, f"c{i}", r["prueba"]) for i, r in enumerate(res["resultados"])]
    if e["calibracion"]:
        filas_ic.append((f"**{e['candidato'].nombre}, recalibrada (Platt): modelo final**", "final", e["prueba"]))
    for nombre, clave, m in filas_ic:
        lineas.append(f"| {nombre} | " + " | ".join(con_ic(m[k], b["ic"][clave][k]) for k in METRICAS) + " |")
    # Las diferencias van con 4 decimales y signo: con 3, un extremo de -0,0002 se leería "-0,000"
    signo = lambda v: f"{v:.4f}".replace(".", ",").replace("-", "−")  # noqa: E731
    dif = lambda a, c, k: "[" + " a ".join(signo(v) for v in ic_diferencia(b, a, c, k)) + "]"  # noqa: E731
    lineas += [
        "",
        "Diferencias con las mismas réplicas (bootstrap pareado), IC95 % con 4 decimales:",
        f"- modelo final menos baseline: F1 {dif('final', 'c0', 'f1')}, AUC {dif('final', 'c0', 'auc')};",
        f"- con ponderación menos sin ponderación (cada una con su corte): F1 {dif('c2', 'c1', 'f1')}, "
        f"AUC {dif('c2', 'c1', 'auc')}.",
        "",
        "Si el intervalo de una diferencia no incluye el 0, la diferencia no se explica solo por cuáles personas "
        "quedaron en el grupo de prueba.",
        "",
        "## Calibración (Brier)",
        "El Brier mide qué tan cerca están las probabilidades de lo que pasó (0 es perfecto; menos es mejor). Importa porque "
        "`score_riesgo` se define en el modelo de datos como **probabilidad estimada de incumplimiento (0..1)**.",
        "",
        f"- Regresión logística sin balanceo: Brier {num(sin['prueba']['brier'])}.",
        f"- Regresión logística con `class_weight='balanced'`: Brier {num(con['prueba']['brier'])}. "
        "El balanceo deforma las probabilidades: sobrestima el riesgo de todas las tomas.",
    ]
    if e["calibracion"]:
        lineas += [
            f"- **Recalibrada con Platt** (ajustada en validación): Brier {num(e['prueba']['brier'])}. "
            "Es una transformación monótona: no cambia el orden de las tomas ni el AUC. El corte se vuelve a elegir "
            "en validación sobre la escala calibrada.",
            "",
            "Por eso el modelo final guarda el clasificador balanceado **más** su recalibración: `score_riesgo` vuelve a "
            "ser una probabilidad honesta, como pide el modelo de datos.",
        ]
    else:
        lineas.append("- Se eligió el modelo **sin balanceo**, que ya está calibrado: `score_riesgo` se puede leer como "
                      "probabilidad estimada de olvido.")
    lineas += [
        "",
        "## Lectura honesta de las métricas",
        f"- **Precision de {pct(e['prueba']['precision'])}:** de cada 4 alertas, aproximadamente 1 corresponde a una toma "
        "que se iba a olvidar. Es aceptable porque la alerta es un recordatorio amable a la persona, no un aviso a terceros.",
        f"- **Recall de {pct(e['prueba']['recall'])}:** se anticipa más de la mitad de los olvidos. Los demás siguen "
        "cubiertos por la alarma local y el aviso de toma omitida.",
        "- **AUC moderado:** con 4 variables y perfiles que incluyen ruido puro, el techo es bajo. Más precisión exigiría "
        "más variables, que se descartaron a propósito por explicabilidad.",
    ]
    lineas += [
        "",
        "## Coeficientes (explicabilidad)",
        "Regresión logística: cada coeficiente es el cambio en el log-odds de olvido. La razón de odds es su exponencial "
        "(mayor que 1 aumenta el riesgo; menor que 1 lo reduce). Las numéricas están estandarizadas: el efecto es por "
        "desvío estándar. Las categorías se comparan contra domingo y contra la mañana.",
        "",
        "| Variable | Coeficiente | Razón de odds |",
        "|---|---|---|",
    ]
    for nombre, coef, odds in res["coeficientes"]:
        lineas.append(f"| {nombre} | {num(coef)} | {num(odds)} |")
    if e["calibracion"]:
        lineas += ["", "Los coeficientes son del clasificador balanceado, **antes** de la recalibración. Como Platt es "
                       "monótona, el signo y el peso relativo de cada variable se mantienen (qué aumenta o reduce el riesgo, "
                       "y cuánto más que otra); lo que cambia es la escala final de la probabilidad."]
    lineas += ["", "**Lectura:** más adherencia reciente en la franja reduce el riesgo y más demora lo aumenta. De lunes a "
                   "viernes el riesgo es menor que el fin de semana. La noche es la franja de más riesgo. Son los patrones "
                   "que los perfiles sintéticos declaran: el modelo los aprende y se pueden explicar uno por uno."]
    lineas += [
        "",
        "## Uso en producción (7.4)",
        f"- Archivo: `modelos/{NOMBRE_MODELO}-{VERSION}.joblib`, registrado en `prediction.model_registry` con las métricas "
        "de prueba (precision, recall, f1).",
        f"- Corte de alerta: {num(e['umbral'])}.",
        "- Sin 7 días de historia en la franja no hay predicción: no se avisa sin base.",
        "- Nunca diagnostica (regla 7.1): estima la probabilidad de olvidar una toma para recordarla antes.",
        "",
        "## Referencias",
        f"- {REFERENCIA_GU_2021}",
        "",
    ]
    return "\n".join(lineas)


def main():
    parser = argparse.ArgumentParser(description="Entrena el modelo de adherencia con datos sintéticos")
    parser.add_argument("--sin-registro", action="store_true", help="no escribe en prediction.model_registry")
    parser.add_argument("--informe", default=None, help="ruta del informe en Markdown ('-' = salida estándar)")
    args = parser.parse_args()

    # Con `python -m`, este archivo corre como __main__: si se usaran sus propias
    # funciones, el pickle guardaría "__main__._a_float" y el servicio (uvicorn)
    # no podría cargar el modelo. Se usa el módulo importado por su nombre real.
    from app.ml import entrenar as modulo

    res = modulo.entrenar()
    ruta = modulo.guardar_modelo(res, Path(os.environ.get("MODELOS_DIR", "modelos")))
    print(f"[entrenar] modelo guardado en {ruta}", file=sys.stderr)
    if not args.sin_registro and os.environ.get("DATABASE_URL"):
        import psycopg
        with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as c:
            modulo.registrar(c, res)
        print("[entrenar] registrado en prediction.model_registry", file=sys.stderr)
    texto = modulo.informe(res)
    if args.informe == "-":
        print(texto)
    elif args.informe:
        Path(args.informe).write_text(texto, encoding="utf-8")
        print(f"[entrenar] informe en {args.informe}", file=sys.stderr)


if __name__ == "__main__":
    main()
