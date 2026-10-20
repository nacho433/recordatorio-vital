"""Cálculo de las 4 variables del modelo de adherencia (docs/fase-7-ia.md).

Es el MISMO código para entrenar (con datos sintéticos, 7.2/7.3) y para
predecir en producción (7.4): el modelo se entrena con exactamente lo que
después va a ver.

Las variables son las columnas de prediction.adherence_features:
- adherencia_7d: tomas confirmadas / tomas resueltas de la persona EN LA MISMA
  FRANJA durante los 7 días previos a la toma evaluada (0..1);
- demora_promedio_min: demora media en confirmar esas tomas, en minutos;
- dia_semana: día de la toma evaluada, 0 = domingo … 6 = sábado (misma
  convención que reminders.dias_semana);
- franja_horaria: 'manana' (05:00-11:59), 'tarde' (12:00-18:59) o 'noche'
  (19:00-04:59), en la zona horaria de la persona.

Son hechos de comportamiento, no juicios clínicos (regla 7.1).
"""
from bisect import bisect_left
from dataclasses import dataclass
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

VENTANA = timedelta(days=7)
FRANJAS = ("manana", "tarde", "noche")


@dataclass(frozen=True)
class Toma:
    """Una toma resuelta, como la publica reminders: confirmada (con su
    instante) u omitida. programado_para y confirmado_en son conscientes de zona."""
    programado_para: datetime
    confirmado_en: datetime | None = None

    @property
    def confirmada(self) -> bool:
        return self.confirmado_en is not None


def franja_de(instante: datetime, zona: ZoneInfo) -> str:
    h = instante.astimezone(zona).hour
    if 5 <= h < 12:
        return "manana"
    if 12 <= h < 19:
        return "tarde"
    return "noche"


def dia_semana_de(instante: datetime, zona: ZoneInfo) -> int:
    # Python: lunes = 0; el proyecto: domingo = 0
    return (instante.astimezone(zona).weekday() + 1) % 7


def calcular_variables(historial: list[Toma], objetivo: datetime, zona: ZoneInfo) -> dict:
    """Variables para la toma programada en `objetivo`.

    historial: tomas resueltas de la persona, ORDENADAS por programado_para.
    Solo se usan las anteriores a `objetivo` (nunca información del futuro).
    Sin tomas en la ventana, adherencia_7d y demora_promedio_min son None.
    """
    franja = franja_de(objetivo, zona)
    instantes = [t.programado_para for t in historial]
    desde, hasta = bisect_left(instantes, objetivo - VENTANA), bisect_left(instantes, objetivo)
    en_franja = [t for t in historial[desde:hasta] if franja_de(t.programado_para, zona) == franja]

    confirmadas = [t for t in en_franja if t.confirmada]
    adherencia = len(confirmadas) / len(en_franja) if en_franja else None
    demora = (
        sum((t.confirmado_en - t.programado_para).total_seconds() / 60 for t in confirmadas) / len(confirmadas)
        if confirmadas else None
    )
    return {
        "adherencia_7d": adherencia,
        "demora_promedio_min": demora,
        "dia_semana": dia_semana_de(objetivo, zona),
        "franja_horaria": franja,
    }
