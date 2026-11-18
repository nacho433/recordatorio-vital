"""Publicación en el bus de eventos (Redis Streams), compatible con el bus Node
(packages/shared/src/bus.js): mismo stream por tipo (rv:events:<tipo>), mismo
campo 'data' y mismo sobre { id, type, occurredAt, source, payload }.
Así notifications consume health.caida_detectada sin saber que viene de Python.
"""
import json
import uuid
from datetime import datetime, timezone

import redis

PREFIJO_STREAM = "rv:events:"
MAXLEN = 10000
FUENTE = "health"

CAIDA_DETECTADA = "health.caida_detectada"
TENDENCIA_PA_RIESGO = "health.tendencia_pa_riesgo"
# Fase 6U: pedido de ubicación del teléfono y su respuesta. Solo identificadores:
# la ubicación nunca viaja por el bus.
UBICACION_SOLICITADA = "health.ubicacion_solicitada"
UBICACION_LISTA = "health.ubicacion_lista"


def instante_iso(dt: datetime | None = None) -> str:
    """Mismo formato que toISOString() de JavaScript: 2026-10-15T12:00:00.000Z"""
    dt = (dt or datetime.now(timezone.utc)).astimezone(timezone.utc)
    return dt.isoformat(timespec="milliseconds").replace("+00:00", "Z")


class Bus:
    def __init__(self, cliente: redis.Redis):
        self._redis = cliente

    @classmethod
    def desde_url(cls, url: str) -> "Bus":
        return cls(redis.Redis.from_url(url))

    def publicar(self, tipo: str, payload: dict) -> dict:
        sobre = {
            "id": str(uuid.uuid4()),
            "type": tipo,
            "occurredAt": instante_iso(),
            "source": FUENTE,
            "payload": payload,
        }
        self._redis.xadd(PREFIJO_STREAM + tipo, {"data": json.dumps(sobre, ensure_ascii=False)}, maxlen=MAXLEN, approximate=True)
        return sobre
