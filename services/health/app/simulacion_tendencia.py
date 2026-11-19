"""Simulación de la tendencia de presión (evidencia del piso de 1,5, etapa 7.5).

Genera series sintéticas con un comportamiento conocido y las evalúa con el
algoritmo REAL del servicio (app.tendencia.analizar), sin copias ni atajos.

Diseño (docs/fase-7-ia.md, "Evidencia para el piso de 1,5"):
- 1000 series por escenario, con semilla fija;
- 35 días: 28 de base y 7 recientes, con una lectura por día a hora fija;
- valores alrededor de 125/80 mmHg con ruido normal de desvío 4 mmHg,
  redondeados a enteros (como las lecturas reales);
- en los últimos 7 días, la presión se desplaza según el escenario: 0, +5, +8,
  +12 o -8 mmHg. El objetivo del desplazamiento es un parámetro:
  - "sistolica" (por defecto): solo la máxima; la mínima sigue en su base. Es el
    caso realista más difícil y conservador, porque el análisis evalúa las dos
    series y alcanza con que una dispare: con una sola desplazada, hay una sola
    oportunidad de detectar el cambio;
  - "ambas": la máxima y la mínima se desplazan lo mismo;
- fuente carga_manual (con brazalete), así la serie entra al análisis.

Pisos:
- 1,5: cualquier alerta (nivel bajo, medio o alto), como funciona el sistema;
- 2,0: solo las alertas de nivel medio o alto (|z| >= 2), con el mismo algoritmo.

Las cifras son tasas POR ANÁLISIS de una serie, no por persona ni por mes.

Uso: python -m app.simulacion_tendencia [--desplazar sistolica|ambas] [--series 1000] [--semilla 20261119]
"""
import argparse
import random
from datetime import datetime, timedelta, timezone

from app.tendencia import Lectura, analizar

ESCENARIOS = (
    ("sin cambio real (falsas alertas)", 0),
    ("+5 mmHg", 5),
    ("+8 mmHg", 8),
    ("+12 mmHg", 12),
    ("-8 mmHg (bajada)", -8),
)
DIAS_BASE = 28
DIAS_RECIENTES = 7
SISTOLICA = 125
DIASTOLICA = 80
DESVIO = 4.0


DESPLAZAR = ("sistolica", "ambas")


def simular_serie(rng: random.Random, desplazamiento: int, ahora: datetime, desplazar: str = "sistolica") -> list[Lectura]:
    lecturas = []
    total = DIAS_BASE + DIAS_RECIENTES
    for d in range(total):
        # La última lectura queda 1 h antes de "ahora"; una por día, hacia atrás
        medido_en = ahora - timedelta(hours=1) - timedelta(days=total - 1 - d)
        extra = desplazamiento if d >= DIAS_BASE else 0
        extra_diastolica = extra if desplazar == "ambas" else 0
        lecturas.append(Lectura(
            medido_en=medido_en,
            sistolica=round(rng.gauss(SISTOLICA + extra, DESVIO)),
            diastolica=round(rng.gauss(DIASTOLICA + extra_diastolica, DESVIO)),
            fuente="carga_manual",
        ))
    return lecturas


def correr(series: int, semilla: int, desplazar: str = "sistolica") -> list[dict]:
    if desplazar not in DESPLAZAR:
        raise ValueError(f"desplazar debe ser uno de {DESPLAZAR}")
    rng = random.Random(semilla)
    ahora = datetime(2026, 11, 19, 12, 0, tzinfo=timezone.utc)
    resultados = []
    for nombre, desplazamiento in ESCENARIOS:
        con_piso_15 = bajas = con_piso_20 = 0
        for _ in range(series):
            t = analizar(simular_serie(rng, desplazamiento, ahora, desplazar), ahora)
            if t is None:
                continue
            con_piso_15 += 1
            if t.nivel == "bajo":
                bajas += 1
            else:
                con_piso_20 += 1
        resultados.append({"escenario": nombre, "series": series, "piso_15": con_piso_15,
                           "nivel_bajo": bajas, "piso_20": con_piso_20})
    return resultados


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--desplazar", choices=DESPLAZAR, default="sistolica")
    p.add_argument("--series", type=int, default=1000)
    p.add_argument("--semilla", type=int, default=20261119)
    args = p.parse_args()
    print(f"desplazar={args.desplazar} semilla={args.semilla} series_por_escenario={args.series}")
    print("escenario | alertas piso 1,5 (de ellas, nivel bajo) | alertas piso 2,0")
    for r in correr(args.series, args.semilla, args.desplazar):
        n = r["series"]
        print(f"{r['escenario']} | {r['piso_15']}/{n} = {100 * r['piso_15'] / n:.1f} % "
              f"(nivel bajo {r['nivel_bajo']}/{n} = {100 * r['nivel_bajo'] / n:.1f} %) | "
              f"{r['piso_20']}/{n} = {100 * r['piso_20'] / n:.1f} %")


if __name__ == "__main__":
    main()
