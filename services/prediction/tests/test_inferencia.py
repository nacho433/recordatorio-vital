"""Inferencia y alerta proactiva (7.4), contra PostgreSQL real y dobles de
reminders y del bus."""
import io
import json
import uuid
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
import redis
from fastapi.testclient import TestClient
from psycopg_pool import ConnectionPool

from app import inferencia
from app.bus import RIESGO_ADHERENCIA
from app.clientes import ClienteReminders
from app.config import Config
from app.main import create_app
from app.ml.entrenar import entrenar, guardar_modelo, registrar
from app.variables import Toma
from tests.conftest import SECRETO
from tests.db import TEST_DATABASE_URL

ZONA = ZoneInfo("America/Argentina/Buenos_Aires")
NOCHE = datetime(2026, 10, 21, 21, 0, tzinfo=ZONA)  # miércoles, 21:00


@pytest.fixture(scope="module")
def entrenado():
    return entrenar(por_perfil=10)


@pytest.fixture
def modelo(db, entrenado, tmp_path):
    guardar_modelo(entrenado, tmp_path)
    registrar(db, entrenado)
    m = inferencia.cargar_modelo_vigente(db, tmp_path)
    assert m is not None and m["version"] == "v1"
    return m


def historial(omitidas: int, dias: int = 7, objetivo: datetime = NOCHE, demora_min: int = 3):
    """Una toma diaria a la misma hora los días previos; las primeras `omitidas` sin confirmar."""
    tomas = []
    for d in range(dias, 0, -1):
        prog = objetivo - timedelta(days=d)
        confirmada = (dias - d) >= omitidas
        tomas.append(Toma(prog, prog + timedelta(minutes=demora_min) if confirmada else None))
    return tomas


class ClienteFalso:
    def __init__(self, proximas, historiales):
        self.proximas, self.historiales = proximas, historiales

    def tomas_proximas(self, desde_min=30, hasta_min=90):
        return self.proximas

    def tomas_resueltas(self, user_id, dias=7):
        return ZONA, self.historiales.get(user_id, [])


class BusFalso:
    def __init__(self):
        self.publicados, self.falla = [], False

    def publicar(self, tipo, payload):
        if self.falla:
            raise redis.ConnectionError("bus caído")
        self.publicados.append((tipo, payload))


def proxima(uid, objetivo=NOCHE, medicamento="Enalapril"):
    return {"instance_id": str(uuid.uuid4()), "user_id": uid, "programado_para": objetivo, "medicamento": medicamento}


def filas(db, tabla):
    return db.execute(f"SELECT count(*) FROM prediction.{tabla}").fetchone()[0]


def test_sin_modelo_no_hace_nada(db):
    uid = str(uuid.uuid4())
    res = inferencia.ciclo(db, ClienteFalso([proxima(uid)], {uid: historial(7)}), BusFalso(), None)
    assert res == {"evaluadas": 0, "sin_historia": 0, "predicciones": 0, "alertas": 0}


def test_modelo_registrado_sin_archivo_no_carga(db, entrenado, tmp_path):
    registrar(db, entrenado)
    assert inferencia.cargar_modelo_vigente(db, tmp_path / "vacia") is None


def test_sin_historia_en_la_franja_no_hay_prediccion(db, modelo):
    uid = str(uuid.uuid4())
    # historia solo de mañana: para la toma de la noche no hay base
    manana = [Toma(t.programado_para.replace(hour=9), t.confirmado_en) for t in historial(0)]
    res = inferencia.ciclo(db, ClienteFalso([proxima(uid)], {uid: manana}), BusFalso(), modelo)
    assert res["sin_historia"] == 1 and res["predicciones"] == 0
    assert filas(db, "risk_predictions") == 0


def test_mas_olvidos_recientes_dan_mas_riesgo(modelo):
    alto = inferencia.puntuar(modelo, {"adherencia_7d": 0.0, "demora_promedio_min": 60.0, "dia_semana": 6, "franja_horaria": "noche"})
    bajo = inferencia.puntuar(modelo, {"adherencia_7d": 1.0, "demora_promedio_min": 2.0, "dia_semana": 2, "franja_horaria": "manana"})
    assert 0 <= bajo < alto <= 1


def test_riesgo_sobre_el_corte_avisa_una_sola_vez(db, modelo):
    uid = str(uuid.uuid4())
    modelo = {**modelo, "umbral": 0.0}  # cualquier riesgo dispara: se prueba el flujo
    bus = BusFalso()
    toma = proxima(uid)
    cliente = ClienteFalso([toma], {uid: historial(5)})

    res = inferencia.ciclo(db, cliente, bus, modelo)
    assert res == {"evaluadas": 1, "sin_historia": 0, "predicciones": 1, "alertas": 1}
    tipo, payload = bus.publicados[0]
    assert tipo == RIESGO_ADHERENCIA
    assert payload == {"instance_id": toma["instance_id"], "user_id": uid, "objetivo_en": "2026-10-22T00:00:00.000Z", "medicamento": "Enalapril"}

    score, version, avisada = db.execute("SELECT score_riesgo, version_modelo, alerta_disparada FROM prediction.risk_predictions").fetchone()
    assert 0 <= float(score) <= 1 and version == "v1" and avisada is True
    # las variables que produjeron la predicción quedan registradas
    adh, dia, franja = db.execute("SELECT adherencia_7d, dia_semana, franja_horaria FROM prediction.adherence_features").fetchone()
    assert (round(float(adh), 4), dia, franja) == (round(2 / 7, 4), 3, "noche")

    # el ciclo siguiente no duplica ni la predicción ni el aviso
    assert inferencia.ciclo(db, cliente, bus, modelo)["alertas"] == 0
    assert len(bus.publicados) == 1 and filas(db, "risk_predictions") == 1


