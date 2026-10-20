"""Generador de escenarios sintéticos para el modelo de adherencia (regla 7.8).

1000 personas sintéticas (200 por perfil), 90 días cada una, 1 a 3 tomas
diarias en horarios fijos. Reproducible con una semilla. Cada perfil declara
su supuesto (docs/fase-7-ia.md, etapa 7.2):

| perfil        | supuesto                                                     |
|---------------|--------------------------------------------------------------|
| adherente     | ~5 % de omisión                                              |
| nocturno      | ~35 % de omisión de noche, ~5 % en el resto                  |
| fin_de_semana | ~30 % de omisión sábados y domingos, ~5 % el resto           |
| deterioro     | la omisión pasa de 5 % a 40 % a lo largo de los 90 días      |
| ruido         | ~15 % de omisión sin patrón                                  |

Demora al confirmar: log-normal, con mediana que crece con la propensión a
olvidar de la persona (supuesto: quien tiende a olvidar también confirma más
tarde).

El generador produce los mismos hechos que publica reminders (toma confirmada
con su instante, o toma omitida) como `Toma`, y las variables se calculan con
app.variables, el mismo código que usa producción.
"""
import math
import random
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.variables import Toma, calcular_variables, dia_semana_de, franja_de

ZONA = ZoneInfo("America/Argentina/Buenos_Aires")
PERFILES = ("adherente", "nocturno", "fin_de_semana", "deterioro", "ruido")
POR_PERFIL = 200
DIAS = 90
INICIO = datetime(2026, 1, 5, tzinfo=ZONA)  # un lunes; dentro de las particiones
SEMILLA = 20261020

# Horarios posibles por franja (hora, minuto). Cada persona elige 1 a 3 franjas.
HORARIOS = {"manana": [(7, 30), (8, 0), (9, 0)], "tarde": [(13, 0), (14, 0), (17, 0)], "noche": [(20, 0), (21, 0), (22, 0)]}

BASE = 0.05          # omisión "normal"
NOCHE = 0.35         # perfil nocturno, de noche
FIN_DE_SEMANA = 0.30 # perfil fin de semana, sábado y domingo
DETERIORO_FIN = 0.40 # perfil deterioro, al final de los 90 días
RUIDO = 0.15         # perfil ruido, siempre
VARIACION = 0.02     # variación individual de cada tasa (+/-)
DEMORA_MAX_MIN = 180  # se confirma a lo sumo 3 h después


@dataclass
class PersonaSintetica:
    id: str
    perfil: str
    horarios: list[tuple[int, int]]
    tomas: list[Toma] = field(default_factory=list)


def probabilidad_de_omision(perfil: str, instante: datetime, dia: int, ajuste: float) -> float:
    """Probabilidad de que la toma se olvide, según el supuesto del perfil."""
    if perfil == "nocturno":
        p = NOCHE if franja_de(instante, ZONA) == "noche" else BASE
    elif perfil == "fin_de_semana":
        p = FIN_DE_SEMANA if dia_semana_de(instante, ZONA) in (0, 6) else BASE
    elif perfil == "deterioro":
        p = BASE + (DETERIORO_FIN - BASE) * dia / (DIAS - 1)
    elif perfil == "ruido":
        p = RUIDO
    else:
        p = BASE
    return min(max(p + ajuste, 0.0), 1.0)


def _demora_min(rng: random.Random, propension: float) -> float:
    # mediana de 5 min para quien casi no olvida, hasta ~25 min para quien olvida mucho
    mediana = 5 + 50 * propension
    return min(rng.lognormvariate(math.log(mediana), 0.6), DEMORA_MAX_MIN)


def _propension(perfil: str) -> float:
    """Tasa media de omisión del perfil (para la demora)."""
    return {"adherente": BASE, "nocturno": (NOCHE + 2 * BASE) / 3, "fin_de_semana": (2 * FIN_DE_SEMANA + 5 * BASE) / 7,
            "deterioro": (BASE + DETERIORO_FIN) / 2, "ruido": RUIDO}[perfil]


def generar_persona(rng: random.Random, perfil: str, n: int) -> PersonaSintetica:
    franjas = rng.sample(list(HORARIOS), rng.randint(1, 3))
    if perfil == "nocturno" and "noche" not in franjas:
        franjas[-1] = "noche"  # el supuesto del perfil necesita al menos una toma de noche
    horarios = sorted(rng.choice(HORARIOS[f]) for f in franjas)
    persona = PersonaSintetica(id=f"{perfil}-{n:03d}", perfil=perfil, horarios=horarios)
    ajuste = rng.uniform(-VARIACION, VARIACION)
    propension = _propension(perfil)
    for dia in range(DIAS):
        fecha = (INICIO + timedelta(days=dia)).date()
        for h, m in horarios:
            programado = datetime.combine(fecha, time(h, m), tzinfo=ZONA)
            if rng.random() < probabilidad_de_omision(perfil, programado, dia, ajuste):
                persona.tomas.append(Toma(programado))
            else:
                persona.tomas.append(Toma(programado, programado + timedelta(minutes=_demora_min(rng, propension))))
    return persona


def generar_poblacion(semilla: int = SEMILLA, por_perfil: int = POR_PERFIL) -> list[PersonaSintetica]:
    rng = random.Random(semilla)
    return [generar_persona(rng, perfil, n) for perfil in PERFILES for n in range(por_perfil)]


def construir_dataset(poblacion: list[PersonaSintetica], dias_de_historia: int = 7):
    """Una fila por toma (desde que hay 7 días de historia): las 4 variables
    calculadas con el código de producción a partir de las tomas ANTERIORES,
    y la etiqueta omitida (1) / confirmada (0)."""
    desde = INICIO + timedelta(days=dias_de_historia)
    filas = []
    for p in poblacion:
        for i, toma in enumerate(p.tomas):
            if toma.programado_para < desde:
                continue
            variables = calcular_variables(p.tomas[:i], toma.programado_para, ZONA)
            filas.append({**variables, "omitida": int(not toma.confirmada), "persona": p.id, "perfil": p.perfil})
    return filas


def resumen(poblacion: list[PersonaSintetica]) -> dict:
    """Tasa de omisión observada por perfil y franja (para el informe y los tests)."""
    tabla: dict = {}
    for p in poblacion:
        for t in p.tomas:
            clave = (p.perfil, franja_de(t.programado_para, ZONA))
            total, omitidas = tabla.get(clave, (0, 0))
            tabla[clave] = (total + 1, omitidas + (not t.confirmada))
    return {k: o / n for k, (n, o) in sorted(tabla.items())}


if __name__ == "__main__":
    poblacion = generar_poblacion()
    print(f"{len(poblacion)} personas sintéticas, {sum(len(p.tomas) for p in poblacion)} tomas")
    for (perfil, franja), tasa in resumen(poblacion).items():
        print(f"  {perfil:14} {franja:7} omisión {tasa:6.1%}")
