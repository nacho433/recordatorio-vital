"""Inferencia y alerta proactiva (etapa 7.4, docs/fase-7-ia.md).

Cada ciclo (job cada 15 min):
1. pide a reminders las tomas que vencen en 30-90 min;
2. para cada una, calcula las 4 variables con el historial de la persona
   (app/variables.py, el mismo código del entrenamiento);
3. sin 7 días de historia en esa franja NO hay predicción (no se avisa sin base);
4. guarda las variables (adherence_features) y la predicción (risk_predictions,
   una por persona y toma: índice único);
5. si el riesgo supera el corte elegido en validación y todavía no se avisó,
   publica prediction.riesgo_adherencia y marca alerta_disparada.
   Si el bus falla, la marca queda en false y el ciclo siguiente reintenta.

La alerta es un extra con conexión: las alarmas locales del teléfono suenan
igual (regla 7.2). Nunca diagnostica (regla 7.1).
"""
import logging
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np

from app.bus import RIESGO_ADHERENCIA, instante_iso
from app.ml.entrenar import NOMBRE_MODELO, cargar_modelo, probabilidad
from app.variables import VENTANA, calcular_variables

log = logging.getLogger("prediction")


def cargar_modelo_vigente(conexion, carpeta: Path) -> dict | None:
    """La versión más reciente de model_registry y su archivo (convención de nombre)."""
    fila = conexion.execute(
        "SELECT version FROM prediction.model_registry WHERE nombre_modelo = %s ORDER BY entrenado_en DESC LIMIT 1",
        (NOMBRE_MODELO,),
    ).fetchone()
    if fila is None:
        log.warning("[prediction] no hay modelo registrado: no se generan alertas")
        return None
    ruta = Path(carpeta) / f"{NOMBRE_MODELO}-{fila[0]}.joblib"
    if not ruta.exists():
        log.error("[prediction] falta el archivo del modelo %s", ruta.name)
        return None
    return cargar_modelo(ruta)


def guardar_variables(conexion, user_id: str, objetivo: datetime, v: dict):
    conexion.execute(
        """INSERT INTO prediction.adherence_features
             (user_id, ventana_inicio, adherencia_7d, demora_promedio_min, dia_semana, franja_horaria)
           VALUES (%s, %s, %s, %s, %s, %s)""",
        (user_id, objetivo - VENTANA, v["adherencia_7d"], v["demora_promedio_min"], v["dia_semana"], v["franja_horaria"]),
    )


def puntuar(modelo: dict, v: dict) -> float:
    X = np.array([[v["adherencia_7d"], v["demora_promedio_min"], v["dia_semana"], v["franja_horaria"]]], dtype=object)
    return float(probabilidad(modelo, X)[0])


def ciclo(conexion, cliente, bus, modelo: dict | None) -> dict:
    """Una pasada del job. Devuelve un resumen (para logs y tests)."""
    resumen = {"evaluadas": 0, "sin_historia": 0, "predicciones": 0, "alertas": 0}
    if modelo is None:
        return resumen
    historiales: dict = {}
    for toma in cliente.tomas_proximas(30, 90):
        resumen["evaluadas"] += 1
        try:
            _evaluar(conexion, cliente, bus, modelo, toma, historiales, resumen)
        except Exception as error:  # noqa: BLE001 - una toma con problemas no corta el ciclo
            conexion.rollback()
            log.error("[prediction] no se pudo evaluar una toma: %s", type(error).__name__)
    return resumen


def _evaluar(conexion, cliente, bus, modelo, toma, historiales, resumen):
    uid, objetivo = toma["user_id"], toma["programado_para"]
    if uid not in historiales:
        historiales[uid] = cliente.tomas_resueltas(uid, 7)
    zona, historial = historiales[uid]
    v = calcular_variables(historial, objetivo, zona)
    if v["adherencia_7d"] is None:
        resumen["sin_historia"] += 1
        return

    nueva = conexion.execute(
        """INSERT INTO prediction.risk_predictions (user_id, objetivo_en, score_riesgo, version_modelo)
           VALUES (%s, %s, %s, %s) ON CONFLICT (user_id, objetivo_en) DO NOTHING RETURNING id""",
        (uid, objetivo, round(puntuar(modelo, v), 4), modelo["version"]),
    ).fetchone()
    if nueva:
        guardar_variables(conexion, uid, objetivo, v)  # las variables que produjeron esta predicción
        resumen["predicciones"] += 1
    conexion.commit()

    score, avisada = conexion.execute(
        "SELECT score_riesgo, alerta_disparada FROM prediction.risk_predictions WHERE user_id = %s AND objetivo_en = %s",
        (uid, objetivo),
    ).fetchone()
    if avisada or float(score) < modelo["umbral"]:
        return
    try:
        bus.publicar(RIESGO_ADHERENCIA, {
            "instance_id": toma["instance_id"],
            "user_id": uid,
            "objetivo_en": instante_iso(objetivo),
            "medicamento": toma["medicamento"],
        })
    except Exception as error:  # noqa: BLE001 - se reintenta en el próximo ciclo
        log.error("[prediction] no se pudo publicar riesgo_adherencia: %s", type(error).__name__)
        return
    conexion.execute(
        "UPDATE prediction.risk_predictions SET alerta_disparada = true WHERE user_id = %s AND objetivo_en = %s",
        (uid, objetivo),
    )
    conexion.commit()
    resumen["alertas"] += 1


def al_resolverse_una_toma(conexion, cliente, sobre: dict):
    """Handler de reminders.toma_confirmada / toma_omitida: recalcula las
    variables de la persona en esa franja (para la próxima toma de la franja,
    al día siguiente) y las guarda en adherence_features."""
    p = sobre["payload"]
    hecha = datetime.fromisoformat(p["programado_para"].replace("Z", "+00:00"))
    zona, historial = cliente.tomas_resueltas(p["user_id"], 7)
    proxima = hecha + timedelta(days=1)
    v = calcular_variables([t for t in historial if t.programado_para < proxima], proxima, zona)
    guardar_variables(conexion, p["user_id"], proxima, v)
    conexion.commit()
