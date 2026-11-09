"""Acceso a datos del esquema health (tablas de docs/fase-6-salud.md).
Las columnas *_enc llegan y salen cifradas: el cifrado/descifrado se hace en
los routers con el Cifrador, nunca en SQL."""
from datetime import datetime


# --- vital_readings -------------------------------------------------------

def insertar_lecturas(c, user_id: str, filas: list[dict]) -> int:
    """Inserta en lote; una misma lectura (id_origen) no entra dos veces.
    Devuelve cuántas filas fueron nuevas."""
    nuevas = 0
    with c.cursor() as cur:
        for f in filas:
            cur.execute(
                """INSERT INTO health.vital_readings
                     (user_id, id_origen, sistolica_enc, diastolica_enc, frecuencia_cardiaca_enc, fuente, medido_en)
                   VALUES (%s, %s, %s, %s, %s, %s, %s)
                   ON CONFLICT (user_id, id_origen, medido_en) DO NOTHING""",
                (user_id, f["id_origen"], f["sistolica_enc"], f["diastolica_enc"], f["frecuencia_cardiaca_enc"], f["fuente"], f["medido_en"]),
            )
            nuevas += cur.rowcount
    return nuevas


def listar_lecturas(c, user_id: str, desde: datetime, hasta: datetime) -> list[tuple]:
    return c.execute(
        """SELECT id, sistolica_enc, diastolica_enc, frecuencia_cardiaca_enc, fuente, medido_en
             FROM health.vital_readings
            WHERE user_id = %s AND medido_en >= %s AND medido_en <= %s
            ORDER BY medido_en""",
        (user_id, desde, hasta),
    ).fetchall()


# --- fall_events y su alerta ----------------------------------------------

COLUMNAS_CAIDA = "id, user_id, origen, ubicacion_enc, estado, detectado_en, ingresado_en"


def bloquear_caidas_de(c, user_id: str):
    """Serializa los registros de caída de una misma persona hasta el commit:
    dos reintentos simultáneos no pueden crear dos caídas (no hay índice único
    sobre (user_id, detectado_en) y no se agregan columnas ni índices al plan)."""
    c.execute("SELECT pg_advisory_xact_lock(hashtextextended('health.caida:' || %s, 0))", (user_id,))


def buscar_caida(c, user_id: str, detectado_en: datetime):
    """Idempotencia: el mismo instante del botón, del mismo usuario, es la misma caída."""
    return c.execute(
        f"SELECT {COLUMNAS_CAIDA} FROM health.fall_events WHERE user_id = %s AND detectado_en = %s",
        (user_id, detectado_en),
    ).fetchone()


def insertar_caida_con_alerta(c, user_id: str, detectado_en: datetime, ubicacion_enc: bytes | None,
                              origen: str = "boton_ayuda"):
    """Caída + alerta en la misma transacción. Como now() es el instante de la
    transacción, ingresado_en de la caída == generado_en de su alerta: así se
    vinculan sin una columna extra."""
    caida = c.execute(
        f"""INSERT INTO health.fall_events (user_id, origen, ubicacion_enc, detectado_en)
            VALUES (%s, %s, %s, %s) RETURNING {COLUMNAS_CAIDA}""",
        (user_id, origen, ubicacion_enc, detectado_en),
    ).fetchone()
    c.execute(
        "INSERT INTO health.health_alerts (user_id, tipo, nivel_riesgo) VALUES (%s, 'caida', 'alto')",
        (user_id,),
    )
    return caida


def marcar_caida_notificada(c, caida_id, user_id: str, ingresado_en: datetime):
    c.execute(
        "UPDATE health.fall_events SET estado = 'notificado' WHERE id = %s AND estado = 'detectado'",
        (caida_id,),
    )
    c.execute(
        """UPDATE health.health_alerts SET notificado = true
            WHERE user_id = %s AND tipo = 'caida' AND generado_en = %s""",
        (user_id, ingresado_en),
    )


def resolver_caida(c, user_id: str, caida_id):
    return c.execute(
        f"""UPDATE health.fall_events SET estado = 'resuelto'
             WHERE id = %s AND user_id = %s RETURNING {COLUMNAS_CAIDA}""",
        (caida_id, user_id),
    ).fetchone()


def listar_caidas(c, user_id: str, desde: datetime):
    return c.execute(
        f"""SELECT {COLUMNAS_CAIDA} FROM health.fall_events
             WHERE user_id = %s AND detectado_en >= %s ORDER BY detectado_en DESC""",
        (user_id, desde),
    ).fetchall()


# --- health_alerts --------------------------------------------------------

def listar_alertas(c, user_id: str, desde: datetime):
    return c.execute(
        """SELECT id, tipo, nivel_riesgo, ventana_inicio, ventana_fin, notificado, generado_en
             FROM health.health_alerts WHERE user_id = %s AND generado_en >= %s ORDER BY generado_en DESC""",
        (user_id, desde),
    ).fetchall()
