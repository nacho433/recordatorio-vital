"""Entrenamiento del modelo de adherencia (7.3)."""

import numpy as np
import pytest

from app.ml.entrenar import (NOMBRE_MODELO, VERSION, a_matriz, bootstrap_por_persona, cargar_modelo,
                             dividir_por_persona, entrenar, guardar_modelo, ic_diferencia, informe, metricas,
                             metricas_rapidas, probabilidad, registrar)
from app.ml.sinteticos import construir_dataset, generar_poblacion

POR_PERFIL = 40  # 200 personas: rápido y con el mismo comportamiento que la población completa


@pytest.fixture(scope="module")
def res():
    return entrenar(por_perfil=POR_PERFIL, replicas_bootstrap=200)


def test_division_por_persona_sin_fuga_y_estratificada():
    filas = construir_dataset(generar_poblacion(por_perfil=20))
    grupos = dividir_por_persona(filas)
    personas = {g: {f["persona"] for f in grupos[g]} for g in grupos}
    assert not personas["entrenamiento"] & personas["validacion"]
    assert not personas["entrenamiento"] & personas["prueba"]
    assert not personas["validacion"] & personas["prueba"]
    assert sum(len(v) for v in grupos.values()) == len(filas)
    # 20 personas por perfil -> 14 / 3 / 3 en cada perfil
    for g, esperado in (("entrenamiento", 14), ("validacion", 3), ("prueba", 3)):
        por_perfil = {}
        for f in grupos[g]:
            por_perfil.setdefault(f["perfil"], set()).add(f["persona"])
        assert {len(v) for v in por_perfil.values()} == {esperado}, g


def test_compara_los_tres_candidatos_del_plan(res):
    nombres = [r["candidato"].nombre for r in res["resultados"]]
    assert nombres == ["baseline de reglas (1 - adherencia_7d)", "regresión logística",
                       "regresión logística con class_weight='balanced'"]


def test_el_modelo_elegido_supera_al_baseline_en_prueba(res):
    assert res["elegido"]["prueba"]["f1"] > res["baseline"]["prueba"]["f1"]
    assert res["elegido"]["prueba"]["auc"] > res["baseline"]["prueba"]["auc"]


def test_se_elige_por_f1_en_validacion(res):
    modelos = [r for r in res["resultados"] if r["candidato"].pipeline is not None]
    mejor = max(modelos, key=lambda r: r["validacion"]["f1"])
    assert res["elegido"]["candidato"] is mejor["candidato"]


def test_si_gana_el_balanceo_se_recalibra_sin_cambiar_el_orden(res):
    e = res["elegido"]
    if e["candidato"].pipeline.named_steps["modelo"].class_weight != "balanced":
        assert e["calibracion"] is None
        return
    assert e["prueba"]["brier"] < e["prueba_sin_recalibrar"]["brier"]  # mejor calibrado
    assert e["prueba"]["auc"] == pytest.approx(e["prueba_sin_recalibrar"]["auc"])  # mismo orden
    crudo = np.linspace(0.01, 0.99, 50)
    assert np.all(np.diff(e["calibracion"].transformar(crudo)) > 0)  # monótona


def test_coeficientes_con_sentido(res):
    coef = {n: c for n, c, _ in res["coeficientes"]}
    assert coef["adherencia_7d (por desvío estándar)"] < 0  # más adherencia, menos riesgo
    assert coef["franja_horaria = noche (vs mañana)"] > 0  # el perfil nocturno pesa de noche
    assert len(coef) == 1 + 2 + 6 + 2  # intercepto, 2 numéricas, 6 días, 2 franjas


def test_determinista(res):
    otra = entrenar(por_perfil=POR_PERFIL, replicas_bootstrap=200)
    assert otra["bootstrap"]["ic"] == res["bootstrap"]["ic"]
    assert [c for _, c, _ in otra["coeficientes"]] == pytest.approx([c for _, c, _ in res["coeficientes"]])


def test_guardar_y_cargar_da_las_mismas_probabilidades(res, tmp_path):
    ruta = guardar_modelo(res, tmp_path)
    assert ruta.name == f"{NOMBRE_MODELO}-{VERSION}.joblib"
    modelo = cargar_modelo(ruta)
    assert modelo["variables"] == ["adherencia_7d", "demora_promedio_min", "dia_semana", "franja_horaria"]
    X, _ = a_matriz(construir_dataset(generar_poblacion(semilla=5, por_perfil=2))[:50])
    e = res["elegido"]
    en_memoria = e["candidato"].puntuar(X)
    if e["calibracion"]:
        en_memoria = e["calibracion"].transformar(en_memoria)
    assert probabilidad(modelo, X) == pytest.approx(en_memoria)
    assert np.all((probabilidad(modelo, X) >= 0) & (probabilidad(modelo, X) <= 1))


