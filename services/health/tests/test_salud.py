"""Endpoints de presión y caídas (etapa 6.2), contra PostgreSQL real."""
import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import redis
from fastapi.testclient import TestClient
from psycopg_pool import ConnectionPool

from app.bus import CAIDA_DETECTADA, PREFIJO_STREAM, Bus
from app.main import create_app
from tests.conftest import firmar
from tests.db import TEST_DATABASE_URL
from tests.utiles import es_ilegible


class BusFalso:
    def __init__(self):
        self.publicados = []
        self.falla = False

    def publicar(self, tipo, payload):
        if self.falla:
            raise redis.ConnectionError("bus caído")
        self.publicados.append((tipo, payload))


@pytest.fixture
def pool(db):  # db: base migrada y vacía
    p = ConnectionPool(TEST_DATABASE_URL, min_size=1, max_size=3, open=True)
    yield p
    p.close()


@pytest.fixture
def bus_falso():
    return BusFalso()


@pytest.fixture
def cliente(config, pool, bus_falso):
    return TestClient(create_app(config, pool=pool, bus=bus_falso))


def auth(user_id, rol="adulto_mayor"):
    return {"Authorization": f"Bearer {firmar(sub=user_id, rol=rol)}"}


def hace(minutos):
    return (datetime.now(timezone.utc) - timedelta(minutes=minutos)).isoformat()


# id_origen fijo por defecto: el mismo valor = la misma lectura (reintento)
ID_1 = "11111111-1111-4111-8111-111111111111"


def lectura(id_origen=ID_1, sis=128, dia=82, fc=70, minutos=60):
    return {"id_origen": id_origen, "fuente": "carga_manual", "sistolica": sis, "diastolica": dia,
            "frecuencia_cardiaca": fc, "medido_en": hace(minutos)}


# --- Lecturas -------------------------------------------------------------

def test_lecturas_se_guardan_cifradas_y_se_leen_descifradas(cliente, db):
    uid = str(uuid.uuid4())
    r = cliente.post("/salud/lecturas", json={"lecturas": [lectura(), lectura(str(uuid.uuid4()), 135, 88, None, 30)]}, headers=auth(uid))
    assert r.status_code == 201
    assert r.json() == {"recibidas": 2, "nuevas": 2, "repetidas": 0}

    # En reposo: ningún valor en claro en las columnas cifradas
    for sis, dia in db.execute("SELECT sistolica_enc, diastolica_enc FROM health.vital_readings").fetchall():
        assert es_ilegible(bytes(sis), "128") or es_ilegible(bytes(sis), "135")
        assert es_ilegible(bytes(dia), "82") or es_ilegible(bytes(dia), "88")
    fuente = db.execute("SELECT DISTINCT fuente FROM health.vital_readings").fetchall()
    assert fuente == [("carga_manual",)]

    r = cliente.get(f"/salud/users/{uid}/lecturas", headers=auth(uid))
    assert r.status_code == 200
    cuerpo = r.json()
    assert "cargado a mano" in cuerpo["leyenda"] and "Samsung Health Monitor" in cuerpo["leyenda"]
    assert "no reemplazan la consulta médica" in cuerpo["leyenda"]
    assert [(l["sistolica"], l["diastolica"], l["frecuencia_cardiaca"], l["fuente"]) for l in cuerpo["lecturas"]] == [
        (128, 82, 70, "carga_manual"), (135, 88, None, "carga_manual")]


def pulso(id_origen=None, fc=72, minutos=30):
    return {"id_origen": id_origen or str(uuid.uuid4()), "fuente": "reloj_wear_os", "frecuencia_cardiaca": fc,
            "medido_en": hace(minutos)}


