"""Servicio prediction: IA de adherencia (Fase 7, docs/fase-7-ia.md).
Estima la probabilidad de que una toma se olvide para avisar a la persona
antes de la hora. No diagnostica (regla 7.1) y no reemplaza las alarmas
locales del teléfono (regla 7.2): la alerta proactiva es un extra con conexión.

- 7.0: base del servicio (JWT, errores, base de datos, bus).
- 7.4: consume reminders.toma_confirmada / toma_omitida (recalcula variables)
  y corre el job de alertas proactivas cada PREDICCION_INTERVALO_MIN minutos.
  POST /internal/ciclo (X-Internal-Token) corre un ciclo a demanda.
"""
import hmac
import logging
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Header

from app import inferencia
from app.bus import TOMA_CONFIRMADA, TOMA_OMITIDA, Bus, Consumidor
from app.clientes import ClienteReminders
from app.config import Config
from app.dependencias import crear_pool
from app.errores import AppError, registrar_manejadores

SERVICE = "prediction"
GRUPO = "prediction"
log = logging.getLogger("prediction")


def create_app(config: Config | None = None, *, pool=None, bus=None, cliente=None, iniciar_tareas: bool = True) -> FastAPI:
    config = config or Config.desde_entorno()

    def correr_ciclo() -> dict:
        with app.state.pool.connection() as c:
            modelo = inferencia.cargar_modelo_vigente(c, Path(config.modelos_dir))
            return inferencia.ciclo(c, app.state.cliente, app.state.bus, modelo)

    def al_resolverse(sobre):
        with app.state.pool.connection() as c:
            inferencia.al_resolverse_una_toma(c, app.state.cliente, sobre)

    @asynccontextmanager
    async def ciclo_de_vida(app: FastAPI):
        # Recursos externos: se abren al arrancar (los tests pueden inyectarlos)
        if app.state.pool is None and config.database_url:
            app.state.pool = crear_pool(config.database_url)
            app.state.pool.open()
        if app.state.bus is None and config.redis_url:
            app.state.bus = Bus.desde_url(config.redis_url)
        consumidor, parar = None, threading.Event()
        if iniciar_tareas and config.redis_url and app.state.pool is not None:
            consumidor = Consumidor(Bus.desde_url(config.redis_url)._redis, GRUPO, [TOMA_CONFIRMADA, TOMA_OMITIDA], al_resolverse)
            consumidor.iniciar()

            def job():
                while not parar.wait(config.intervalo_min * 60):
                    try:
                        log.info("[prediction] ciclo: %s", correr_ciclo())
                    except Exception as error:  # noqa: BLE001 - el job sigue en el próximo intervalo
                        log.error("[prediction] el ciclo falló: %s", type(error).__name__)

            threading.Thread(target=job, name="job-alertas", daemon=True).start()
        yield
        parar.set()
        if consumidor:
            consumidor.detener()
        if app.state.pool is not None:
            app.state.pool.close()

    app = FastAPI(title="recordatorio-vital-prediction", docs_url=None, redoc_url=None, openapi_url=None, lifespan=ciclo_de_vida)
    app.state.config = config
    app.state.pool = pool
    app.state.bus = bus
    app.state.cliente = cliente or ClienteReminders(config.reminders_url, config.internal_token or "")
    registrar_manejadores(app)

    @app.get("/health")
    def health():
        return {"service": SERVICE, "status": "ok"}

    @app.post("/internal/ciclo")
    def ciclo_a_demanda(x_internal_token: str | None = Header(default=None)):
        # Solo servicios internos u operación; el gateway no rutea /internal
        if not config.internal_token or not hmac.compare_digest(x_internal_token or "", config.internal_token):
            raise AppError("FORBIDDEN", "Acceso denegado", 403)
        return correr_ciclo()

    return app


app = create_app()
