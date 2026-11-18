"""Servicio health: presión arterial (carga manual o Galaxy Watch con Samsung
Health Monitor, regla 7.5), pulso del reloj propio y caídas.
Esquema aislado y cifrado (regla 7.4). No diagnostica (regla 7.1).

Rutas públicas (a través del gateway, prefijo /salud):
  POST /salud/lecturas                               lote de lecturas (adulto mayor)
  GET  /salud/users/{id}/lecturas?desde&hasta        lecturas descifradas
  POST /salud/caidas                                 botón de ayuda (adulto mayor)
  POST /salud/users/{id}/caidas/{caida}/resolver     caída atendida
  GET  /salud/users/{id}/caidas | /alertas
  POST /salud/users/{id}/ubicacion/pedidos           pedir la ubicación del teléfono (Fase 6U)
  POST /salud/ubicacion                              el teléfono informa su posición (adulto mayor)
  GET  /salud/users/{id}/ubicacion[?pedido_id]       última conocida y estado del pedido
  GET  /salud/users/{id}/ubicacion/pedidos           auditoría de pedidos (30 días)

Fase 7.5: job de tendencia de presión cada TENDENCIA_INTERVALO_H horas (24 por
defecto). POST /internal/tendencia (X-Internal-Token) lo corre a demanda.
"""
import hmac
import logging
import threading
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI, Header

from app import trabajos
from app.bus import Bus
from app.config import Config
from app.dependencias import crear_pool
from app.errores import AppError, registrar_manejadores
from app.routers import caidas, lecturas, ubicacion
from app.seguridad.cifrado import Cifrador

SERVICE = "health"
log = logging.getLogger("health")


def create_app(config: Config | None = None, *, pool=None, bus=None, cifrador=None, iniciar_tareas: bool = True,
               ahora=lambda: datetime.now(timezone.utc)) -> FastAPI:
    config = config or Config.desde_entorno()

    def correr_tendencia() -> dict:
        with app.state.pool.connection() as c:
            return trabajos.ciclo_tendencia(c, app.state.cifrador, app.state.bus, ahora())

    @asynccontextmanager
    async def ciclo_de_vida(app: FastAPI):
        # Recursos externos: se abren al arrancar (los tests pueden inyectarlos)
        if app.state.pool is None and config.database_url:
            app.state.pool = crear_pool(config.database_url)
            app.state.pool.open()
        if app.state.bus is None and config.redis_url:
            app.state.bus = Bus.desde_url(config.redis_url)
        parar = threading.Event()
        if iniciar_tareas and app.state.pool is not None and app.state.cifrador is not None:
            def job():
                while not parar.wait(config.tendencia_intervalo_h * 3600):
                    try:
                        log.info("[health] tendencia: %s", correr_tendencia())
                    except Exception as error:  # noqa: BLE001 - el job sigue en el próximo intervalo
                        log.error("[health] el job de tendencia falló: %s", type(error).__name__)

            threading.Thread(target=job, name="job-tendencia", daemon=True).start()
        yield
        parar.set()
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

    @app.post("/internal/tendencia")
    def tendencia_a_demanda(x_internal_token: str | None = Header(default=None)):
        # Solo servicios internos u operación; el gateway no rutea /internal
        if not config.internal_token or not hmac.compare_digest(x_internal_token or "", config.internal_token):
            raise AppError("FORBIDDEN", "Acceso denegado", 403)
        return correr_tendencia()

    app.include_router(lecturas.router)
    app.include_router(caidas.router)
    app.include_router(ubicacion.router)
    return app


app = create_app()