def test_pulso_del_reloj_guarda_null_sql_real_en_la_presion(cliente, db):
    uid = str(uuid.uuid4())
    r = cliente.post("/salud/lecturas", json={"lecturas": [pulso(fc=68)]}, headers=auth(uid))
    assert r.status_code == 201 and r.json()["nuevas"] == 1

    fila = db.execute(
        """SELECT sistolica_enc IS NULL, diastolica_enc IS NULL, frecuencia_cardiaca_enc IS NOT NULL, fuente,
                  octet_length(frecuencia_cardiaca_enc)
             FROM health.vital_readings""").fetchone()
    # NULL de verdad en la presión (no el cifrado de un vacío, que ocuparía bytes)
    assert fila[:4] == (True, True, True, "reloj_wear_os")
    pulso_crudo = db.execute("SELECT frecuencia_cardiaca_enc FROM health.vital_readings").fetchone()[0]
    assert es_ilegible(bytes(pulso_crudo), "68")  # el pulso sí va cifrado

    leidas = cliente.get(f"/salud/users/{uid}/lecturas", headers=auth(uid)).json()["lecturas"]
    assert [(l["sistolica"], l["diastolica"], l["frecuencia_cardiaca"], l["fuente"]) for l in leidas] == [
        (None, None, 68, "reloj_wear_os")]


def test_pulso_del_reloj_es_idempotente_por_id_origen(cliente, db):
    uid, lectura = str(uuid.uuid4()), pulso()
    cliente.post("/salud/lecturas", json={"lecturas": [lectura]}, headers=auth(uid))
    assert cliente.post("/salud/lecturas", json={"lecturas": [lectura]}, headers=auth(uid)).json()["repetidas"] == 1
    assert db.execute("SELECT count(*) FROM health.vital_readings").fetchone()[0] == 1


# --- Presión automática: Galaxy Watch con Samsung Health Monitor (6R.5) --------

UID_SAMSUNG = "b9d6d5bb-1be0-448b-87a4-af8e389a55b8"  # forma del uid de Samsung Health


def samsung(id_origen=UID_SAMSUNG, sis=113, dia=72, fc=86, minutos=20):
    lectura = {"id_origen": id_origen, "fuente": "samsung_health_monitor", "sistolica": sis, "diastolica": dia,
               "medido_en": hace(minutos)}
    if fc is not None:
        lectura["frecuencia_cardiaca"] = fc
    return lectura


def test_presion_de_samsung_se_guarda_cifrada_con_su_fuente(cliente, db):
    uid = str(uuid.uuid4())
    r = cliente.post("/salud/lecturas", json={"lecturas": [samsung(), samsung(str(uuid.uuid4()), 110, 70, None, 21)]},
                     headers=auth(uid))
    assert r.status_code == 201 and r.json()["nuevas"] == 2
    for sis, dia in db.execute("SELECT sistolica_enc, diastolica_enc FROM health.vital_readings").fetchall():
        assert es_ilegible(bytes(sis), "113") or es_ilegible(bytes(sis), "110")
        assert es_ilegible(bytes(dia), "72") or es_ilegible(bytes(dia), "70")
    leidas = cliente.get(f"/salud/users/{uid}/lecturas", headers=auth(uid)).json()["lecturas"]
    assert [(l["sistolica"], l["diastolica"], l["frecuencia_cardiaca"], l["fuente"]) for l in leidas] == [
        (110, 70, None, "samsung_health_monitor"), (113, 72, 86, "samsung_health_monitor")]


def test_presion_de_samsung_es_idempotente_por_su_uid(cliente, db):
    # El motor relee una ventana de 7 días: la misma medición vuelve con el mismo uid
    uid, lectura = str(uuid.uuid4()), samsung()
    cliente.post("/salud/lecturas", json={"lecturas": [lectura]}, headers=auth(uid))
    assert cliente.post("/salud/lecturas", json={"lecturas": [lectura]}, headers=auth(uid)).json()["repetidas"] == 1
    assert db.execute("SELECT count(*) FROM health.vital_readings").fetchone()[0] == 1


@pytest.mark.parametrize("cambio", [
    {"sistolica": None},                     # la presión de Samsung llega completa
    {"diastolica": None},
    {"sistolica": 70, "diastolica": 72},     # incoherente
    {"sistolica": 301},                      # rango técnico (los mismos que la carga manual)
    {"frecuencia_cardiaca": 10},
    {"id_origen": "no-es-un-uuid"},
])
def test_presion_de_samsung_invalida_400(cliente, cambio):
    r = cliente.post("/salud/lecturas", json={"lecturas": [{**samsung(), **cambio}]}, headers=auth(str(uuid.uuid4())))
    assert r.status_code == 400 and r.json()["error"]["code"] == "VALIDATION_ERROR"


