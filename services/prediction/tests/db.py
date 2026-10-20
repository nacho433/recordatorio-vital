"""Base de test real (PostgreSQL) para el servicio prediction.

Crea la base de test si no existe y aplica la sección "Up" de las migraciones
SQL del servicio (las mismas que corre el job migrate). Las migraciones usan
IF NOT EXISTS, así que aplicarlas de nuevo no cambia nada.
"""
import os
from pathlib import Path
from urllib.parse import urlparse, urlunparse

import psycopg

TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL", "postgres://rv_user:rv_pass@postgres:5432/recordatorio_vital_test"
)
MIGRACIONES = Path(__file__).resolve().parent.parent / "migrations"
TABLAS = ["prediction.adherence_features", "prediction.risk_predictions", "prediction.model_registry"]


def _asegurar_base():
    url = urlparse(TEST_DATABASE_URL)
    nombre = url.path.lstrip("/")
    admin = urlunparse(url._replace(path="/postgres"))
    with psycopg.connect(admin, autocommit=True) as c:
        if not c.execute("SELECT 1 FROM pg_database WHERE datname = %s", (nombre,)).fetchone():
            c.execute(f'CREATE DATABASE "{nombre}"')


def preparar_base():
    _asegurar_base()
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as c:
        c.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto")
        c.execute("CREATE SCHEMA IF NOT EXISTS prediction")
        for archivo in sorted(MIGRACIONES.glob("*.sql")):
            arriba = archivo.read_text(encoding="utf-8").split("-- Down Migration")[0]
            c.execute(arriba)


def vaciar(conexion):
    conexion.execute(f"TRUNCATE {', '.join(TABLAS)}")
