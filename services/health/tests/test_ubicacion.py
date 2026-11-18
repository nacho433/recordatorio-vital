"""Ubicación del teléfono (Fase 6U.2), contra PostgreSQL real.

El control de quién puede pedir o ver la ubicación (permiso "Puede ver mi
ubicación") lo hace el gateway; acá se prueba el comportamiento de health."""
import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import redis
from fastapi.testclient import TestClient
from psycopg_pool import ConnectionPool

from app.bus import CAIDA_DETECTADA, UBICACION_LISTA, UBICACION_SOLICITADA
from app.main import create_app
from tests.conftest import firmar
from tests.db import TEST_DATABASE_URL
from tests.utiles import es_ilegible


class BusFalso:
    def __init__(self):
        self.publicados = []
        self.falla_en = set()

    def publicar(self, tipo, payload):
        if tipo in self.falla_en:
            raise redis.ConnectionError("bus caído")
        self.publicados.append((tipo, payload))

    def de(self, tipo):
        return [p for t, p in self.publicados if t == tipo]


@pytest.fixture
def pool(db):
    p = ConnectionPool(TEST_DATABASE_URL, min_size=1, max_size=3, open=True)
    yield p
    p.close()


@pytest.fixture
def bus_falso():
    return BusFalso()


@pytest.fixture
def cliente(config, pool, bus_falso):
    return TestClient(create_app(config, pool=pool, bus=bus_falso, iniciar_tareas=False))


def auth(user_id, rol="adulto_mayor"):
    return {"Authorization": f"Bearer {firmar(sub=user_id, rol=rol)}"}


def hace(minutos=0):
    return (datetime.now(timezone.utc) - timedelta(minutes=minutos)).isoformat()


def posicion(lat=-34.6037, lon=-58.3816, minutos=0, pedido_id=None):
    cuerpo = {"ubicacion": {"lat": lat, "lon": lon}, "obtenida_en": hace(minutos)}
    if pedido_id:
        cuerpo["pedido_id"] = pedido_id
    return cuerpo


@pytest.fixture
def personas():
    return str(uuid.uuid4()), str(uuid.uuid4())  # (adulto, acompañante)


# --- Pedido a demanda ---------------------------------------------------------

def test_pedido_completo_responde_y_publica_solo_identificadores(cliente, db, bus_falso, personas):
    adulto, juan = personas
    r = cliente.post(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(juan, "cuidador"))
    assert r.status_code == 201
    pedido = r.json()
    assert pedido | {"id": None, "solicitado_en": None} == {
        "id": None, "motivo": "pedido", "solicitado_por": juan, "fall_event_id": None,
        "estado": "pendiente", "solicitado_en": None, "respondido_en": None}
    assert bus_falso.de(UBICACION_SOLICITADA) == [
        {"user_id": adulto, "pedido_id": pedido["id"], "motivo": "pedido", "solicitado_por": juan}]

    # el teléfono responde
    r = cliente.post("/salud/ubicacion", json=posicion(pedido_id=pedido["id"]), headers=auth(adulto))
    assert r.status_code == 200
    assert r.json()["guardada"] is True
    assert r.json()["pedido"]["estado"] == "respondido"
    assert bus_falso.de(UBICACION_LISTA) == [{"user_id": adulto, "pedido_id": pedido["id"]}]

    # el panel la consulta
    r = cliente.get(f"/salud/users/{adulto}/ubicacion", params={"pedido_id": pedido["id"]}, headers=auth(juan, "cuidador"))
    cuerpo = r.json()
    assert cuerpo["ubicacion"]["lat"] == -34.6037 and cuerpo["ubicacion"]["lon"] == -58.3816
    assert cuerpo["ubicacion"]["origen"] == "pedido"
    assert cuerpo["pedido"]["estado"] == "respondido"

    # nunca hay coordenadas en el bus
    assert "-34.6037" not in json.dumps(bus_falso.publicados)


def test_la_ubicacion_se_guarda_cifrada(cliente, db, personas):
    adulto, _ = personas
    cliente.post("/salud/ubicacion", json=posicion(), headers=auth(adulto))
    (guardada,) = db.execute("SELECT ubicacion_enc FROM health.ultima_ubicacion").fetchone()
    assert es_ilegible(bytes(guardada), json.dumps([-34.6037, -58.3816]))


