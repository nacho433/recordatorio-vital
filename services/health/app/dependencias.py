"""Dependencias compartidas por los routers: conexión a la base, cifrador y bus.
Se crean una vez por app (app.state) y los tests pueden reemplazarlas."""
from fastapi import Request
from psycopg_pool import ConnectionPool

from app.seguridad.cifrado import Cifrador


def conexion(request: Request):
    """Conexión del pool para un pedido; se confirma al terminar sin errores."""
    with request.app.state.pool.connection() as c:
        yield c


def cifrador(request: Request) -> Cifrador:
    return request.app.state.cifrador


def bus(request: Request):
    return request.app.state.bus


def crear_pool(database_url: str) -> ConnectionPool:
    # open=False: se abre al arrancar la app (no al importar el módulo)
    return ConnectionPool(database_url, min_size=1, max_size=5, open=False)