def test_riesgo_bajo_el_corte_se_guarda_sin_avisar(db, modelo):
    uid = str(uuid.uuid4())
    modelo = {**modelo, "umbral": 1.01}
    bus = BusFalso()
    res = inferencia.ciclo(db, ClienteFalso([proxima(uid)], {uid: historial(0)}), bus, modelo)
    assert res["predicciones"] == 1 and res["alertas"] == 0 and bus.publicados == []
    assert db.execute("SELECT alerta_disparada FROM prediction.risk_predictions").fetchone() == (False,)


def test_si_el_bus_falla_el_ciclo_siguiente_reintenta(db, modelo):
    uid = str(uuid.uuid4())
    modelo = {**modelo, "umbral": 0.0}
    bus = BusFalso()
    bus.falla = True
    cliente = ClienteFalso([proxima(uid)], {uid: historial(6)})
    assert inferencia.ciclo(db, cliente, bus, modelo)["alertas"] == 0
    assert db.execute("SELECT alerta_disparada FROM prediction.risk_predictions").fetchone() == (False,)
    bus.falla = False
    assert inferencia.ciclo(db, cliente, bus, modelo)["alertas"] == 1
    assert len(bus.publicados) == 1


def test_una_toma_con_problemas_no_corta_el_ciclo(db, modelo):
    a, b = str(uuid.uuid4()), str(uuid.uuid4())
    fuera = datetime(2028, 3, 1, 21, tzinfo=ZONA)  # fuera de las particiones
    cliente = ClienteFalso([proxima(a, fuera), proxima(b)], {a: historial(3, objetivo=fuera), b: historial(3)})
    res = inferencia.ciclo(db, cliente, BusFalso(), {**modelo, "umbral": 1.01})
    assert res["evaluadas"] == 2 and res["predicciones"] == 1


def test_al_resolverse_una_toma_recalcula_las_variables_de_esa_franja(db):
    uid = str(uuid.uuid4())
    cliente = ClienteFalso([], {uid: historial(2)})
    sobre = {"type": "reminders.toma_omitida", "payload": {"user_id": uid, "programado_para": "2026-10-21T00:00:00.000Z"}}
    inferencia.al_resolverse_una_toma(db, cliente, sobre)
    adh, franja, ventana = db.execute(
        "SELECT adherencia_7d, franja_horaria, ventana_inicio FROM prediction.adherence_features").fetchone()
    assert franja == "noche"
    assert ventana == datetime(2026, 10, 15, 0, 0, tzinfo=timezone.utc)  # 7 días antes de la próxima toma de la franja
    assert 0 <= float(adh) <= 1


def test_cliente_reminders_usa_el_token_interno_y_convierte_los_datos():
    pedidos = []

    def abrir(pedido, timeout):
        pedidos.append(pedido)
        if "tomas-resueltas" in pedido.full_url:
            cuerpo = {"zona_horaria": "America/Argentina/Buenos_Aires", "tomas": [
                {"programado_para": "2026-10-20T11:00:00.000Z", "estado": "confirmado", "confirmado_en": "2026-10-20T11:05:00.000Z"},
                {"programado_para": "2026-10-20T23:00:00.000Z", "estado": "omitido", "confirmado_en": None}]}
        else:
            cuerpo = [{"instance_id": "i1", "user_id": "u1", "programado_para": "2026-10-21T00:00:00.000Z", "medicamento": "Enalapril"}]
        return io.BytesIO(json.dumps(cuerpo).encode())

    c = ClienteReminders("http://reminders:3002/", "secreto-interno", abrir=abrir)
    zona, tomas = c.tomas_resueltas("u1", 7)
    assert zona == ZONA
    assert [t.confirmada for t in tomas] == [True, False]
    assert c.tomas_proximas(30, 90)[0]["programado_para"] == datetime(2026, 10, 21, tzinfo=timezone.utc)
    assert pedidos[0].full_url == "http://reminders:3002/internal/users/u1/tomas-resueltas?dias=7"
    assert pedidos[1].full_url == "http://reminders:3002/internal/tomas-proximas?desde_min=30&hasta_min=90"
    assert all(p.get_header("X-internal-token") == "secreto-interno" for p in pedidos)


def test_ciclo_a_demanda_solo_con_token_interno(db, modelo, entrenado, tmp_path):
    uid = str(uuid.uuid4())
    pool = ConnectionPool(TEST_DATABASE_URL, min_size=1, max_size=2, kwargs={"autocommit": True}, open=True)
    try:
        config = Config(jwt_secret=SECRETO, internal_token="token-interno", modelos_dir=str(tmp_path))
        app = create_app(config, pool=pool, bus=BusFalso(), cliente=ClienteFalso([proxima(uid)], {uid: historial(2)}),
                         iniciar_tareas=False)
        c = TestClient(app)
        assert c.post("/internal/ciclo").status_code == 403
        assert c.post("/internal/ciclo", headers={"X-Internal-Token": "otro"}).status_code == 403
        r = c.post("/internal/ciclo", headers={"X-Internal-Token": "token-interno"})
        assert r.status_code == 200 and r.json()["predicciones"] == 1
    finally:
        pool.close()
