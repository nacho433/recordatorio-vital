"""El esquema prediction es exactamente el definido en docs/fase-7-ia.md."""
import uuid
from datetime import datetime, timezone

import psycopg
import pytest

USER = str(uuid.uuid4())
TOMA = datetime(2026, 10, 20, 11, 0, tzinfo=timezone.utc)

# (columna, tipo, admite null, valor por defecto) tal como figuran en el plan aprobado
ESPERADO = {
    "adherence_features": [
        ("id", "uuid", "NO", "gen_random_uuid()"),
        ("user_id", "uuid", "NO", None),
        ("ventana_inicio", "timestamp with time zone", "NO", None),
        ("adherencia_7d", "numeric", "YES", None),
        ("demora_promedio_min", "numeric", "YES", None),
        ("dia_semana", "smallint", "YES", None),
        ("franja_horaria", "character varying", "YES", None),
        ("calculado_en", "timestamp with time zone", "NO", "now()"),
    ],
    "risk_predictions": [
        ("id", "uuid", "NO", "gen_random_uuid()"),
        ("user_id", "uuid", "NO", None),
        ("objetivo_en", "timestamp with time zone", "NO", None),
        ("score_riesgo", "numeric", "YES", None),
        ("version_modelo", "character varying", "YES", None),
        ("alerta_disparada", "boolean", "NO", "false"),
        ("generado_en", "timestamp with time zone", "NO", "now()"),
    ],
    "model_registry": [
        ("id", "uuid", "NO", "gen_random_uuid()"),
        ("nombre_modelo", "character varying", "YES", None),
        ("version", "character varying", "YES", None),
        ("precision", "numeric", "YES", None),
        ("recall", "numeric", "YES", None),
        ("f1", "numeric", "YES", None),
        ("entrenado_en", "timestamp with time zone", "NO", "now()"),
    ],
}
LARGOS = {("adherence_features", "franja_horaria"): 20, ("risk_predictions", "version_modelo"): 50,
          ("model_registry", "nombre_modelo"): 100, ("model_registry", "version"): 50}


@pytest.mark.parametrize("tabla", list(ESPERADO))
def test_columnas_exactas(db, tabla):
    filas = db.execute(
        """SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
            WHERE table_schema = 'prediction' AND table_name = %s ORDER BY ordinal_position""",
        (tabla,),
    ).fetchall()
    assert filas == ESPERADO[tabla]


def test_largos_de_varchar(db):
    for (tabla, columna), largo in LARGOS.items():
        real = db.execute(
            """SELECT character_maximum_length FROM information_schema.columns
                WHERE table_schema = 'prediction' AND table_name = %s AND column_name = %s""",
            (tabla, columna),
        ).fetchone()[0]
        assert real == largo, f"{tabla}.{columna}"


def test_claves_primarias(db):
    pk = lambda t: [r[0] for r in db.execute(  # noqa: E731
        """SELECT a.attname FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
             JOIN pg_namespace n ON n.oid = c.relnamespace
             JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey)
            WHERE i.indisprimary AND n.nspname = 'prediction' AND c.relname = %s ORDER BY a.attname""",
        (t,),
    ).fetchall()]
    assert pk("adherence_features") == ["id"]
    assert pk("risk_predictions") == ["id", "objetivo_en"]  # la PK incluye la columna de partición
    assert pk("model_registry") == ["id"]


def test_risk_predictions_particionada_como_reminder_instances(db):
    estrategia = db.execute(
        """SELECT p.partstrat, a.attname FROM pg_partitioned_table p
             JOIN pg_class c ON c.oid = p.partrelid
             JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = p.partattrs[0]
            WHERE c.relname = 'risk_predictions'""",
    ).fetchone()
    assert estrategia == ("r", "objetivo_en")  # RANGE por objetivo_en
    particiones = [f[0] for f in db.execute(
        """SELECT c.relname FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
            JOIN pg_class p ON p.oid = i.inhparent WHERE p.relname = 'risk_predictions' ORDER BY 1""",
    ).fetchall()]
    assert particiones == ["risk_predictions_2026", "risk_predictions_2027"]


def _prediccion(db, objetivo=TOMA, user=USER):
    return db.execute(
        """INSERT INTO prediction.risk_predictions (user_id, objetivo_en, score_riesgo, version_modelo)
           VALUES (%s, %s, 0.72, 'v1') RETURNING alerta_disparada""",
        (user, objetivo),
    ).fetchone()


def test_una_prediccion_por_persona_y_toma(db):
    assert _prediccion(db) == (False,)  # alerta_disparada empieza en false
    with pytest.raises(psycopg.errors.UniqueViolation):
        _prediccion(db)
    # otra toma u otra persona: sí
    _prediccion(db, objetivo=datetime(2026, 10, 20, 21, 0, tzinfo=timezone.utc))
    _prediccion(db, user=str(uuid.uuid4()))
    assert db.execute("SELECT count(*) FROM prediction.risk_predictions").fetchone()[0] == 3


def test_fuera_de_las_particiones_se_rechaza(db):
    with pytest.raises(psycopg.errors.CheckViolation):
        _prediccion(db, objetivo=datetime(2028, 3, 1, tzinfo=timezone.utc))


def test_version_modelo_enlaza_por_valor_sin_fk(db):
    # sin claves foráneas en el esquema: la versión es una referencia de texto
    fks = db.execute(
        """SELECT count(*) FROM information_schema.table_constraints
            WHERE table_schema = 'prediction' AND constraint_type = 'FOREIGN KEY'""",
    ).fetchone()[0]
    assert fks == 0
    db.execute("INSERT INTO prediction.model_registry (nombre_modelo, version, precision, recall, f1) VALUES ('adherencia', 'v1', 0.8, 0.7, 0.75)")
    _prediccion(db)
    enlazadas = db.execute(
        """SELECT count(*) FROM prediction.risk_predictions r
             JOIN prediction.model_registry m ON m.version = r.version_modelo""",
    ).fetchone()[0]
    assert enlazadas == 1


def test_variables_por_ventana(db):
    fila = db.execute(
        """INSERT INTO prediction.adherence_features (user_id, ventana_inicio, adherencia_7d, demora_promedio_min, dia_semana, franja_horaria)
           VALUES (%s, %s, 0.857, 12.5, 1, 'manana') RETURNING adherencia_7d, demora_promedio_min, dia_semana, franja_horaria, calculado_en IS NOT NULL""",
        (USER, TOMA),
    ).fetchone()
    assert [float(fila[0]), float(fila[1]), fila[2], fila[3], fila[4]] == [0.857, 12.5, 1, "manana", True]
