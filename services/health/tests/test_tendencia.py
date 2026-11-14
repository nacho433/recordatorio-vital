"""Tendencia de presión (7.5): solo alertan los cambios sostenidos, en las dos
direcciones; el evento no lleva valores; no se repite en 7 días."""
import random
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import redis
from fastapi.testclient import TestClient
from psycopg_pool import ConnectionPool

from app import trabajos
from app.bus import TENDENCIA_PA_RIESGO
from app.datos import repos
from app.main import create_app
from app.seguridad.cifrado import Cifrador
from app.tendencia import Lectura, analizar, nivel_de, serie_continua, theil_sen
from tests.db import TEST_DATABASE_URL

AHORA = datetime(2026, 10, 20, 12, 0, tzinfo=timezone.utc)


def serie(cambio_sis=0.0, cambio_dia=0.0, dias=35, por_dia=1, semilla=1, ruido=4.0, pico=None):
    """Lecturas diarias alrededor de 125/80 con ruido; los últimos 7 días se
    desplazan `cambio_*` mmHg. `pico`: (días_atrás, +mmHg) en una sola lectura."""
    rng = random.Random(semilla)
    lecturas = []
    for d in range(dias, 0, -1):
        for k in range(por_dia):
            t = AHORA - timedelta(days=d) + timedelta(hours=2 + 6 * k)
            reciente = t >= AHORA - timedelta(days=7)
            sis = 125 + rng.gauss(0, ruido) + (cambio_sis if reciente else 0)
            dia = 80 + rng.gauss(0, ruido * 0.6) + (cambio_dia if reciente else 0)
            if pico and d == pico[0] and k == 0:
                sis += pico[1]
            lecturas.append(Lectura(t, round(sis), round(dia)))
    return lecturas


# --- Análisis (series simuladas) -----------------------------------------------

def test_serie_estable_no_alerta():
    for semilla in range(1, 21):
        assert analizar(serie(semilla=semilla), AHORA) is None, semilla


def test_subida_sostenida_alerta():
    t = analizar(serie(cambio_sis=20), AHORA)
    assert t is not None and t.direccion == "subida" and t.serie == "sistolica" and t.nivel == "alto"
    assert (t.ventana_inicio, t.ventana_fin) == (AHORA - timedelta(days=7), AHORA)


def test_bajada_sostenida_tambien_alerta():
    # en adultos mayores la hipotensión sostenida también es relevante
    t = analizar(serie(cambio_sis=-18, cambio_dia=-10), AHORA)
    assert t is not None and t.direccion == "bajada" and t.nivel in ("medio", "alto")


def test_un_pico_aislado_no_alerta():
    assert analizar(serie(pico=(3, 45)), AHORA) is None


# --- Serie de una sola fuente (6R.5, D2) ----------------------------------------

def con_fuente(lecturas, fuente, desde=None):
    """Cambia la fuente de las lecturas a partir de `desde` (todas si es None)."""
    return [Lectura(l.medido_en, l.sistolica, l.diastolica, fuente if desde is None or l.medido_en >= desde else l.fuente)
            for l in lecturas]


def test_serie_continua_es_la_de_la_fuente_mas_reciente():
    t = [AHORA - timedelta(days=d) for d in (5, 4, 3, 2, 1)]
    lecturas = [Lectura(t[0], 120, 80, "carga_manual"), Lectura(t[1], 121, 80, "samsung_health_monitor"),
                Lectura(t[2], 122, 80, "carga_manual"), Lectura(t[4], 124, 80, "carga_manual"),
                Lectura(t[3], 123, 80, "carga_manual")]  # desordenadas a propósito
    assert [l.medido_en for l in serie_continua(lecturas)] == [t[2], t[3], t[4]]
    assert serie_continua([]) == []


def test_un_cambio_de_fuente_no_genera_una_tendencia_falsa():
    # 4 semanas cargadas a mano y la última con el reloj, 20 mmHg más arriba: es el
    # cambio de método, no de la persona. Sin base de la misma fuente, no hay alerta.
    cambio = AHORA - timedelta(days=7)
    assert analizar(con_fuente(serie(cambio_sis=20), "samsung_health_monitor", desde=cambio), AHORA) is None


def test_la_presion_del_reloj_nunca_dispara_la_tendencia():
    # C1: sin brazalete, "registro sí, evaluación no" (Consenso Argentino de HTA 2025).
    # Una subida sostenida que con tensiómetro alertaría, con el reloj no alerta.
    assert analizar(serie(cambio_sis=20), AHORA) is not None  # control: con brazalete sí
    assert analizar(con_fuente(serie(cambio_sis=20), "samsung_health_monitor"), AHORA) is None
    assert analizar(con_fuente(serie(cambio_sis=20), "health_connect_samsung"), AHORA) is None  # histórico, también reloj