# --- Referencia de brazalete (6R.6b): calidad del dato del reloj, no salud ------

def test_referencia_es_la_mediana_de_30_dias_de_las_lecturas_con_brazalete(cliente):
    uid = str(uuid.uuid4())
    lote = [lectura(str(uuid.uuid4()), s, d, None, m) for s, d, m in [(120, 80, 60), (130, 84, 120), (126, 90, 180)]]
    # Las del reloj (sin brazalete) no cuentan, aunque sean muchas
    lote += [samsung(str(uuid.uuid4()), 160, 100, None, 30 + i) for i in range(5)]
    # Una de hace más de 30 días tampoco
    lote.append(lectura(str(uuid.uuid4()), 200, 120, None, 31 * 24 * 60))
    cliente.post("/salud/lecturas", json={"lecturas": lote}, headers=auth(uid))
    r = cliente.get(f"/salud/users/{uid}/referencia-presion", headers=auth(uid))
    assert r.status_code == 200
    assert {k: r.json()[k] for k in ("sistolica", "diastolica", "lecturas")} == {"sistolica": 126, "diastolica": 84, "lecturas": 3}


def test_sin_3_lecturas_con_brazalete_no_hay_referencia(cliente):
    uid = str(uuid.uuid4())
    cliente.post("/salud/lecturas", json={"lecturas": [lectura(str(uuid.uuid4()), 120, 80, None, 60), samsung()]}, headers=auth(uid))
    cuerpo = cliente.get(f"/salud/users/{uid}/referencia-presion", headers=auth(uid)).json()
    assert (cuerpo["sistolica"], cuerpo["diastolica"], cuerpo["lecturas"]) == (None, None, 1)


def test_referencia_sin_token_401(cliente):
    assert cliente.get(f"/salud/users/{uuid.uuid4()}/referencia-presion").status_code == 401


def test_lecturas_son_idempotentes(cliente, db):
    # El reintento de la cola offline reenvía el MISMO id_origen: no se duplica
    uid = str(uuid.uuid4())
    lote = {"lecturas": [lectura()]}
    cliente.post("/salud/lecturas", json=lote, headers=auth(uid))
    r = cliente.post("/salud/lecturas", json=lote, headers=auth(uid))
    assert r.json() == {"recibidas": 1, "nuevas": 0, "repetidas": 1}
    assert db.execute("SELECT count(*) FROM health.vital_readings").fetchone()[0] == 1


def test_lecturas_aisladas_por_usuario(cliente):
    a, b = str(uuid.uuid4()), str(uuid.uuid4())
    cliente.post("/salud/lecturas", json={"lecturas": [lectura()]}, headers=auth(a))
    assert cliente.get(f"/salud/users/{b}/lecturas", headers=auth(b)).json()["lecturas"] == []
    # El mismo id_origen en otra cuenta es otra fila
    assert cliente.post("/salud/lecturas", json={"lecturas": [lectura()]}, headers=auth(b)).json()["nuevas"] == 1


def test_solo_el_adulto_mayor_registra_lecturas(cliente):
    r = cliente.post("/salud/lecturas", json={"lecturas": [lectura()]}, headers=auth(str(uuid.uuid4()), "cuidador"))
    assert r.status_code == 403


def test_sin_token_401(cliente):
    assert cliente.post("/salud/lecturas", json={"lecturas": [lectura()]}).status_code == 401
    assert cliente.get(f"/salud/users/{uuid.uuid4()}/lecturas").status_code == 401