def test_limite_de_frecuencia_devuelve_el_mismo_pedido_sin_otro_aviso(cliente, bus_falso, personas):
    adulto, juan = personas
    primero = cliente.post(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(juan, "cuidador"))
    segundo = cliente.post(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(juan, "cuidador"))
    assert (primero.status_code, segundo.status_code) == (201, 200)
    assert segundo.json()["id"] == primero.json()["id"]
    assert len(bus_falso.de(UBICACION_SOLICITADA)) == 1
    # otro acompañante tiene su propio límite
    otro = cliente.post(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(str(uuid.uuid4()), "cuidador"))
    assert otro.status_code == 201


def test_pasada_la_ventana_se_puede_volver_a_pedir(cliente, db, bus_falso, personas):
    adulto, juan = personas
    cliente.post(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(juan, "cuidador"))
    db.execute("UPDATE health.pedidos_ubicacion SET solicitado_en = now() - interval '3 minutes'")
    assert cliente.post(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(juan, "cuidador")).status_code == 201


def test_si_el_bus_falla_el_pedido_no_cuenta_y_el_reintento_avisa(cliente, bus_falso, personas):
    adulto, juan = personas
    bus_falso.falla_en.add(UBICACION_SOLICITADA)
    assert cliente.post(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(juan, "cuidador")).status_code == 503
    bus_falso.falla_en.clear()
    assert cliente.post(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(juan, "cuidador")).status_code == 201
    assert len(bus_falso.de(UBICACION_SOLICITADA)) == 1


def test_la_propia_persona_no_se_pide_la_ubicacion(cliente, personas):
    adulto, _ = personas
    assert cliente.post(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(adulto)).status_code == 400


# --- Respuesta del teléfono ---------------------------------------------------

def test_sin_respuesta_a_tiempo_queda_la_ultima_conocida_con_su_hora(cliente, db, personas):
    adulto, juan = personas
    cliente.post("/salud/ubicacion", json=posicion(-31.4, -64.18, minutos=45), headers=auth(adulto))  # sync de antes
    pedido = cliente.post(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(juan, "cuidador")).json()
    db.execute("UPDATE health.pedidos_ubicacion SET solicitado_en = now() - interval '61 seconds'")

    cuerpo = cliente.get(f"/salud/users/{adulto}/ubicacion", params={"pedido_id": pedido["id"]},
                         headers=auth(juan, "cuidador")).json()
    assert cuerpo["pedido"]["estado"] == "sin_respuesta"
    assert cuerpo["ubicacion"]["origen"] == "sync"
    antiguedad = datetime.now(timezone.utc) - datetime.fromisoformat(cuerpo["ubicacion"]["obtenida_en"])
    assert timedelta(minutes=44) < antiguedad < timedelta(minutes=46)

    # una respuesta tardía igual se acepta y avisa
    r = cliente.post("/salud/ubicacion", json=posicion(pedido_id=pedido["id"]), headers=auth(adulto))
    assert r.json()["pedido"]["estado"] == "respondido"


def test_una_posicion_mas_vieja_no_pisa_la_ultima(cliente, personas):
    adulto, _ = personas
    cliente.post("/salud/ubicacion", json=posicion(-31.4, -64.18, minutos=1), headers=auth(adulto))
    vieja = cliente.post("/salud/ubicacion", json=posicion(-32.9, -68.8, minutos=30), headers=auth(adulto))
    assert vieja.json()["guardada"] is False
    cuerpo = cliente.get(f"/salud/users/{adulto}/ubicacion", headers=auth(adulto)).json()
    assert cuerpo["ubicacion"]["lat"] == -31.4
    # una sola fila por persona, sin historial
    assert cuerpo["pedido"] is None


def test_una_sola_posicion_por_persona(cliente, db, personas):
    adulto, _ = personas
    for minutos in (30, 20, 10):
        cliente.post("/salud/ubicacion", json=posicion(minutos=minutos), headers=auth(adulto))
    assert db.execute("SELECT count(*) FROM health.ultima_ubicacion").fetchone() == (1,)


def test_responder_un_pedido_ajeno_404(cliente, personas):
    adulto, juan = personas
    pedido = cliente.post(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(juan, "cuidador")).json()
    otra = str(uuid.uuid4())
    r = cliente.post("/salud/ubicacion", json=posicion(pedido_id=pedido["id"]), headers=auth(otra))
    assert r.status_code == 404


@pytest.mark.parametrize("cambio", [
    {"ubicacion": {"lat": 91, "lon": 0}},
    {"ubicacion": {"lat": 0, "lon": -181}},
    {"obtenida_en": "2099-01-01T00:00:00Z"},
    {"obtenida_en": "2026-11-18T10:00:00"},  # sin zona horaria
    {"extra": 1},
])
def test_posicion_invalida_400(cliente, personas, cambio):
    adulto, _ = personas
    assert cliente.post("/salud/ubicacion", json=posicion() | cambio, headers=auth(adulto)).status_code == 400


