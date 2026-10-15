"""El bus de health es compatible con el bus Node: mismo stream, campo y sobre."""
import json
import re
import uuid

import pytest
import redis

from app.bus import CAIDA_DETECTADA, PREFIJO_STREAM, Bus, instante_iso


@pytest.fixture
def cliente_redis(config):
    c = redis.Redis.from_url(config.redis_url)
    try:
        c.ping()
    except redis.ConnectionError:
        pytest.skip("Redis no disponible")
    yield c
    c.close()


def test_publica_con_el_sobre_del_bus_node(cliente_redis):
    tipo = f"test.caida_{uuid.uuid4()}"
    sobre = Bus(cliente_redis).publicar(tipo, {"user_id": "u1"})

    entradas = cliente_redis.xrange(PREFIJO_STREAM + tipo)
    assert len(entradas) == 1
    _id, campos = entradas[0]
    leido = json.loads(campos[b"data"])  # el bus Node lee el campo 'data'
    assert leido == sobre
    assert set(leido) == {"id", "type", "occurredAt", "source", "payload"}
    assert leido["source"] == "health"
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z", leido["occurredAt"])
    cliente_redis.delete(PREFIJO_STREAM + tipo)


def test_nombre_del_evento_de_caida_coincide_con_el_catalogo():
    # packages/shared/src/events.js: CAIDA_DETECTADA = 'health.caida_detectada'
    assert CAIDA_DETECTADA == "health.caida_detectada"


def test_instante_como_toisostring():
    from datetime import datetime, timezone
    assert instante_iso(datetime(2026, 10, 15, 12, 0, 0, 123456, tzinfo=timezone.utc)) == "2026-10-15T12:00:00.123Z"
