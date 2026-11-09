"""Verificación del JWT emitido por auth (mismo emisor, algoritmo y secreto que
los servicios Node). health reverifica el token aunque ya pasó por el gateway."""
from dataclasses import dataclass

import jwt
from fastapi import Depends, Header, Request

from app.errores import AppError

ALGORITMO = "HS256"
EMISOR = "rv-auth"
# Tokens de alcance limitado (Fase 6R.4a): el de caídas solo vale donde una ruta
# lo acepta explícitamente (POST /salud/caidas). Por defecto se RECHAZA (403).
ALCANCE_CAIDAS = "caidas"


@dataclass(frozen=True)
class Usuario:
    id: str
    rol: str


def verificar_token(token: str, secreto: str, alcances: tuple[str, ...] = ()) -> Usuario:
    claims = jwt.decode(token, secreto, algorithms=[ALGORITMO], issuer=EMISOR, options={"require": ["sub", "exp"]})
    alcance = claims.get("alcance")
    if alcance is not None and alcance not in alcances:
        raise AppError("FORBIDDEN", "Este token no sirve para esta operación", 403)
    return Usuario(id=claims["sub"], rol=claims.get("rol"))


def _autenticar(request: Request, authorization: str | None, alcances: tuple[str, ...]) -> Usuario:
    esquema, _, token = (authorization or "").partition(" ")
    if esquema != "Bearer" or not token:
        raise AppError("UNAUTHORIZED", "No autenticado", 401)
    try:
        return verificar_token(token, request.app.state.config.jwt_secret, alcances)
    except jwt.PyJWTError as error:
        raise AppError("UNAUTHORIZED", "Token inválido o vencido", 401) from error


# Por defecto: un token de alcance limitado NO sirve (lista blanca vacía)
def usuario_actual(request: Request, authorization: str | None = Header(default=None)) -> Usuario:
    return _autenticar(request, authorization, ())


def requiere_rol(*roles: str, alcances: tuple[str, ...] = ()):
    def dependencia(request: Request, authorization: str | None = Header(default=None)) -> Usuario:
        usuario = _autenticar(request, authorization, alcances)
        if usuario.rol not in roles:
            raise AppError("FORBIDDEN", "Acceso denegado", 403)
        return usuario

    return dependencia