def test_solo_la_persona_informa_su_posicion(cliente, personas):
    _, juan = personas
    assert cliente.post("/salud/ubicacion", json=posicion(), headers=auth(juan, "cuidador")).status_code == 403
    assert cliente.post("/salud/ubicacion", json=posicion()).status_code == 401


# --- Caídas -------------------------------------------------------------------

def test_caida_sin_ubicacion_pide_la_del_telefono_despues_del_aviso(cliente, db, bus_falso, personas):
    adulto, _ = personas
    r = cliente.post("/salud/caidas", json={"detectado_en": hace(1), "origen": "automatico"}, headers=auth(adulto))
    assert r.status_code == 201
    tipos = [t for t, _ in bus_falso.publicados]
    assert tipos == [CAIDA_DETECTADA, UBICACION_SOLICITADA]  # el aviso de la caída sale primero
    (pedido_evento,) = bus_falso.de(UBICACION_SOLICITADA)
    assert pedido_evento["motivo"] == "caida" and pedido_evento["fall_event_id"] == r.json()["id"]
    # U8: la respuesta trae el pedido, para que la app abierta lo responda enseguida
    assert r.json()["pedido_ubicacion_id"] == pedido_evento["pedido_id"]

    # la respuesta del teléfono completa la ubicación de la caída
    cliente.post("/salud/ubicacion", json=posicion(pedido_id=pedido_evento["pedido_id"]), headers=auth(adulto))
    (caida,) = cliente.get(f"/salud/users/{adulto}/caidas", headers=auth(adulto)).json()
    assert caida["ubicacion"] == {"lat": -34.6037, "lon": -58.3816}
    ultima = cliente.get(f"/salud/users/{adulto}/ubicacion", headers=auth(adulto)).json()["ubicacion"]
    assert ultima["origen"] == "caida"


def test_caida_con_ubicacion_no_pide_otra_y_el_pedido_no_la_pisa(cliente, bus_falso, personas):
    adulto, _ = personas
    cuerpo = {"detectado_en": hace(1), "ubicacion": {"lat": -31.4, "lon": -64.18}}
    r = cliente.post("/salud/caidas", json=cuerpo, headers=auth(adulto))
    assert bus_falso.de(UBICACION_SOLICITADA) == []
    assert "pedido_ubicacion_id" not in r.json()


def test_reintento_de_caida_no_duplica_el_pedido(cliente, bus_falso, db, personas):
    adulto, _ = personas
    cuerpo = {"detectado_en": hace(1), "origen": "automatico"}
    primera = cliente.post("/salud/caidas", json=cuerpo, headers=auth(adulto)).json()
    segunda = cliente.post("/salud/caidas", json=cuerpo, headers=auth(adulto)).json()
    assert len(bus_falso.de(UBICACION_SOLICITADA)) == 1
    assert segunda["pedido_ubicacion_id"] == primera["pedido_ubicacion_id"]
    assert db.execute("SELECT count(*) FROM health.pedidos_ubicacion").fetchone() == (1,)


def test_si_falla_el_pedido_de_ubicacion_la_caida_igual_se_avisa(cliente, bus_falso, personas):
    adulto, _ = personas
    bus_falso.falla_en.add(UBICACION_SOLICITADA)
    r = cliente.post("/salud/caidas", json={"detectado_en": hace(1), "origen": "automatico"}, headers=auth(adulto))
    assert r.status_code == 201
    assert r.json()["estado"] == "notificado"
    assert len(bus_falso.de(CAIDA_DETECTADA)) == 1
    # el push no salió, pero la app abierta todavía puede responder el pedido
    assert r.json()["pedido_ubicacion_id"]


# --- Auditoría ----------------------------------------------------------------

def test_auditoria_lista_quien_pidio_y_las_caidas_sin_coordenadas(cliente, db, personas):
    adulto, juan = personas
    cliente.post(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(juan, "cuidador"))
    cliente.post("/salud/caidas", json={"detectado_en": hace(1), "origen": "automatico"}, headers=auth(adulto))
    lista = cliente.get(f"/salud/users/{adulto}/ubicacion/pedidos", headers=auth(adulto)).json()
    assert [p["motivo"] for p in lista] == ["caida", "pedido"]  # más reciente primero
    assert lista[1]["solicitado_por"] == juan
    assert "lat" not in json.dumps(lista)


def test_la_base_exige_un_origen_unico_del_pedido(db):
    with pytest.raises(Exception, match="pedidos_ubicacion_origen_check"):
        db.execute("INSERT INTO health.pedidos_ubicacion (user_id) VALUES (gen_random_uuid())")
