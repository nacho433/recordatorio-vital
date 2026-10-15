import base64
import os
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest

from app.config import Config

SECRETO = "secreto-de-test-con-32-bytes-o-mas!!"
CLAVE_1 = base64.b64encode(b"k" * 32).decode()
CLAVE_2 = base64.b64encode(b"z" * 32).decode()


@pytest.fixture
def config():
    return Config.desde_entorno({
        "JWT_SECRET": SECRETO,
        "HEALTH_ENCRYPTION_KEY": CLAVE_1,
        "REDIS_URL": os.environ.get("TEST_REDIS_URL", "redis://redis:6379/13"),
    })


def firmar(sub=None, rol="adulto_mayor", emisor="rv-auth", secreto=SECRETO, vence_en=300):
    """Token como los que emite auth (Node, jsonwebtoken, HS256)."""
    ahora = datetime.now(timezone.utc)
    claims = {"sub": sub or str(uuid.uuid4()), "rol": rol, "iss": emisor, "iat": ahora, "exp": ahora + timedelta(seconds=vence_en)}
    return jwt.encode(claims, secreto, algorithm="HS256")
