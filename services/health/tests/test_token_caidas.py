"""Token de caídas (Fase 6R.4a): COMPUERTA de alcance. Solo sirve para
POST /salud/caidas; en cualquier otra ruta de health, incluidas las lecturas,
se rechaza. El test recorre TODAS las rutas de la app (desde su esquema OpenAPI,
que lista las rutas finales; app.routes no aplana los routers incluidos en esta
versión de FastAPI), así una ruta nueva queda cubierta sin tocar este archivo."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import firmar
from tests.test_salud import BusFalso  # noqa: F401 (fixtures compartidas)
from tests.test_salud import bus_falso, cliente, pool  # noqa: F401

UNICA_RUTA_PERMITIDA = ("POST", "/salud/caidas")
# Público, sin autenticación: el chequeo de salud del servicio (no otorga nada)
PUBLICAS = {("GET", "/health")}


def token_caidas(uid):
    return {"Authorization": f"Bearer {firmar(sub=uid, alcance='caidas', vence_en=7 * 86400)}"}


def ahora_iso(segundos_atras=60):
    return (datetime.now(timezone.utc) - timedelta(seconds=segundos_atras)).isoformat()


def rutas_de(app):
    for camino, operaciones in app.openapi()["paths"].items():
        for metodo in operaciones:
            yield metodo.upper(), camino


def test_el_recorrido_ve_todas_las_rutas_incluida_la_permitida(config, pool):  # noqa: F811
    # Si el recorrido no viera las rutas reales, el test de abajo pasaría vacío
    rutas = set(rutas_de(create_app(config, pool=pool, bus=BusFalso())))
    assert UNICA_RUTA_PERMITIDA in rutas
    assert ("GET", "/salud/users/{user_id}/lecturas") in rutas
    assert ("POST", "/salud/lecturas") in rutas


def test_el_token_de_caidas_se_rechaza_en_todas_las_demas_rutas(config, pool, bus_falso):  # noqa: F811
    app = create_app(config, pool=pool, bus=bus_falso)
    c = TestClient(app)
    uid = str(uuid.uuid4())
    probadas = 0
    for metodo, camino in rutas_de(app):
        if (metodo, camino) == UNICA_RUTA_PERMITIDA or (metodo, camino) in PUBLICAS:
            continue
        url = camino.replace("{user_id}", uid).replace("{caida_id}", str(uuid.uuid4())).replace("{id}", str(uuid.uuid4()))
        r = c.request(metodo, url, headers=token_caidas(uid), json={})
        # Nunca éxito: 403 en las rutas con JWT (o 401/403 en las internas, que piden su propio token)
        assert r.status_code in (401, 403), f"{metodo} {camino} respondió {r.status_code} con el token de caídas"
        probadas += 1
    assert probadas >= 6  # lecturas (alta y consulta), caídas (lista y resolución), alertas, interna


def test_el_token_de_caidas_registra_una_caida_automatica(cliente, db):  # noqa: F811
    uid = str(uuid.uuid4())
    detectado = ahora_iso()
    r = cliente.post("/salud/caidas", json={"detectado_en": detectado, "origen": "automatico"}, headers=token_caidas(uid))
    assert r.status_code == 201
    origen, = db.execute("SELECT origen FROM health.fall_events WHERE user_id = %s", (uid,)).fetchone()
    assert origen == "automatico"


def test_sin_origen_sigue_siendo_el_boton_de_ayuda(cliente, db):  # noqa: F811
    uid = str(uuid.uuid4())
    headers = {"Authorization": f"Bearer {firmar(sub=uid)}"}
    assert cliente.post("/salud/caidas", json={"detectado_en": ahora_iso()}, headers=headers).status_code == 201
    assert db.execute("SELECT origen FROM health.fall_events").fetchone() == ("boton_ayuda",)


def test_los_dos_caminos_con_el_mismo_detectado_en_no_duplican(cliente, db):  # noqa: F811
    # El envío nativo (token de caídas) y el respaldo de JS (token normal) mandan
    # el detectado_en del DataItem TAL CUAL: la idempotencia los une en una caída
    uid = str(uuid.uuid4())
    detectado = ahora_iso()
    primero = cliente.post("/salud/caidas", json={"detectado_en": detectado, "origen": "automatico"}, headers=token_caidas(uid))
    segundo = cliente.post("/salud/caidas", json={"detectado_en": detectado, "origen": "automatico"},
                           headers={"Authorization": f"Bearer {firmar(sub=uid)}"})
    assert (primero.status_code, segundo.status_code) == (201, 200)
    assert db.execute("SELECT count(*) FROM health.fall_events WHERE user_id = %s", (uid,)).fetchone()[0] == 1


@pytest.mark.parametrize("cuerpo", [
    {"detectado_en": "2026-11-09T15:42:07Z", "origen": "reloj"},     # origen fuera del vocabulario
    {"detectado_en": "2026-11-09T15:42:07Z", "origen": None},
])
def test_origen_invalido_400(cliente, cuerpo):  # noqa: F811
    uid = str(uuid.uuid4())
    assert cliente.post("/salud/caidas", json=cuerpo, headers=token_caidas(uid)).status_code == 400


def test_el_token_de_caidas_de_un_cuidador_no_sirve(cliente):  # noqa: F811
    # Solo el adulto mayor registra caídas, también con el token de alcance limitado
    h = {"Authorization": f"Bearer {firmar(rol='cuidador', alcance='caidas')}"}
    assert cliente.post("/salud/caidas", json={"detectado_en": ahora_iso()}, headers=h).status_code == 403


def test_un_alcance_desconocido_no_sirve_ni_en_la_ruta_de_caidas(cliente):  # noqa: F811
    h = {"Authorization": f"Bearer {firmar(alcance='otro')}"}
    assert cliente.post("/salud/caidas", json={"detectado_en": ahora_iso()}, headers=h).status_code == 403
