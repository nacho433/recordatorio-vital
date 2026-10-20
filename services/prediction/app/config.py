"""Configuración del servicio prediction desde variables de entorno."""
import os
from dataclasses import dataclass


@dataclass
class Config:
    database_url: str | None = None
    redis_url: str | None = None
    jwt_secret: str | None = None
    # REST interno con reminders (próximas tomas, etapa 7.4)
    internal_token: str | None = None
    reminders_url: str = "http://reminders:3002"

    @classmethod
    def desde_entorno(cls, env=os.environ) -> "Config":
        return cls(
            database_url=env.get("DATABASE_URL"),
            redis_url=env.get("REDIS_URL"),
            jwt_secret=env.get("JWT_SECRET"),
            internal_token=env.get("INTERNAL_TOKEN"),
            reminders_url=env.get("REMINDERS_URL", "http://reminders:3002"),
        )
