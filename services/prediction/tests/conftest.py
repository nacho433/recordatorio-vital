import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import redis

from app.config import Config

SECRETO = "secreto-de-test-con-32-bytes-o-mas!!"


@pytest.fixture
def config():
    return Config.desde_entorno({
        "JWT_SECRET": SECRETO,
        "REDIS_URL": os.environ.get("TEST_REDIS_URL", "redis://redis:6379/12"),
    })


@pytest.fixture
def cliente_redis(config):
    c = redis.Redis.from_url(config.redis_url)
    try:
        c.ping()
    except redis.ConnectionError:
        pytest.skip("Redis no disponible")
    yield c
    c.close()


def firmar(sub=None, rol="adulto_mayor", emisor="rv-auth", secreto=SECRETO, vence_en=300, alcance=None):
    """Token como los que emite auth (Node, jsonwebtoken, HS256). alcance: el
    token de caídas de la 6R.4a lleva alcance="caidas"."""
    ahora = datetime.now(timezone.utc)
    claims = {"sub": sub or str(uuid.uuid4()), "rol": rol, "iss": emisor, "iat": ahora, "exp": ahora + timedelta(seconds=vence_en)}
    if alcance is not None:
        claims["alcance"] = alcance
    return jwt.encode(claims, secreto, algorithm="HS256")


# --- Base de datos de test (PostgreSQL real) ---
from tests.db import TEST_DATABASE_URL, preparar_base, vaciar  # noqa: E402
import psycopg  # noqa: E402

_base_lista = False


@pytest.fixture
def db():
    """Conexión a la base de test con el esquema prediction migrado y vacío."""
    global _base_lista
    if not _base_lista:
        try:
            preparar_base()
        except psycopg.OperationalError:
            pytest.skip("PostgreSQL no disponible")
        _base_lista = True
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as conexion:
        vaciar(conexion)
        yield conexion
