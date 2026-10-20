"""Datos sintéticos (7.2): cada perfil produce el patrón que declara, es
reproducible, y las variables se calculan con el código de producción."""
from datetime import datetime, timedelta
from statistics import mean

import pytest

from app.ml.sinteticos import (DIAS, INICIO, PERFILES, POR_PERFIL, ZONA, construir_dataset, generar_poblacion,
                               resumen)
from app.variables import Toma, calcular_variables, dia_semana_de, franja_de


@pytest.fixture(scope="module")
def poblacion():
    return generar_poblacion()


def tasa(tomas):
    return sum(not t.confirmada for t in tomas) / len(tomas)


def test_mil_personas_200_por_perfil(poblacion):
    assert len(poblacion) == 1000
    for perfil in PERFILES:
        assert sum(p.perfil == perfil for p in poblacion) == POR_PERFIL == 200
    assert len({p.id for p in poblacion}) == 1000


def test_cada_persona_tiene_90_dias_de_1_a_3_tomas(poblacion):
    for p in poblacion:
        assert 1 <= len(p.horarios) <= 3
        assert len(p.tomas) == DIAS * len(p.horarios)
        assert p.tomas == sorted(p.tomas, key=lambda t: t.programado_para)


def test_reproducible_con_la_semilla():
    a, b = generar_poblacion(semilla=7, por_perfil=5), generar_poblacion(semilla=7, por_perfil=5)
    assert [(p.id, p.horarios, p.tomas) for p in a] == [(p.id, p.horarios, p.tomas) for p in b]
    c = generar_poblacion(semilla=8, por_perfil=5)
    assert [p.tomas for p in a] != [p.tomas for p in c]


def test_adherente_omite_alrededor_del_5(poblacion):
    t = tasa([t for p in poblacion if p.perfil == "adherente" for t in p.tomas])
    assert 0.03 < t < 0.07


def test_nocturno_olvida_de_noche_y_no_en_el_resto(poblacion):
    nocturnos = [p for p in poblacion if p.perfil == "nocturno"]
    assert all(any(h >= 19 for h, _ in p.horarios) for p in nocturnos)  # todos tienen una toma de noche
    noche = tasa([t for p in nocturnos for t in p.tomas if franja_de(t.programado_para, ZONA) == "noche"])
    resto = tasa([t for p in nocturnos for t in p.tomas if franja_de(t.programado_para, ZONA) != "noche"])
    assert 0.31 < noche < 0.39
    assert resto < 0.08


def test_fin_de_semana_olvida_sabados_y_domingos(poblacion):
    tomas = [t for p in poblacion if p.perfil == "fin_de_semana" for t in p.tomas]
    finde = tasa([t for t in tomas if dia_semana_de(t.programado_para, ZONA) in (0, 6)])
    semana = tasa([t for t in tomas if dia_semana_de(t.programado_para, ZONA) not in (0, 6)])
    assert 0.26 < finde < 0.34
    assert semana < 0.08


def test_deterioro_progresivo(poblacion):
    tomas = [t for p in poblacion if p.perfil == "deterioro" for t in p.tomas]
    primeras = tasa([t for t in tomas if t.programado_para < INICIO + timedelta(days=15)])
    ultimas = tasa([t for t in tomas if t.programado_para >= INICIO + timedelta(days=DIAS - 15)])
    assert primeras < 0.12
    assert 0.30 < ultimas < 0.42
    # crece de forma sostenida: cada tercio olvida más que el anterior
    tercios = [tasa([t for t in tomas if INICIO + timedelta(days=30 * k) <= t.programado_para < INICIO + timedelta(days=30 * (k + 1))])
               for k in range(3)]
    assert tercios[0] < tercios[1] < tercios[2]


def test_ruido_sin_patron(poblacion):
    tomas = [t for p in poblacion if p.perfil == "ruido" for t in p.tomas]
    assert 0.12 < tasa(tomas) < 0.18
    por_franja = [tasa([t for t in tomas if franja_de(t.programado_para, ZONA) == f]) for f in ("manana", "tarde", "noche")]
    assert max(por_franja) - min(por_franja) < 0.03


