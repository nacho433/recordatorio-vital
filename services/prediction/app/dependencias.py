"""Dependencias de FastAPI: conexión del pool y bus del servicio."""
from fastapi import Request
from psycopg_pool import ConnectionPool


def conexion(request: Request):
    with request.app.state.pool.connection() as c:
        yield c


def bus(request: Request):
    return request.app.state.bus


def crear_pool(database_url: str) -> ConnectionPool:
    return ConnectionPool(database_url, min_size=1, max_size=5, open=False)