@pytest.mark.parametrize("cambio", [
    {"sistolica": 20},                      # fuera de rango técnico
    {"sistolica": 80, "diastolica": 90},     # incoherente
    {"medido_en": "2026-10-15T10:00:00"},    # sin zona horaria
    {"medido_en": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()},  # futuro
    {"medido_en": "2025-06-01T10:00:00Z"},   # fuera de las particiones
    {"extra": 1},                            # campo no previsto
    {"id_origen": "hc-1"},                   # id_origen no es un UUID
    {"fuente": "health_connect_samsung"},    # histórico: ningún cliente lo escribe
    {"fuente": None},                        # la procedencia es obligatoria
    {"sistolica": None},                     # la carga manual exige la presión completa
    {"fuente": "reloj_wear_os"},             # el reloj no envía presión (regla 7.5)
    {"fuente": "reloj_wear_os", "sistolica": None, "diastolica": None, "frecuencia_cardiaca": None},  # sin pulso
    {"fuente": "reloj_wear_os", "sistolica": None, "diastolica": None, "frecuencia_cardiaca": 300},   # rango técnico
])
def test_lecturas_invalidas_400_sin_eco_de_valores(cliente, cambio):
    l = {**lectura(), **cambio}
    r = cliente.post("/salud/lecturas", json={"lecturas": [l]}, headers=auth(str(uuid.uuid4())))
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"
    for detalle in r.json()["error"]["details"]:
        assert set(detalle) == {"campo", "mensaje"}  # nunca el valor recibido


def test_lote_vacio_o_enorme_400(cliente):
    h = auth(str(uuid.uuid4()))
    assert cliente.post("/salud/lecturas", json={"lecturas": []}, headers=h).status_code == 400
    lote = [lectura(str(uuid.uuid4())) for i in range(501)]
    assert cliente.post("/salud/lecturas", json={"lecturas": lote}, headers=h).status_code == 400


def test_rango_de_consulta_invalido_400(cliente):
    uid = str(uuid.uuid4())
    r = cliente.get(f"/salud/users/{uid}/lecturas", params={"desde": "2026-01-01T00:00:00Z", "hasta": "2026-10-01T00:00:00Z"}, headers=auth(uid))
    assert r.status_code == 400
    assert cliente.get("/salud/users/no-es-uuid/lecturas", headers=auth(uid)).status_code == 400


# --- Caídas ---------------------------------------------------------------

def test_caida_registra_alerta_publica_y_queda_notificada(cliente, db, bus_falso):
    uid = str(uuid.uuid4())
    cuando = hace(2)
    r = cliente.post("/salud/caidas", json={"detectado_en": cuando, "ubicacion": {"lat": -34.6037, "lon": -58.3816}}, headers=auth(uid))
    assert r.status_code == 201
    assert r.json()["estado"] == "notificado"

    # Evento con datos mínimos: sin ubicación
    assert len(bus_falso.publicados) == 1
    tipo, payload = bus_falso.publicados[0]
    assert tipo == CAIDA_DETECTADA
    assert set(payload) == {"user_id", "fall_event_id", "origen", "detectado_en"}
    assert payload["user_id"] == uid and payload["origen"] == "boton_ayuda"

    origen, estado, ubic = db.execute("SELECT origen, estado, ubicacion_enc FROM health.fall_events").fetchone()
    assert (origen, estado) == ("boton_ayuda", "notificado")
    assert es_ilegible(bytes(ubic), json.dumps([-34.6037, -58.3816]))  # ubicación cifrada en reposo
    alerta = db.execute("SELECT tipo, nivel_riesgo, notificado FROM health.health_alerts").fetchall()
    assert alerta == [("caida", "alto", True)]

    caidas = cliente.get(f"/salud/users/{uid}/caidas", headers=auth(uid)).json()
    assert caidas[0]["ubicacion"] == {"lat": -34.6037, "lon": -58.3816}


def test_caida_es_idempotente_por_instante(cliente, db, bus_falso):
    uid = str(uuid.uuid4())
    cuerpo = {"detectado_en": hace(1)}
    assert cliente.post("/salud/caidas", json=cuerpo, headers=auth(uid)).status_code == 201
    r = cliente.post("/salud/caidas", json=cuerpo, headers=auth(uid))
    assert r.status_code == 200 and r.json()["estado"] == "notificado"
    assert db.execute("SELECT count(*) FROM health.fall_events").fetchone()[0] == 1
    assert db.execute("SELECT count(*) FROM health.health_alerts").fetchone()[0] == 1
    assert [t for t, _ in bus_falso.publicados].count(CAIDA_DETECTADA) == 1  # el reintento no avisa dos veces


