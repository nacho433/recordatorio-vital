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


def firmar(sub=None, rol="adulto_mayor", emisor="rv-auth", secreto=SECRETO, vence_en=300):
    """Token como los que emite auth (Node, jsonwebtoken, HS256)."""
    ahora = datetime.now(timezone.utc)
    claims = {"sub": sub or str(uuid.uuid4()), "rol": rol, "iss": emisor, "iat": ahora, "exp": ahora + timedelta(seconds=vence_en)}
    return jwt.encode(claims, secreto, algorithm="HS256")
