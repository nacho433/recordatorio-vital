"""El esquema health es exactamente el definido en docs/fase-6-salud.md, con los
cambios de la 6R.0 (docs/decision-fase6.md)."""
import uuid
from datetime import datetime, timezone

import psycopg
import pytest

from app.seguridad.cifrado import Cifrador
from tests.utiles import es_ilegible

USER = str(uuid.uuid4())
CUANDO = datetime(2026, 10, 15, 11, 30, tzinfo=timezone.utc)

# Columnas y tipos de la tabla tal como figuran en el plan aprobado
ESPERADO = {
    "vital_readings": [
        ("id", "uuid", "NO"), ("user_id", "uuid", "NO"), ("id_origen", "character varying", "NO"),
        ("sistolica_enc", "bytea", "YES"), ("diastolica_enc", "bytea", "YES"), ("frecuencia_cardiaca_enc", "bytea", "YES"),
        ("fuente", "character varying", "NO"), ("medido_en", "timestamp with time zone", "NO"),
        ("ingresado_en", "timestamp with time zone", "NO"),
    ],
    "fall_events": [
        ("id", "uuid", "NO"), ("user_id", "uuid", "NO"), ("origen", "character varying", "NO"),
        ("ubicacion_enc", "bytea", "YES"), ("estado", "character varying", "NO"),
        ("detectado_en", "timestamp with time zone", "NO"), ("ingresado_en", "timestamp with time zone", "NO"),
    ],
    "health_alerts": [
        ("id", "uuid", "NO"), ("user_id", "uuid", "NO"), ("tipo", "character varying", "NO"),
        ("nivel_riesgo", "character varying", "NO"), ("ventana_inicio", "timestamp with time zone", "YES"),
        ("ventana_fin", "timestamp with time zone", "YES"), ("notificado", "boolean", "NO"),
        ("generado_en", "timestamp with time zone", "NO"),
    ],
}


@pytest.mark.parametrize("tabla", list(ESPERADO))
def test_columnas_exactas(db, tabla):
    filas = db.execute(
        """SELECT column_name, data_type, is_nullable FROM information_schema.columns
            WHERE table_schema = 'health' AND table_name = %s ORDER BY ordinal_position""",
        (tabla,),
    ).fetchall()
    assert filas == ESPERADO[tabla]


def test_vital_readings_particionada_con_particiones_anuales(db):
    particiones = [f[0] for f in db.execute(
        """SELECT c.relname FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
            JOIN pg_class p ON p.oid = i.inhparent WHERE p.relname = 'vital_readings' ORDER BY 1""",
    ).fetchall()]
    assert particiones == ["vital_readings_2026", "vital_readings_2027"]


PRESION = (b"x" * 30, b"y" * 30)


def _lectura(db, id_origen="lectura-1", fuente="carga_manual", presion=PRESION, pulso=None, cuando=CUANDO):
    sis, dia = presion
    return db.execute(
        """INSERT INTO health.vital_readings
             (user_id, id_origen, sistolica_enc, diastolica_enc, frecuencia_cardiaca_enc, fuente, medido_en)
           VALUES (%s, %s, %s, %s, %s, %s, %s)
           ON CONFLICT (user_id, id_origen, medido_en) DO NOTHING RETURNING id""",
        (USER, id_origen, sis, dia, pulso, fuente, cuando),
    ).fetchone()


def test_ingesta_idempotente_por_id_origen(db):
    assert _lectura(db) is not None
    assert _lectura(db) is None  # el mismo registro no entra dos veces
    assert db.execute("SELECT count(*) FROM health.vital_readings").fetchone()[0] == 1


@pytest.mark.parametrize("fuente", [
    "carga_manual", "ble_estandar", "reloj_wear_os", "samsung_health_monitor", "health_connect_samsung"])
def test_fuente_admite_el_vocabulario_de_la_6r(db, fuente):
    # samsung_health_monitor: presión automática (6R.5, docs/decision-fase6.md §13);
    # health_connect_samsung queda como valor histórico
    assert _lectura(db, fuente=fuente) is not None


@pytest.mark.parametrize("fuente", ["samsung_health", "samsung_health_sdk", "health_connect"])
def test_fuente_rechaza_valores_fuera_del_vocabulario(db, fuente):
    with pytest.raises(psycopg.errors.CheckViolation):
        _lectura(db, fuente=fuente)


