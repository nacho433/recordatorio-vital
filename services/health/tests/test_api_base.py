"""JWT reverificado en health y formato uniforme de errores."""
from fastapi import Depends
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.main import create_app
from app.seguridad.tokens import Usuario, requiere_rol, usuario_actual
from tests.conftest import firmar


class Cuerpo(BaseModel):
    valor: int


def cliente(config):
    app = create_app(config)

    @app.get("/privado")
    def privado(usuario: Usuario = Depends(usuario_actual)):
        return {"id": usuario.id, "rol": usuario.rol}

    @app.get("/solo-adulto")
    def solo_adulto(usuario: Usuario = Depends(requiere_rol("adulto_mayor"))):
        return {"ok": True}

    @app.post("/valida")
    def valida(cuerpo: Cuerpo):
        return cuerpo

    @app.get("/explota")
    def explota():
        raise RuntimeError("SELECT sistolica FROM health.vital_readings")

    return TestClient(app, raise_server_exceptions=False)


def test_health(config):
    assert cliente(config).get("/health").json() == {"service": "health", "status": "ok"}


def test_acepta_el_token_de_auth_y_rechaza_los_invalidos(config):
    c = cliente(config)
    res = c.get("/privado", headers={"Authorization": f"Bearer {firmar(sub='u1', rol='cuidador')}"})
    assert res.json() == {"id": "u1", "rol": "cuidador"}

    for token in [None, "basura", firmar(vence_en=-10), firmar(emisor="otro"), firmar(secreto="otro-secreto-tambien-de-32-bytes!!!")]:
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        res = c.get("/privado", headers=headers)
        assert res.status_code == 401
        assert res.json()["error"]["code"] == "UNAUTHORIZED"


def test_rol(config):
    c = cliente(config)
    assert c.get("/solo-adulto", headers={"Authorization": f"Bearer {firmar(rol='cuidador')}"}).status_code == 403
    assert c.get("/solo-adulto", headers={"Authorization": f"Bearer {firmar(rol='adulto_mayor')}"}).status_code == 200


def test_errores_con_formato_uniforme_y_sin_detalles_internos(config):
    c = cliente(config)
    assert c.get("/no-existe").json() == {"error": {"code": "NOT_FOUND", "message": "Ruta no encontrada"}}

    val = c.post("/valida", json={"valor": "no-es-numero"})
    assert val.status_code == 400
    assert val.json()["error"]["code"] == "VALIDATION_ERROR"
    assert "no-es-numero" not in val.text  # nunca se devuelve el valor recibido

    err = c.get("/explota")
    assert err.status_code == 500
    assert err.json() == {"error": {"code": "INTERNAL_ERROR", "message": "Error interno"}}
    assert "vital_readings" not in err.text


def test_sin_documentacion_publica(config):
    # superficie mínima: no se exponen /docs ni el esquema OpenAPI
    c = cliente(config)
    assert c.get("/docs").status_code == 404
    assert c.get("/openapi.json").status_code == 404
