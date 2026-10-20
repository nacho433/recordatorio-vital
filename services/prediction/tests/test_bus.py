"""Bus en Python con la misma semántica que el bus Node (packages/shared/src/bus.js)."""
import json
import re
import uuid

import pytest

from app.bus import PREFIJO_DESCARTE, PREFIJO_STREAM, RIESGO_ADHERENCIA, TOMA_CONFIRMADA, TOMA_OMITIDA, Bus, Consumidor


@pytest.fixture
def tipo(cliente_redis):
    """Un tipo de evento propio por test, para no mezclar streams."""
    t = f"test.evento_{uuid.uuid4().hex[:8]}"
    yield t
    cliente_redis.delete(PREFIJO_STREAM + t, PREFIJO_DESCARTE + t)


def sobre_como_node(tipo, payload, id_=None):
    """Mensaje tal como lo escribe el bus Node: campo 'data' con el sobre en JSON."""
    return {"data": json.dumps({"id": id_ or str(uuid.uuid4()), "type": tipo, "occurredAt": "2026-10-20T12:00:00.000Z",
                                "source": "reminders", "payload": payload})}


def consumidor(cliente_redis, tipo, handler, **extra):
    return Consumidor(cliente_redis, f"grupo-{uuid.uuid4().hex[:6]}", [tipo], handler, bloqueo_ms=50, **extra)


def test_publica_con_el_sobre_del_bus_node(cliente_redis, tipo):
    sobre = Bus(cliente_redis).publicar(tipo, {"user_id": "u1"})
    [(_id, campos)] = cliente_redis.xrange(PREFIJO_STREAM + tipo)
    leido = json.loads(campos[b"data"])
    assert leido == sobre
    assert set(leido) == {"id", "type", "occurredAt", "source", "payload"}
    assert leido["source"] == "prediction"
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z", leido["occurredAt"])


def test_consume_un_evento_publicado_por_node_y_hace_ack(cliente_redis, tipo):
    recibidos = []
    c = consumidor(cliente_redis, tipo, recibidos.append)
    c.procesar_una_vez()  # crea el grupo
    cliente_redis.xadd(PREFIJO_STREAM + tipo, sobre_como_node(tipo, {"instance_id": "i1"}))
    c.procesar_una_vez()
    assert [s["payload"] for s in recibidos] == [{"instance_id": "i1"}]
    assert cliente_redis.xpending(PREFIJO_STREAM + tipo, c.grupo)["pending"] == 0


def test_los_eventos_publicados_con_el_servicio_caido_se_procesan_al_volver(cliente_redis, tipo):
    recibidos = []
    c = consumidor(cliente_redis, tipo, recibidos.append)
    c.procesar_una_vez()
    for i in range(3):
        cliente_redis.xadd(PREFIJO_STREAM + tipo, sobre_como_node(tipo, {"n": i}))
    # "vuelve" otro proceso del mismo grupo
    otro = Consumidor(cliente_redis, c.grupo, [tipo], recibidos.append, bloqueo_ms=50)
    otro.procesar_una_vez()
    assert [s["payload"]["n"] for s in recibidos] == [0, 1, 2]


def test_idempotente_por_id_de_evento(cliente_redis, tipo):
    recibidos = []
    c = consumidor(cliente_redis, tipo, recibidos.append)
    c.procesar_una_vez()
    mismo = str(uuid.uuid4())
    cliente_redis.xadd(PREFIJO_STREAM + tipo, sobre_como_node(tipo, {}, id_=mismo))
    cliente_redis.xadd(PREFIJO_STREAM + tipo, sobre_como_node(tipo, {}, id_=mismo))
    c.procesar_una_vez()
    assert len(recibidos) == 1
    cliente_redis.delete(f"rv:processed:{c.grupo}:{mismo}")


def test_si_el_handler_falla_queda_pendiente_y_se_reprocesa(cliente_redis, tipo):
    intentos = []

    def handler(sobre):
        intentos.append(sobre["id"])
        if len(intentos) == 1:
            raise RuntimeError("falla transitoria")

    c = consumidor(cliente_redis, tipo, handler, inactivo_min_ms=0)
    c.procesar_una_vez()
    cliente_redis.xadd(PREFIJO_STREAM + tipo, sobre_como_node(tipo, {}))
    c.procesar_una_vez()
    assert cliente_redis.xpending(PREFIJO_STREAM + tipo, c.grupo)["pending"] == 1  # sin ack
    c.procesar_una_vez(forzar_reclamo=True)
    assert len(intentos) == 2
    assert cliente_redis.xpending(PREFIJO_STREAM + tipo, c.grupo)["pending"] == 0


def test_tras_max_entregas_va_al_stream_de_descarte(cliente_redis, tipo):
    def siempre_falla(_sobre):
        raise RuntimeError("evento venenoso")

    c = consumidor(cliente_redis, tipo, siempre_falla, inactivo_min_ms=0, max_entregas=3)
    c.procesar_una_vez()
    cliente_redis.xadd(PREFIJO_STREAM + tipo, sobre_como_node(tipo, {"x": 1}))
    for _ in range(4):
        c.procesar_una_vez(forzar_reclamo=True)
    [(_id, campos)] = cliente_redis.xrange(PREFIJO_DESCARTE + tipo)
    assert json.loads(campos[b"data"])["payload"] == {"x": 1}
    assert campos[b"group"].decode() == c.grupo
    assert cliente_redis.xpending(PREFIJO_STREAM + tipo, c.grupo)["pending"] == 0


def test_un_mensaje_ilegible_se_descarta_sin_trabar(cliente_redis, tipo):
    recibidos = []
    c = consumidor(cliente_redis, tipo, recibidos.append)
    c.procesar_una_vez()
    cliente_redis.xadd(PREFIJO_STREAM + tipo, {"data": "no es json"})
    cliente_redis.xadd(PREFIJO_STREAM + tipo, sobre_como_node(tipo, {"ok": True}))
    c.procesar_una_vez()
    assert [s["payload"] for s in recibidos] == [{"ok": True}]


def test_el_hilo_consume_en_segundo_plano(cliente_redis, tipo):
    import threading
    listo = threading.Event()
    c = consumidor(cliente_redis, tipo, lambda _s: listo.set())
    c.iniciar()
    try:
        cliente_redis.xadd(PREFIJO_STREAM + tipo, sobre_como_node(tipo, {}))
        assert listo.wait(timeout=5)
    finally:
        c.detener()


def test_nombres_del_catalogo():
    # packages/shared/src/events.js
    assert (TOMA_CONFIRMADA, TOMA_OMITIDA, RIESGO_ADHERENCIA) == (
        "reminders.toma_confirmada", "reminders.toma_omitida", "prediction.riesgo_adherencia")
