"""Base del servicio: chequeo de vida, JWT reverificado y errores uniformes."""
from fastapi import Depends
from fastapi.testclient import TestClient

from app.main import create_app
from app.seguridad.tokens import Usuario, requiere_rol, usuario_actual
from tests.conftest import firmar


def cliente(config):
    app = create_app(config)

    @app.get("/privado")
    def privado(usuario: Usuario = Depends(usuario_actual)):
        return {"id": usuario.id, "rol": usuario.rol}

    @app.get("/solo-adulto")
    def solo_adulto(_u: Usuario = Depends(requiere_rol("adulto_mayor"))):
        return {"ok": True}

    @app.get("/explota")
    def explota():
        raise RuntimeError("detalle interno que no debe salir")

    return TestClient(app, raise_server_exceptions=False)


def test_chequeo_de_vida(config):
    assert cliente(config).get("/health").json() == {"service": "prediction", "status": "ok"}


def test_jwt_de_auth_valido(config):
    r = cliente(config).get("/privado", headers={"Authorization": f"Bearer {firmar(sub='u1', rol='cuidador')}"})
    assert r.json() == {"id": "u1", "rol": "cuidador"}


def test_sin_token_o_token_invalido_401(config):
    c = cliente(config)
    assert c.get("/privado").json()["error"]["code"] == "UNAUTHORIZED"
    assert c.get("/privado", headers={"Authorization": f"Bearer {firmar(secreto='otro-secreto-de-32-bytes-o-mas!!!!')}"}).status_code == 401
    assert c.get("/privado", headers={"Authorization": f"Bearer {firmar(emisor='otro')}"}).status_code == 401
    assert c.get("/privado", headers={"Authorization": f"Bearer {firmar(vence_en=-10)}"}).status_code == 401


def test_rol_incorrecto_403(config):
    r = cliente(config).get("/solo-adulto", headers={"Authorization": f"Bearer {firmar(rol='cuidador')}"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"


def test_errores_uniformes_sin_detalles_internos(config):
    c = cliente(config)
    r = c.get("/no-existe")
    assert r.status_code == 404
    assert r.json() == {"error": {"code": "NOT_FOUND", "message": "Ruta no encontrada"}}
    r = c.get("/explota")
    assert r.status_code == 500
    assert r.json()["error"]["code"] == "INTERNAL_ERROR"
    assert "detalle interno" not in r.text


def test_sin_documentacion_publica(config):
    c = cliente(config)
    assert c.get("/docs").status_code == 404
    assert c.get("/openapi.json").status_code == 404


def test_un_token_de_alcance_limitado_no_sirve_en_prediction(config):
    # El token de caídas (6R.4a) solo vale en POST /salud/caidas
    r = cliente(config).get("/privado", headers={"Authorization": f"Bearer {firmar(sub='u1', alcance='caidas')}"})
    assert r.status_code == 403
