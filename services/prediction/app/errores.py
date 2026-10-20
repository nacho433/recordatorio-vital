"""Errores con el formato uniforme del proyecto: { "error": { "code", "message" } }.
Nunca se exponen detalles internos ni datos personales en una respuesta de error."""
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("prediction")


class AppError(Exception):
    def __init__(self, code: str, message: str, status: int = 400, details=None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.details = details


def _cuerpo(code: str, message: str, details=None):
    error = {"code": code, "message": message}
    if details:
        error["details"] = details
    return {"error": error}


def registrar_manejadores(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(request: Request, exc: AppError):
        return JSONResponse(_cuerpo(exc.code, exc.message, exc.details), status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _validacion(request: Request, exc: RequestValidationError):
        # Se informa el campo, nunca el valor recibido (podría ser un dato de salud)
        details = [{"campo": ".".join(str(p) for p in e["loc"]), "mensaje": e["msg"]} for e in exc.errors()]
        return JSONResponse(_cuerpo("VALIDATION_ERROR", "Datos de entrada inválidos", details), status_code=400)

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException):
        if exc.status_code == 404:
            return JSONResponse(_cuerpo("NOT_FOUND", "Ruta no encontrada"), status_code=404)
        if exc.status_code == 405:
            return JSONResponse(_cuerpo("METHOD_NOT_ALLOWED", "Método no permitido"), status_code=405)
        return JSONResponse(_cuerpo("HTTP_ERROR", "Error en el pedido"), status_code=exc.status_code)

    @app.exception_handler(Exception)
    async def _inesperado(request: Request, exc: Exception):
        log.exception("[error] %s", type(exc).__name__)
        return JSONResponse(_cuerpo("INTERNAL_ERROR", "Error interno"), status_code=500)
