"""Base de test real (PostgreSQL) para el servicio health.

Crea la base de test si no existe y aplica la sección "Up" de las migraciones
SQL del servicio (las mismas que corre el job migrate). Como el job
(node-pg-migrate), registra cada una en health.pgmigrations y la aplica una
sola vez: desde la 6R.0 hay migraciones que no se pueden repetir (RENAME COLUMN).
"""
import os
from pathlib import Path
from urllib.parse import urlparse, urlunparse

import psycopg

TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL", "postgres://rv_user:rv_pass@postgres:5432/recordatorio_vital_test"
)
MIGRACIONES = Path(__file__).resolve().parent.parent / "migrations"
TABLAS = ["health.vital_readings", "health.fall_events", "health.health_alerts",
          "health.ultima_ubicacion", "health.pedidos_ubicacion"]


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
        c.execute("CREATE SCHEMA IF NOT EXISTS health")
        # Misma tabla de control que node-pg-migrate (id, name, run_on)
        c.execute("""CREATE TABLE IF NOT EXISTS health.pgmigrations (
                       id SERIAL PRIMARY KEY, name VARCHAR(255) NOT NULL, run_on TIMESTAMP NOT NULL)""")
        aplicadas = {f[0] for f in c.execute("SELECT name FROM health.pgmigrations").fetchall()}
        for archivo in sorted(MIGRACIONES.glob("*.sql")):
            if archivo.stem in aplicadas:
                continue
            arriba = archivo.read_text(encoding="utf-8").split("-- Down Migration")[0]
            with c.transaction():
                c.execute(arriba)
                c.execute("INSERT INTO health.pgmigrations (name, run_on) VALUES (%s, now())", (archivo.stem,))


def vaciar(conexion):
    conexion.execute(f"TRUNCATE {', '.join(TABLAS)}")
