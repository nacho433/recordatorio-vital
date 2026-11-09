"""Verificación del JWT emitido por auth (mismo emisor, algoritmo y secreto que
los servicios Node). prediction reverifica el token aunque ya pasó por el gateway."""
from dataclasses import dataclass

import jwt
from fastapi import Depends, Header, Request

from app.errores import AppError

ALGORITMO = "HS256"
EMISOR = "rv-auth"


@dataclass(frozen=True)
class Usuario:
    id: str
    rol: str


def verificar_token(token: str, secreto: str) -> Usuario:
    claims = jwt.decode(token, secreto, algorithms=[ALGORITMO], issuer=EMISOR, options={"require": ["sub", "exp"]})
    # Un token de alcance limitado (el de caídas, Fase 6R.4a) no sirve en prediction
    if claims.get("alcance") is not None:
        raise AppError("FORBIDDEN", "Este token no sirve para esta operación", 403)
    return Usuario(id=claims["sub"], rol=claims.get("rol"))


def usuario_actual(request: Request, authorization: str | None = Header(default=None)) -> Usuario:
    esquema, _, token = (authorization or "").partition(" ")
    if esquema != "Bearer" or not token:
        raise AppError("UNAUTHORIZED", "No autenticado", 401)
    try:
        return verificar_token(token, request.app.state.config.jwt_secret)
    except jwt.PyJWTError as error:
        raise AppError("UNAUTHORIZED", "Token inválido o vencido", 401) from error


def requiere_rol(*roles: str):
    def dependencia(usuario: Usuario = Depends(usuario_actual)) -> Usuario:
        if usuario.rol not in roles:
            raise AppError("FORBIDDEN", "Acceso denegado", 403)
        return usuario

    return dependencia
