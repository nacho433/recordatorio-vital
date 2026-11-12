"""Job diario de tendencia de presión (etapa 7.5, docs/fase-7-ia.md).

Por cada persona con lecturas recientes:
1. descifra sus lecturas EN MEMORIA, dentro de health (regla 7.4);
2. analiza la tendencia respecto de su propia base (app/tendencia.py);
3. si hay un cambio sostenido y no hubo otra alerta de tendencia en los
   últimos 7 días, registra health_alerts (tipo 'tendencia_pa', con la ventana);
4. publica health.tendencia_pa_riesgo SIN valores (user_id, ventana y nivel) y
   marca notificado. Si el bus falla, el job siguiente reintenta.
"""
import logging
from datetime import datetime, timedelta

from app.bus import TENDENCIA_PA_RIESGO, instante_iso
from app.datos import repos
from app.tendencia import VENTANA_BASE, VENTANA_RECIENTE, Lectura, analizar

log = logging.getLogger("health")
NO_REPETIR = timedelta(days=7)


def personas_con_lecturas(c, desde: datetime) -> list[str]:
    return [str(f[0]) for f in c.execute(
        "SELECT DISTINCT user_id FROM health.vital_readings WHERE medido_en >= %s ORDER BY 1", (desde,),
    ).fetchall()]


def lecturas_descifradas(c, cif, user_id: str, desde: datetime, hasta: datetime) -> list[Lectura]:
    return [
        Lectura(
            medido_en=medido_en,
            sistolica=int(cif.descifrar_numero(bytes(sis), columna="sistolica_enc", user_id=user_id)),
            diastolica=int(cif.descifrar_numero(bytes(dia), columna="diastolica_enc", user_id=user_id)),
            fuente=fuente,  # la tendencia nunca mezcla fuentes (D2, app/tendencia.py)
        )
        for _id, sis, dia, _fc, fuente, medido_en in repos.listar_lecturas(c, user_id, desde, hasta)
        if sis is not None and dia is not None  # la tendencia es de presión: las de solo pulso no cuentan
    ]


def _publicar(c, bus, alerta_id, user_id, nivel, ventana_inicio, ventana_fin) -> bool:
    try:
        bus.publicar(TENDENCIA_PA_RIESGO, {
            "user_id": user_id,
            "nivel_riesgo": nivel,
            "ventana_inicio": instante_iso(ventana_inicio),
            "ventana_fin": instante_iso(ventana_fin),
        })
    except Exception as error:  # noqa: BLE001 - se reintenta en el próximo job
        log.error("[health] no se pudo publicar tendencia_pa_riesgo: %s", type(error).__name__)
        return False
    c.execute("UPDATE health.health_alerts SET notificado = true WHERE id = %s", (alerta_id,))
    c.commit()
    return True


def ciclo_tendencia(c, cif, bus, ahora: datetime) -> dict:
    resumen = {"personas": 0, "alertas": 0, "reintentos": 0}
    desde = ahora - VENTANA_RECIENTE - VENTANA_BASE
    for user_id in personas_con_lecturas(c, desde):
        resumen["personas"] += 1
        try:
            reciente = c.execute(
                """SELECT id, notificado, nivel_riesgo, ventana_inicio, ventana_fin FROM health.health_alerts
                    WHERE user_id = %s AND tipo = 'tendencia_pa' AND generado_en >= %s
                    ORDER BY generado_en DESC LIMIT 1""",
                (user_id, ahora - NO_REPETIR),
            ).fetchone()
            if reciente:
                # Ya hubo una alerta esta semana: no se repite; si no salió, se reintenta
                alerta_id, notificado, nivel, vi, vf = reciente
                if not notificado and _publicar(c, bus, alerta_id, user_id, nivel, vi, vf):
                    resumen["reintentos"] += 1
                continue
            t = analizar(lecturas_descifradas(c, cif, user_id, desde, ahora), ahora)
            if t is None:
                continue
            alerta_id = c.execute(
                """INSERT INTO health.health_alerts (user_id, tipo, nivel_riesgo, ventana_inicio, ventana_fin)
                   VALUES (%s, 'tendencia_pa', %s, %s, %s) RETURNING id""",
                (user_id, t.nivel, t.ventana_inicio, t.ventana_fin),
            ).fetchone()[0]
            c.commit()  # la alerta queda registrada aunque el aviso falle
            log.info("[health] tendencia %s (%s, nivel %s)", t.direccion, t.serie, t.nivel)  # sin valores ni persona
            if _publicar(c, bus, alerta_id, user_id, t.nivel, t.ventana_inicio, t.ventana_fin):
                resumen["alertas"] += 1
        except Exception as error:  # noqa: BLE001 - una persona con problemas no corta el job
            c.rollback()
            log.error("[health] no se pudo analizar una persona: %s", type(error).__name__)
    return resumen