def test_si_el_bus_falla_la_caida_queda_y_el_reintento_avisa(cliente, db, bus_falso):
    uid = str(uuid.uuid4())
    cuerpo = {"detectado_en": hace(1)}
    bus_falso.falla = True
    r = cliente.post("/salud/caidas", json=cuerpo, headers=auth(uid))
    assert r.status_code == 503
    assert r.json()["error"]["code"] == "SERVICE_UNAVAILABLE"
    assert db.execute("SELECT estado FROM health.fall_events").fetchone() == ("detectado",)
    assert db.execute("SELECT notificado FROM health.health_alerts").fetchone() == (False,)

    bus_falso.falla = False
    r = cliente.post("/salud/caidas", json=cuerpo, headers=auth(uid))
    assert r.status_code == 200 and r.json()["estado"] == "notificado"
    assert [t for t, _ in bus_falso.publicados].count(CAIDA_DETECTADA) == 1
    assert db.execute("SELECT notificado FROM health.health_alerts").fetchone() == (True,)


def test_resolver_caida_y_aislamiento(cliente, db):
    uid, otro = str(uuid.uuid4()), str(uuid.uuid4())
    caida_id = cliente.post("/salud/caidas", json={"detectado_en": hace(1)}, headers=auth(uid)).json()["id"]

    # Con el user_id de otra persona en la ruta, la caída no existe
    assert cliente.post(f"/salud/users/{otro}/caidas/{caida_id}/resolver", headers=auth(otro)).status_code == 404
    assert cliente.get(f"/salud/users/{otro}/caidas", headers=auth(otro)).json() == []

    r = cliente.post(f"/salud/users/{uid}/caidas/{caida_id}/resolver", headers=auth(str(uuid.uuid4()), "cuidador"))
    assert r.status_code == 200 and r.json()["estado"] == "resuelto"
    assert db.execute("SELECT estado FROM health.fall_events").fetchone() == ("resuelto",)


def test_caida_invalida_400(cliente):
    h = auth(str(uuid.uuid4()))
    assert cliente.post("/salud/caidas", json={"detectado_en": "2026-10-15T10:00:00"}, headers=h).status_code == 400
    assert cliente.post("/salud/caidas", json={"detectado_en": hace(1), "ubicacion": {"lat": 100, "lon": 0}}, headers=h).status_code == 400
    assert cliente.post("/salud/caidas", json={"detectado_en": hace(1)}, headers=auth(str(uuid.uuid4()), "cuidador")).status_code == 403


def test_alertas_listadas(cliente):
    uid = str(uuid.uuid4())
    cliente.post("/salud/caidas", json={"detectado_en": hace(1)}, headers=auth(uid))
    alertas = cliente.get(f"/salud/users/{uid}/alertas", headers=auth(uid)).json()
    assert len(alertas) == 1
    assert alertas[0]["tipo"] == "caida" and alertas[0]["nivel_riesgo"] == "alto" and alertas[0]["notificado"] is True


def test_caida_publica_en_el_stream_real(config, pool):
    """Con Redis real: el evento queda en el stream que consume notifications."""
    cliente_redis = redis.Redis.from_url(config.redis_url)
    try:
        cliente_redis.ping()
    except redis.ConnectionError:
        pytest.skip("Redis no disponible")
    stream = PREFIJO_STREAM + CAIDA_DETECTADA
    ultimo = cliente_redis.xrevrange(stream, count=1)
    desde = ultimo[0][0] if ultimo else b"0"

    uid = str(uuid.uuid4())
    c = TestClient(create_app(config, pool=pool, bus=Bus(cliente_redis)))
    assert c.post("/salud/caidas", json={"detectado_en": hace(1)}, headers=auth(uid)).status_code == 201

    nuevos = [json.loads(campos[b"data"]) for _id, campos in cliente_redis.xrange(stream, min=desde) if _id != desde]
    assert any(s["payload"]["user_id"] == uid and s["source"] == "health" for s in nuevos)
    cliente_redis.close()