def test_las_lecturas_del_reloj_no_cortan_la_serie_del_tensiometro():
    # Se descartan antes de armar la serie continua: si el reloj midió en el medio,
    # la serie de brazalete sigue entera y su subida se detecta
    manual = serie(cambio_sis=20)
    reloj = [Lectura(AHORA - timedelta(hours=h), 150, 95, "samsung_health_monitor") for h in (1, 30, 60)]
    t = analizar(manual + reloj, AHORA)
    assert t is not None and t.direccion == "subida"
    # y una serie de brazalete estable no se vuelve "tendencia" por lecturas del reloj
    assert analizar(serie(semilla=4) + reloj, AHORA) is None


def test_la_serie_continua_tambien_separa_las_dos_fuentes_con_brazalete():
    # D2 entre fuentes con brazalete: tensiómetro cargado a mano y, a futuro, el
    # Bluetooth estándar. Un cambio de equipo no es una tendencia.
    cambio = AHORA - timedelta(days=7)
    assert analizar(con_fuente(serie(cambio_sis=20), "ble_estandar", desde=cambio), AHORA) is None
    t = analizar(con_fuente(serie(cambio_sis=20), "ble_estandar"), AHORA)
    assert t is not None and t.direccion == "subida"


def test_dos_dias_altos_de_siete_no_son_sostenidos():
    lecturas = serie()
    recientes = [i for i, l in enumerate(lecturas) if l.medido_en >= AHORA - timedelta(days=7)]
    for i in recientes[:2]:
        lecturas[i] = Lectura(lecturas[i].medido_en, lecturas[i].sistolica + 30, lecturas[i].diastolica)
    assert analizar(lecturas, AHORA) is None


def test_con_pocos_datos_no_hay_analisis():
    assert analizar(serie(cambio_sis=30, dias=10), AHORA) is None  # base con menos de 8 lecturas
    pocas_recientes = [l for l in serie(cambio_sis=30) if l.medido_en < AHORA - timedelta(days=4)]
    assert analizar(pocas_recientes, AHORA) is None  # 3 lecturas recientes


def test_cambios_mas_grandes_dan_niveles_mas_altos():
    orden = {"bajo": 1, "medio": 2, "alto": 3}
    niveles = []
    for cambio in (8, 12, 25):
        t = analizar(serie(cambio_sis=cambio, por_dia=2, semilla=4), AHORA)
        niveles.append(orden[t.nivel] if t else 0)
    assert niveles == sorted(niveles) and niveles[-1] == 3


def test_cortes_de_nivel_en_unidades_de_la_propia_variabilidad():
    assert [nivel_de(z) for z in (1.49, 1.5, 1.99, 2.0, 2.99, 3.0, -1.6, -3.2)] == [
        None, "bajo", "bajo", "medio", "medio", "alto", "bajo", "alto"]


def test_theil_sen_es_robusta_a_un_valor_atipico():
    puntos = [(x, 2 * x) for x in range(10)] + [(10, 500)]
    assert theil_sen(puntos) == pytest.approx(2.0)


# --- Job (PostgreSQL real, lecturas cifradas) -----------------------------------

class BusFalso:
    def __init__(self):
        self.publicados, self.falla = [], False

    def publicar(self, tipo, payload):
        if self.falla:
            raise redis.ConnectionError("bus caído")
        self.publicados.append((tipo, payload))


@pytest.fixture
def cif():
    return Cifrador({1: b"k" * 32}, 1)


def cargar(db, cif, uid, lecturas):
    filas = [{
        "id_origen": f"lectura-{i}",
        "fuente": l.fuente,
        "sistolica_enc": cif.cifrar_numero(l.sistolica, columna="sistolica_enc", user_id=uid),
        "diastolica_enc": cif.cifrar_numero(l.diastolica, columna="diastolica_enc", user_id=uid),
        "frecuencia_cardiaca_enc": None,
        "medido_en": l.medido_en,
    } for i, l in enumerate(lecturas)]
    repos.insertar_lecturas(db, uid, filas)


def test_job_registra_la_alerta_y_publica_sin_valores(db, cif):
    sube, estable = str(uuid.uuid4()), str(uuid.uuid4())
    cargar(db, cif, sube, serie(cambio_sis=20))
    cargar(db, cif, estable, serie(semilla=2))
    bus = BusFalso()

    res = trabajos.ciclo_tendencia(db, cif, bus, AHORA)
    assert res == {"personas": 2, "alertas": 1, "reintentos": 0}

    tipo, payload = bus.publicados[0]
    assert tipo == TENDENCIA_PA_RIESGO
    assert set(payload) == {"user_id", "nivel_riesgo", "ventana_inicio", "ventana_fin"}  # nunca valores
    assert payload["user_id"] == sube and payload["nivel_riesgo"] == "alto"
    assert payload["ventana_inicio"] == "2026-10-13T12:00:00.000Z" and payload["ventana_fin"] == "2026-10-20T12:00:00.000Z"

    filas = db.execute("SELECT user_id::text, tipo, nivel_riesgo, notificado FROM health.health_alerts").fetchall()
    assert filas == [(sube, "tendencia_pa", "alto", True)]