def test_fuente_rige_en_las_dos_particiones(db):
    for anio in (2026, 2027):
        with pytest.raises(psycopg.errors.CheckViolation):
            _lectura(db, id_origen=f"p-{anio}", fuente="otra", cuando=datetime(anio, 6, 1, tzinfo=timezone.utc))
    assert _lectura(db, id_origen="p-2027", cuando=datetime(2027, 6, 1, tzinfo=timezone.utc)) is not None


@pytest.mark.parametrize("presion, pulso", [
    (PRESION, None),            # presión completa (carga manual)
    ((None, None), b"p" * 30),  # solo pulso (reloj)
    (PRESION, b"p" * 30),       # presión y pulso
])
def test_contenido_admitido(db, presion, pulso):
    assert _lectura(db, presion=presion, pulso=pulso) is not None


@pytest.mark.parametrize("presion, pulso", [
    ((None, None), None),       # vacía
    ((b"x" * 30, None), None),  # presión a medias, sin pulso
    ((None, b"y" * 30), None),
])
def test_contenido_rechazado(db, presion, pulso):
    with pytest.raises(psycopg.errors.CheckViolation):
        _lectura(db, presion=presion, pulso=pulso)


def test_el_indice_unico_se_conserva_sobre_id_origen(db):
    definicion = db.execute(
        "SELECT indexdef FROM pg_indexes WHERE schemaname = 'health' AND indexname = 'idx_vital_id_origen'",
    ).fetchone()[0]
    assert "UNIQUE INDEX" in definicion and "(user_id, id_origen, medido_en)" in definicion
    assert db.execute(
        "SELECT count(*) FROM pg_indexes WHERE schemaname = 'health' AND indexname = 'idx_vital_hc_record'",
    ).fetchone()[0] == 0


def test_caida_valores_por_defecto_y_restricciones(db):
    fila = db.execute(
        "INSERT INTO health.fall_events (user_id, detectado_en) VALUES (%s, %s) RETURNING origen, estado",
        (USER, CUANDO),
    ).fetchone()
    assert fila == ("boton_ayuda", "detectado")
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute("INSERT INTO health.fall_events (user_id, detectado_en, estado) VALUES (%s, %s, 'perdido')", (USER, CUANDO))
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute("INSERT INTO health.fall_events (user_id, detectado_en, origen) VALUES (%s, %s, 'otro')", (USER, CUANDO))


def test_alertas_restricciones_y_valores_por_defecto(db):
    notificado = db.execute(
        "INSERT INTO health.health_alerts (user_id, tipo, nivel_riesgo) VALUES (%s, 'caida', 'alto') RETURNING notificado",
        (USER,),
    ).fetchone()[0]
    assert notificado is False
    for tipo, nivel in [("diagnostico", "alto"), ("caida", "critico")]:
        with pytest.raises(psycopg.errors.CheckViolation):
            db.execute("INSERT INTO health.health_alerts (user_id, tipo, nivel_riesgo) VALUES (%s, %s, %s)", (USER, tipo, nivel))


def test_los_valores_cifrados_son_ilegibles_en_la_base(db):
    cifrador = Cifrador({1: b"k" * 32}, 1)
    sis = cifrador.cifrar_numero(132, columna="sistolica_enc", user_id=USER)
    dia = cifrador.cifrar_numero(84, columna="diastolica_enc", user_id=USER)
    db.execute(
        """INSERT INTO health.vital_readings (user_id, id_origen, sistolica_enc, diastolica_enc, fuente, medido_en)
           VALUES (%s, 'lectura-9', %s, %s, 'carga_manual', %s)""",
        (USER, sis, dia, CUANDO),
    )
    crudo_sis, crudo_dia = db.execute("SELECT sistolica_enc, diastolica_enc FROM health.vital_readings").fetchone()
    # lo que hay en la base no contiene los valores
    assert es_ilegible(bytes(crudo_sis), "132") and es_ilegible(bytes(crudo_dia), "84")
    # y con la clave del servicio se recuperan
    assert cifrador.descifrar_numero(bytes(crudo_sis), columna="sistolica_enc", user_id=USER) == 132