def test_acepta_variables_faltantes(res, tmp_path):
    modelo = cargar_modelo(guardar_modelo(res, tmp_path))
    X = np.array([[None, None, 3, "noche"], [0.5, 12.0, 0, "manana"]], dtype=object)
    assert probabilidad(modelo, X).shape == (2,)


def test_registra_las_metricas_de_prueba(db, res):
    registrar(db, res)
    fila = db.execute("SELECT nombre_modelo, version, precision, recall, f1 FROM prediction.model_registry").fetchone()
    m = res["elegido"]["prueba"]
    assert fila[:2] == (NOMBRE_MODELO, VERSION)
    assert [float(v) for v in fila[2:]] == pytest.approx([m["precision"], m["recall"], m["f1"]], abs=1e-4)


def test_informe_con_calibracion_coeficientes_y_cita(res):
    texto = informe(res)
    for seccion in ("## Comparación de candidatos", "## Calibración (Brier)", "## Coeficientes (explicabilidad)",
                    "## Lectura honesta de las métricas", "## Referencias"):
        assert seccion in texto
    for variable in ("adherencia_7d", "demora_promedio_min", "dia_semana", "franja_horaria"):
        assert variable in texto
    # Referencia del marco teórico con la cita completa (bibliografía resuelta: Gu et al., 2021)
    assert "Gu et al. (2021)" in texto
    assert "*Scientific Reports, 11*, 18961." in texto
    assert "Chen" not in texto
    assert "sintéticos" in texto  # regla 7.8: declara el origen de los datos


def test_metricas_rapidas_coinciden_con_sklearn():
    rng = np.random.default_rng(3)
    y = rng.integers(0, 2, 500)
    score = np.round(rng.random(500), 2)  # con empates
    for umbral in (0.2, 0.5, 0.9):
        assert metricas_rapidas(y, score, umbral) == pytest.approx(metricas(y, score, umbral))


def test_bootstrap_remuestrea_personas_y_es_determinista():
    # 3 personas con 1, 2 y 3 tomas: cada réplica junta tomas de personas enteras
    personas = ["a", "b", "b", "c", "c", "c"]
    y = np.array([1, 0, 1, 0, 0, 1])
    score = np.array([0.9, 0.2, 0.7, 0.1, 0.4, 0.6])
    b1 = bootstrap_por_persona(y, personas, {"m": score}, {"m": 0.5}, replicas=50, semilla=7)
    b2 = bootstrap_por_persona(y, personas, {"m": score}, {"m": 0.5}, replicas=50, semilla=7)
    assert b1["personas"] == 3 and b1["n_replicas"] == 50
    assert b1["ic"] == b2["ic"]
    for m in ("precision", "recall", "f1", "brier"):
        inf, sup = b1["ic"]["m"][m]
        assert 0 <= inf <= sup <= 1


def test_ic_del_bootstrap_contienen_el_valor_de_prueba(res):
    b = res["bootstrap"]
    assert b["personas"] == res["tamanos"]["prueba"][1]
    filas = [(f"c{i}", r["prueba"]) for i, r in enumerate(res["resultados"])] + [("final", res["elegido"]["prueba"])]
    for clave, m in filas:
        for k in ("precision", "recall", "f1", "auc", "brier"):
            inf, sup = b["ic"][clave][k]
            assert inf <= m[k] <= sup, (clave, k)
    # Pareado: la diferencia de un candidato consigo mismo es exactamente 0
    assert ic_diferencia(b, "c0", "c0", "f1") == (0.0, 0.0)


def test_informe_con_intervalos(res):
    texto = informe(res)
    assert "## Intervalos de confianza (bootstrap por persona)" in texto
    assert f"{res['bootstrap']['personas']} personas del grupo de prueba" in texto
    assert "modelo final menos baseline" in texto


def test_un_modelo_entrenado_con_python_m_se_carga_desde_otro_proceso(tmp_path):
    """Regresión: entrenado como `python -m app.ml.entrenar` (como en producción),
    el pickle no debe referirse a __main__, o el servicio no lo puede cargar."""
    import os
    import subprocess
    import sys
    entorno = {**os.environ, "MODELOS_DIR": str(tmp_path), "DATABASE_URL": ""}
    subprocess.run([sys.executable, "-m", "app.ml.entrenar", "--sin-registro"], check=True, env=entorno, capture_output=True)
    ruta = tmp_path / f"{NOMBRE_MODELO}-{VERSION}.joblib"
    carga = subprocess.run([sys.executable, "-c", f"from app.ml.entrenar import cargar_modelo; m = cargar_modelo(r'{ruta}'); print(m['version'])"],
                           env=entorno, capture_output=True, text=True)
    assert carga.returncode == 0, carga.stderr
    assert carga.stdout.strip() == VERSION
    assert b"__main__" not in ruta.read_bytes()