def test_las_lecturas_de_solo_pulso_no_entran_en_la_tendencia(db, cif):
    uid = str(uuid.uuid4())
    cargar(db, cif, uid, serie(semilla=3))
    # muchas lecturas de solo pulso (reloj) en la última semana: no son presión
    repos.insertar_lecturas(db, uid, [{
        "id_origen": f"pulso-{i}", "fuente": "reloj_wear_os", "sistolica_enc": None, "diastolica_enc": None,
        "frecuencia_cardiaca_enc": cif.cifrar_numero(120, columna="frecuencia_cardiaca_enc", user_id=uid),
        "medido_en": AHORA - timedelta(hours=i + 1),
    } for i in range(30)])
    lecturas = trabajos.lecturas_descifradas(db, cif, uid, AHORA - timedelta(days=60), AHORA)
    assert len(lecturas) == len(serie(semilla=3))  # solo las de presión
    res = trabajos.ciclo_tendencia(db, cif, BusFalso(), AHORA)
    assert res["alertas"] == 0  # la serie de presión es estable: el pulso no la altera


def test_el_job_no_alerta_con_lecturas_del_reloj(db, cif):
    # De punta a punta (C1): una subida sostenida medida con el reloj no genera
    # health_alerts ni publica nada
    uid = str(uuid.uuid4())
    bus = BusFalso()
    cargar(db, cif, uid, con_fuente(serie(cambio_sis=25), "samsung_health_monitor"))
    assert trabajos.ciclo_tendencia(db, cif, bus, AHORA)["alertas"] == 0
    assert bus.publicados == []
    assert db.execute("SELECT count(*) FROM health.health_alerts").fetchone()[0] == 0


def test_el_job_no_alerta_por_un_cambio_de_fuente(db, cif):
    # Mismo caso que el análisis, pero de punta a punta: la fuente sale de la base
    uid = str(uuid.uuid4())
    cargar(db, cif, uid, con_fuente(serie(cambio_sis=20), "samsung_health_monitor", desde=AHORA - timedelta(days=7)))
    assert {l.fuente for l in trabajos.lecturas_descifradas(db, cif, uid, AHORA - timedelta(days=60), AHORA)} == {
        "carga_manual", "samsung_health_monitor"}
    assert trabajos.ciclo_tendencia(db, cif, BusFalso(), AHORA)["alertas"] == 0


def test_no_se_repite_dentro_de_7_dias(db, cif):
    uid = str(uuid.uuid4())
    cargar(db, cif, uid, serie(cambio_sis=20))
    bus = BusFalso()
    trabajos.ciclo_tendencia(db, cif, bus, AHORA)
    assert trabajos.ciclo_tendencia(db, cif, bus, AHORA + timedelta(days=1))["alertas"] == 0
    assert len(bus.publicados) == 1
    assert db.execute("SELECT count(*) FROM health.health_alerts").fetchone()[0] == 1


def test_si_el_bus_falla_el_job_siguiente_reintenta(db, cif):
    uid = str(uuid.uuid4())
    cargar(db, cif, uid, serie(cambio_sis=-20, cambio_dia=-12))
    bus = BusFalso()
    bus.falla = True
    assert trabajos.ciclo_tendencia(db, cif, bus, AHORA)["alertas"] == 0
    assert db.execute("SELECT notificado FROM health.health_alerts").fetchone() == (False,)
    bus.falla = False
    assert trabajos.ciclo_tendencia(db, cif, bus, AHORA + timedelta(hours=1))["reintentos"] == 1
    assert db.execute("SELECT notificado FROM health.health_alerts").fetchone() == (True,)
    assert len(bus.publicados) == 1


def test_job_a_demanda_solo_con_token_interno(db, cif, config):
    uid = str(uuid.uuid4())
    cargar(db, cif, uid, serie(cambio_sis=20))
    pool = ConnectionPool(TEST_DATABASE_URL, min_size=1, max_size=2, kwargs={"autocommit": True}, open=True)
    try:
        config.internal_token = "token-interno"
        app = create_app(config, pool=pool, bus=BusFalso(), cifrador=cif, iniciar_tareas=False, ahora=lambda: AHORA)
        c = TestClient(app)
        assert c.post("/internal/tendencia").status_code == 403
        r = c.post("/internal/tendencia", headers={"X-Internal-Token": "token-interno"})
        assert r.status_code == 200 and r.json()["alertas"] == 1
    finally:
        pool.close()
