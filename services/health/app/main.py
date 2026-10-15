"""Servicio health: presión arterial (vía Health Connect) y caídas.
Esquema aislado y cifrado (regla 7.4). No diagnostica (regla 7.1).

Rutas públicas (a través del gateway, prefijo /salud):
  POST /salud/lecturas                               lote de lecturas (adulto mayor)
  GET  /salud/users/{id}/lecturas?desde&hasta        lecturas descifradas
  POST /salud/caidas                                 botón de ayuda (adulto mayor)
  POST /salud/users/{id}/caidas/{caida}/resolver     caída atendida
  GET  /salud/users/{id}/caidas | /alertas
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.bus import Bus
from app.config import Config
from app.dependencias import crear_pool
from app.errores import registrar_manejadores
from app.routers import caidas, lecturas
from app.seguridad.cifrado import Cifrador

SERVICE = "health"


def create_app(config: Config | None = None, *, pool=None, bus=None, cifrador=None) -> FastAPI:
    config = config or Config.desde_entorno()

    @asynccontextmanager
    async def ciclo_de_vida(app: FastAPI):
        # Recursos externos: se abren al arrancar (los tests pueden inyectarlos)
        if app.state.pool is None and config.database_url:
            app.state.pool = crear_pool(config.database_url)
            app.state.pool.open()
        if app.state.bus is None and config.redis_url:
            app.state.bus = Bus.desde_url(config.redis_url)
        yield
        if app.state.pool is not None:
            app.state.pool.close()

    app = FastAPI(title="recordatorio-vital-health", docs_url=None, redoc_url=None, openapi_url=None, lifespan=ciclo_de_vida)
    app.state.config = config
    app.state.pool = pool
    app.state.bus = bus
    app.state.cifrador = cifrador or (
        Cifrador(config.claves_cifrado, config.version_clave_actual) if config.claves_cifrado else None
    )
    registrar_manejadores(app)

    @app.get("/health")
    def health():
        return {"service": SERVICE, "status": "ok"}

    app.include_router(lecturas.router)
    app.include_router(caidas.router)
    return app


app = create_app()
