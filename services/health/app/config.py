"""Configuración del servicio health desde variables de entorno."""
import base64
import os
from dataclasses import dataclass, field


def _claves_desde_entorno(env) -> dict[int, bytes]:
    """Claves de cifrado por versión.

    - HEALTH_ENCRYPTION_KEYS="1:<base64>,2:<base64>" permite rotar: los datos
      viejos se siguen leyendo con su versión y los nuevos usan la actual.
    - HEALTH_ENCRYPTION_KEY="<base64>" es el caso simple (versión 1).
    Cada clave son 32 bytes (AES-256) en base64.
    """
    claves = {}
    lista = env.get("HEALTH_ENCRYPTION_KEYS", "").strip()
    if lista:
        for par in lista.split(","):
            version, valor = par.split(":", 1)
            claves[int(version)] = base64.b64decode(valor.strip())
    elif env.get("HEALTH_ENCRYPTION_KEY"):
        claves[1] = base64.b64decode(env["HEALTH_ENCRYPTION_KEY"].strip())
    return claves


@dataclass
class Config:
    database_url: str | None = None
    redis_url: str | None = None
    jwt_secret: str | None = None
    claves_cifrado: dict[int, bytes] = field(default_factory=dict)
    version_clave_actual: int = 1
    # Job de tendencia de presión (Fase 7.5) y endpoint interno para correrlo a demanda
    internal_token: str | None = None
    tendencia_intervalo_h: float = 24

    @classmethod
    def desde_entorno(cls, env=os.environ) -> "Config":
        claves = _claves_desde_entorno(env)
        return cls(
            database_url=env.get("DATABASE_URL"),
            redis_url=env.get("REDIS_URL"),
            jwt_secret=env.get("JWT_SECRET"),
            claves_cifrado=claves,
            version_clave_actual=int(env.get("HEALTH_ENCRYPTION_KEY_VERSION", max(claves) if claves else 1)),
            internal_token=env.get("INTERNAL_TOKEN"),
            tendencia_intervalo_h=float(env.get("TENDENCIA_INTERVALO_H", 24)),
        )
