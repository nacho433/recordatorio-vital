"""Servicio health: presión arterial (vía Health Connect) y caídas.
Esquema aislado y cifrado (regla 7.4). No diagnostica (regla 7.1)."""
from fastapi import FastAPI

from app.config import Config
from app.errores import registrar_manejadores

SERVICE = "health"


def create_app(config: Config | None = None) -> FastAPI:
    app = FastAPI(title="recordatorio-vital-health", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.config = config or Config.desde_entorno()
    registrar_manejadores(app)

    @app.get("/health")
    def health():
        return {"service": SERVICE, "status": "ok"}

    return app


app = create_app()
