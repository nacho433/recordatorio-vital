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


# --- Ubicación del teléfono (Fase 6U.2) --------------------------------------

COLUMNAS_PEDIDO = "id, user_id, solicitado_por, fall_event_id, estado, solicitado_en, respondido_en"


def insertar_pedido_manual(c, user_id: str, solicitado_por: str):
    return c.execute(
        f"""INSERT INTO health.pedidos_ubicacion (user_id, solicitado_por)
            VALUES (%s, %s) RETURNING {COLUMNAS_PEDIDO}""",
        (user_id, solicitado_por),
    ).fetchone()


def pedido_reciente(c, user_id: str, solicitado_por: str, desde: datetime):
    """El último pedido vigente del mismo acompañante en la ventana (límite de
    frecuencia). Uno que no se pudo avisar (sin_respuesta) no cuenta."""
    return c.execute(
        f"""SELECT {COLUMNAS_PEDIDO} FROM health.pedidos_ubicacion
             WHERE user_id = %s AND solicitado_por = %s AND solicitado_en >= %s AND estado <> 'sin_respuesta'
             ORDER BY solicitado_en DESC LIMIT 1""",
        (user_id, solicitado_por, desde),
    ).fetchone()


def insertar_pedido_de_caida(c, user_id: str, fall_event_id):
    """A lo sumo uno por caída: si ya existe, no devuelve nada."""
    return c.execute(
        f"""INSERT INTO health.pedidos_ubicacion (user_id, fall_event_id) VALUES (%s, %s)
            ON CONFLICT (fall_event_id) WHERE fall_event_id IS NOT NULL DO NOTHING
            RETURNING {COLUMNAS_PEDIDO}""",
        (user_id, fall_event_id),
    ).fetchone()


def pedido_de_caida(c, user_id: str, fall_event_id):
    """El pedido automático de una caída, si existe (a lo sumo uno)."""
    return c.execute(
        f"SELECT {COLUMNAS_PEDIDO} FROM health.pedidos_ubicacion WHERE user_id = %s AND fall_event_id = %s",
        (user_id, fall_event_id),
    ).fetchone()


def buscar_pedido(c, user_id: str, pedido_id):
    return c.execute(
        f"SELECT {COLUMNAS_PEDIDO} FROM health.pedidos_ubicacion WHERE id = %s AND user_id = %s FOR UPDATE",
        (pedido_id, user_id),
    ).fetchone()


def marcar_pedido(c, pedido_id, estado: str):
    return c.execute(
        f"""UPDATE health.pedidos_ubicacion
               SET estado = %s, respondido_en = CASE WHEN %s = 'respondido' THEN now() END
             WHERE id = %s RETURNING {COLUMNAS_PEDIDO}""",
        (estado, estado, pedido_id),
    ).fetchone()


def vencer_pedidos(c, user_id: str, antes: datetime):
    """Los pendientes que no se respondieron a tiempo pasan a sin_respuesta. Una
    respuesta tardía igual se acepta (vuelve a respondido)."""
    c.execute(
        """UPDATE health.pedidos_ubicacion SET estado = 'sin_respuesta'
            WHERE user_id = %s AND estado = 'pendiente' AND solicitado_en < %s""",
        (user_id, antes),
    )


def listar_pedidos(c, user_id: str, desde: datetime):
    return c.execute(
        f"""SELECT {COLUMNAS_PEDIDO} FROM health.pedidos_ubicacion
             WHERE user_id = %s AND solicitado_en >= %s ORDER BY solicitado_en DESC""",
        (user_id, desde),
    ).fetchall()


def guardar_ultima_ubicacion(c, user_id: str, ubicacion_enc: bytes, obtenida_en: datetime, origen: str) -> bool:
    """Una sola fila por persona (U6). Solo la reemplaza una posición MÁS
    reciente: una respuesta demorada no pisa una mejor. Devuelve si la guardó."""
    fila = c.execute(
        """INSERT INTO health.ultima_ubicacion (user_id, ubicacion_enc, obtenida_en, origen)
           VALUES (%s, %s, %s, %s)
           ON CONFLICT (user_id) DO UPDATE
             SET ubicacion_enc = EXCLUDED.ubicacion_enc, obtenida_en = EXCLUDED.obtenida_en,
                 origen = EXCLUDED.origen, actualizada_en = now()
             WHERE health.ultima_ubicacion.obtenida_en < EXCLUDED.obtenida_en
           RETURNING user_id""",
        (user_id, ubicacion_enc, obtenida_en, origen),
    ).fetchone()
    return fila is not None


def leer_ultima_ubicacion(c, user_id: str):
    return c.execute(
        "SELECT ubicacion_enc, obtenida_en, origen FROM health.ultima_ubicacion WHERE user_id = %s",
        (user_id,),
    ).fetchone()


def completar_ubicacion_de_caida(c, user_id: str, fall_event_id, ubicacion_enc: bytes):
    """La posición que llega por el pedido automático completa la caída, si
    todavía no tenía (nunca pisa la del botón de ayuda)."""
    c.execute(
        """UPDATE health.fall_events SET ubicacion_enc = %s
            WHERE id = %s AND user_id = %s AND ubicacion_enc IS NULL""",
        (ubicacion_enc, fall_event_id, user_id),
    )
