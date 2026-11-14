"""Detección de tendencia de presión arterial (etapa 7.5, docs/fase-7-ia.md).

Estadística, explicable y SIN umbrales clínicos (regla 7.1): la persona se
compara consigo misma. Nunca diagnostica: si detecta un cambio sostenido,
el aviso sugiere comentarlo con el médico.

Por separado para sistólica y diastólica:
- base: lecturas de los 28 días anteriores a la última semana (mínimo 8);
- reciente: lecturas de los últimos 7 días (mínimo 4);
- z = (mediana reciente - mediana base) / (1,4826 * MAD de la base);
- sostenido: al menos el 70 % de las lecturas recientes del mismo lado de la
  mediana de la base (un pico aislado no alcanza);
- la pendiente de Theil-Sen (base + reciente) va en la misma dirección.
Nivel por |z|: 1,5 a 2 bajo, 2 a 3 medio, 3 o más alto. Detecta subidas y
bajadas: en adultos mayores, la hipotensión sostenida también es relevante.

Serie de una sola fuente (6R.5, decisión D2 en docs/decision-fase6.md §13):
se analiza solo la serie continua de la fuente de la lectura más reciente,
hacia atrás hasta la primera lectura de otra fuente. Dos métodos de medición
(tensiómetro cargado a mano y reloj con Samsung Health Monitor) tienen sesgos
distintos: mezclarlos, o comparar uno contra el otro, podría inventar una
"tendencia" que solo es el cambio de método.

Solo fuentes CON BRAZALETE (C1, docs/decision-fase6.md §13): el Consenso
Argentino de Hipertensión Arterial 2025 (FAC-SAHA-SAC) indica que las
tecnologías sin brazalete "no deberían usarse para la evaluación o el manejo de
la HTA". Criterio "registro sí, evaluación no": la presión del reloj
(samsung_health_monitor) se guarda y se muestra, pero nunca dispara esta alerta.
Se descarta ANTES de armar la serie continua, así una lectura del reloj no corta
la serie del tensiómetro.

Sin dependencias: con pocas decenas de lecturas, la biblioteca estándar alcanza.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta
from statistics import median

VENTANA_RECIENTE = timedelta(days=7)
VENTANA_BASE = timedelta(days=28)
MIN_BASE = 8
MIN_RECIENTE = 4
SOSTENIDO = 0.70
ESCALA_MAD = 1.4826   # MAD -> desvío estándar equivalente (distribución normal)
ESCALA_MINIMA = 1.0   # mmHg: evita dividir por ~0 si la base es casi constante
CORTES = ((3.0, "alto"), (2.0, "medio"), (1.5, "bajo"))
# Fuentes con brazalete (C1): la carga manual de un tensiómetro de brazo y, a
# futuro, el tensiómetro Bluetooth estándar. health_connect_samsung (histórico)
# también venía del reloj, sin brazalete.
FUENTES_CON_BRAZALETE = frozenset({"carga_manual", "ble_estandar"})


@dataclass(frozen=True)
class Lectura:
    medido_en: datetime
    sistolica: int
    diastolica: int
    fuente: str = "carga_manual"


@dataclass(frozen=True)
class Tendencia:
    nivel: str          # bajo | medio | alto
    direccion: str      # subida | bajada (solo para logs y tests: el evento no lo lleva)
    serie: str          # sistolica | diastolica
    z: float
    ventana_inicio: datetime
    ventana_fin: datetime


def nivel_de(z: float) -> str | None:
    for corte, nivel in CORTES:
        if abs(z) >= corte:
            return nivel
    return None


def theil_sen(puntos: list[tuple[float, float]]) -> float:
    """Mediana de las pendientes entre todos los pares (robusta a valores atípicos)."""
    pendientes = [(y2 - y1) / (x2 - x1) for i, (x1, y1) in enumerate(puntos) for x2, y2 in puntos[i + 1:] if x2 != x1]
    return median(pendientes) if pendientes else 0.0


def _evaluar_serie(base: list[float], reciente: list[float], puntos: list[tuple[float, float]]):
    mediana_base = median(base)
    escala = max(ESCALA_MAD * median(abs(v - mediana_base) for v in base), ESCALA_MINIMA)
    z = (median(reciente) - mediana_base) / escala
    if nivel_de(z) is None:
        return None
    signo = 1 if z > 0 else -1
    del_mismo_lado = sum(1 for v in reciente if (v - mediana_base) * signo > 0) / len(reciente)
    if del_mismo_lado < SOSTENIDO:
        return None
    if theil_sen(puntos) * signo <= 0:
        return None
    return z


def serie_continua(lecturas: list[Lectura]) -> list[Lectura]:
    """Las lecturas de la fuente de la más reciente, hacia atrás hasta la primera
    de otra fuente (en orden cronológico)."""
    ordenadas = sorted(lecturas, key=lambda l: l.medido_en)
    if not ordenadas:
        return []
    fuente = ordenadas[-1].fuente
    inicio = len(ordenadas)
    while inicio > 0 and ordenadas[inicio - 1].fuente == fuente:
        inicio -= 1
    return ordenadas[inicio:]


def analizar(lecturas: list[Lectura], ahora: datetime) -> Tendencia | None:
    """Tendencia sostenida de la última semana respecto de la base personal, o None."""
    inicio_reciente = ahora - VENTANA_RECIENTE
    inicio_base = inicio_reciente - VENTANA_BASE
    lecturas = serie_continua([
        l for l in lecturas if l.fuente in FUENTES_CON_BRAZALETE and inicio_base <= l.medido_en <= ahora
    ])
    base = [l for l in lecturas if inicio_base <= l.medido_en < inicio_reciente]
    reciente = [l for l in lecturas if inicio_reciente <= l.medido_en <= ahora]
    if len(base) < MIN_BASE or len(reciente) < MIN_RECIENTE:
        return None

    mejor = None
    for serie in ("sistolica", "diastolica"):
        valores = lambda ls: [float(getattr(l, serie)) for l in ls]  # noqa: E731
        puntos = [((l.medido_en - inicio_base).total_seconds() / 86400, float(getattr(l, serie))) for l in base + reciente]
        z = _evaluar_serie(valores(base), valores(reciente), puntos)
        if z is not None and (mejor is None or abs(z) > abs(mejor[1])):
            mejor = (serie, z)
    if mejor is None:
        return None
    serie, z = mejor
    return Tendencia(nivel=nivel_de(z), direccion="subida" if z > 0 else "bajada", serie=serie, z=round(z, 2),
                     ventana_inicio=inicio_reciente, ventana_fin=ahora)
