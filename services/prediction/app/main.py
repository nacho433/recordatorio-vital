"""Servicio prediction: IA de adherencia (Fase 7, docs/fase-7-ia.md).
Estima la probabilidad de que una toma se olvide para avisar a la persona
antes de la hora. No diagnostica (regla 7.1) y no reemplaza las alarmas
locales del teléfono (regla 7.2): la alerta proactiva es un extra con conexión.

7.0: base del servicio (JWT, errores, base de datos, bus para publicar y consumir).
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.bus import Bus, Consumidor
from app.config import Config
from app.dependencias import crear_pool
from app.errores import registrar_manejadores

SERVICE = "prediction"
GRUPO = "prediction"


def create_app(config: Config | None = None, *, pool=None, bus=None, suscripciones: dict | None = None) -> FastAPI:
    """suscripciones: {tipo_de_evento: handler(sobre)}. Las etapas siguientes las completan."""
    config = config or Config.desde_entorno()
    suscripciones = suscripciones or {}

    @asynccontextmanager
    async def ciclo_de_vida(app: FastAPI):
        # Recursos externos: se abren al arrancar (los tests pueden inyectarlos)
        if app.state.pool is None and config.database_url:
            app.state.pool = crear_pool(config.database_url)
            app.state.pool.open()
        if app.state.bus is None and config.redis_url:
            app.state.bus = Bus.desde_url(config.redis_url)
        consumidor = None
        if suscripciones and config.redis_url:
            tipos = list(suscripciones)
            consumidor = Consumidor(Bus.desde_url(config.redis_url)._redis, GRUPO, tipos,
                                    lambda sobre: suscripciones[sobre["type"]](sobre))
            consumidor.iniciar()
        yield
        if consumidor:
            consumidor.detener()
        if app.state.pool is not None:
            app.state.pool.close()

    app = FastAPI(title="recordatorio-vital-prediction", docs_url=None, redoc_url=None, openapi_url=None, lifespan=ciclo_de_vida)
    app.state.config = config
    app.state.pool = pool
    app.state.bus = bus
    registrar_manejadores(app)

    @app.get("/health")
    def health():
        return {"service": SERVICE, "status": "ok"}

    return app


app = create_app()