def test_quien_olvida_mas_confirma_mas_tarde(poblacion):
    def demora_media(perfil):
        return mean((t.confirmado_en - t.programado_para).total_seconds() / 60
                    for p in poblacion if p.perfil == perfil for t in p.tomas if t.confirmada)
    assert demora_media("adherente") < demora_media("ruido") < demora_media("deterioro")
    assert all((t.confirmado_en - t.programado_para) <= timedelta(minutes=180)
               for p in poblacion for t in p.tomas if t.confirmada)


def test_resumen_por_perfil_y_franja(poblacion):
    r = resumen(poblacion)
    assert r[("nocturno", "noche")] > 3 * r[("adherente", "noche")]


# --- Variables: el mismo código que usa producción ---

def toma(dia, h, m=0, demora=None):
    prog = datetime(2026, 3, dia, h, m, tzinfo=ZONA)
    return Toma(prog, prog + timedelta(minutes=demora) if demora is not None else None)


def test_franjas_en_sus_limites():
    casos = {(4, 59): "noche", (5, 0): "manana", (11, 59): "manana", (12, 0): "tarde",
             (18, 59): "tarde", (19, 0): "noche", (0, 0): "noche"}
    for (h, m), esperada in casos.items():
        assert franja_de(datetime(2026, 3, 2, h, m, tzinfo=ZONA), ZONA) == esperada


def test_dia_semana_domingo_es_cero():
    assert dia_semana_de(datetime(2026, 3, 1, 9, tzinfo=ZONA), ZONA) == 0  # domingo
    assert dia_semana_de(datetime(2026, 3, 7, 9, tzinfo=ZONA), ZONA) == 6  # sábado


def test_variables_calculadas_a_mano():
    # Noche del 10/3 (martes). Historial de noche en los 7 días previos: 4 tomas,
    # 3 confirmadas con 10, 20 y 30 min de demora -> adherencia 0,75 y demora 20.
    historial = [
        toma(2, 21, demora=5),                   # fuera de la ventana (8 días antes)
        toma(4, 21, demora=10), toma(5, 21),     # una omitida
        toma(6, 9, demora=90),                   # de mañana: otra franja, no cuenta
        toma(7, 21, demora=20), toma(9, 21, demora=30),
    ]
    v = calcular_variables(historial, datetime(2026, 3, 10, 21, tzinfo=ZONA), ZONA)
    assert v == {"adherencia_7d": 0.75, "demora_promedio_min": 20.0, "dia_semana": 2, "franja_horaria": "noche"}


def test_nunca_usa_informacion_del_futuro():
    historial = [toma(9, 21, demora=10), toma(10, 21)]  # la del 10 es la evaluada: no cuenta
    v = calcular_variables(historial, datetime(2026, 3, 10, 21, tzinfo=ZONA), ZONA)
    assert v["adherencia_7d"] == 1.0


def test_sin_historia_en_la_franja_las_tasas_son_none():
    v = calcular_variables([toma(9, 9, demora=5)], datetime(2026, 3, 10, 21, tzinfo=ZONA), ZONA)
    assert v["adherencia_7d"] is None and v["demora_promedio_min"] is None


def test_dataset_con_las_4_variables_y_la_etiqueta():
    poblacion = generar_poblacion(semilla=3, por_perfil=4)
    filas = construir_dataset(poblacion)
    assert set(filas[0]) == {"adherencia_7d", "demora_promedio_min", "dia_semana", "franja_horaria", "omitida", "persona", "perfil"}
    # solo tomas con 7 días de historia, y la variable coincide con recalcularla
    p = poblacion[0]
    primera = next(i for i, t in enumerate(p.tomas) if t.programado_para >= INICIO + timedelta(days=7))
    esperado = calcular_variables(p.tomas[:primera], p.tomas[primera].programado_para, ZONA)
    assert {k: filas[0][k] for k in esperado} == esperado
    assert filas[0]["omitida"] == int(not p.tomas[primera].confirmada)
