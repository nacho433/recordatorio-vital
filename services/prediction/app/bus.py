"""Bus de eventos (Redis Streams), compatible con el bus Node
(packages/shared/src/bus.js): mismo stream por tipo (rv:events:<tipo>), mismo
campo 'data' y mismo sobre { id, type, occurredAt, source, payload }.

Publicar: igual que services/health/app/bus.py.

Consumir, con la misma semántica que el bus Node:
- un consumer group por servicio: los eventos persisten aunque el servicio
  esté caído y se procesan cuando vuelve;
- ack solo cuando el handler terminó bien; si falla, queda pendiente;
- cada tanto se reclaman (XPENDING + XCLAIM) los pendientes sin ack;
- tras MAX_ENTREGAS intentos el mensaje va a rv:dead:<tipo> (un evento
  "venenoso" no se reintenta para siempre);
- idempotencia: se marca cada id procesado por grupo (rv:processed:<grupo>:<id>).
"""
import json
import logging
import os
import threading
import time
import uuid
from datetime import datetime, timezone

import redis

PREFIJO_STREAM = "rv:events:"
PREFIJO_DESCARTE = "rv:dead:"
MAXLEN = 10000
FUENTE = "prediction"
TTL_PROCESADO_S = 7 * 24 * 3600

# Catálogo (packages/shared/src/events.js)
TOMA_CONFIRMADA = "reminders.toma_confirmada"
TOMA_OMITIDA = "reminders.toma_omitida"
RIESGO_ADHERENCIA = "prediction.riesgo_adherencia"

log = logging.getLogger("prediction")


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


class Consumidor:
    """Lee los streams de `tipos` con el grupo `grupo` y llama a `handler(sobre)`.

    `procesar_una_vez()` hace una pasada (reclamo + lectura) y sirve para los
    tests; `iniciar()` la repite en un hilo hasta `detener()`.
    """

    def __init__(self, cliente: redis.Redis, grupo: str, tipos: list[str], handler, *,
                 consumidor: str | None = None, bloqueo_ms: int = 1000, intervalo_reclamo_s: float = 15,
                 inactivo_min_ms: int = 30000, max_entregas: int = 5):
        self._redis = cliente
        self.grupo = grupo
        self.streams = [PREFIJO_STREAM + t for t in tipos]
        self.handler = handler
        self.consumidor = consumidor or f"{FUENTE}-{os.getpid()}"
        self.bloqueo_ms = bloqueo_ms
        self.intervalo_reclamo_s = intervalo_reclamo_s
        self.inactivo_min_ms = inactivo_min_ms
        self.max_entregas = max_entregas
        self._ultimo_reclamo = time.monotonic()
        self._corriendo = threading.Event()
        self._hilo: threading.Thread | None = None
        self._grupos_creados = False

    def _crear_grupos(self):
        if self._grupos_creados:
            return
        for s in self.streams:
            try:
                self._redis.xgroup_create(s, self.grupo, id="0", mkstream=True)
            except redis.ResponseError as error:
                if "BUSYGROUP" not in str(error):
                    raise
        self._grupos_creados = True

    def _procesar(self, stream: str, msg_id, campos: dict):
        try:
            sobre = json.loads(campos[b"data"])
        except (KeyError, ValueError):
            log.error("[bus] mensaje ilegible %s %s, se descarta", stream, msg_id)
            self._redis.xack(stream, self.grupo, msg_id)
            return
        clave = f"rv:processed:{self.grupo}:{sobre.get('id')}"
        try:
            if not self._redis.exists(clave):
                self.handler(sobre)
                self._redis.set(clave, "1", ex=TTL_PROCESADO_S)
            self._redis.xack(stream, self.grupo, msg_id)
        except Exception as error:  # noqa: BLE001 - sin ack: queda pendiente para reproceso
            log.error("[bus] fallo procesando %s (%s): %s", sobre.get("type"), sobre.get("id"), type(error).__name__)

    def _reclamar(self, stream: str):
        pendientes = self._redis.xpending_range(stream, self.grupo, min="-", max="+", count=50, idle=self.inactivo_min_ms)
        for p in pendientes:
            msg_id, entregas = p["message_id"], p["times_delivered"]
            if entregas >= self.max_entregas:
                entrada = self._redis.xrange(stream, msg_id, msg_id)
                if entrada:
                    campos = {**entrada[0][1], b"group": self.grupo.encode(), b"deliveries": str(entregas).encode()}
                    self._redis.xadd(PREFIJO_DESCARTE + stream[len(PREFIJO_STREAM):], campos, maxlen=MAXLEN, approximate=True)
                self._redis.xack(stream, self.grupo, msg_id)
                log.error("[bus] %s %s descartado tras %s intentos (%s)", stream, msg_id, entregas, self.grupo)
                continue
            for mid, campos in self._redis.xclaim(stream, self.grupo, self.consumidor, self.inactivo_min_ms, [msg_id]):
                if campos:
                    self._procesar(stream, mid, campos)

    def procesar_una_vez(self, *, forzar_reclamo: bool = False):
        self._crear_grupos()
        if forzar_reclamo or time.monotonic() - self._ultimo_reclamo >= self.intervalo_reclamo_s:
            self._ultimo_reclamo = time.monotonic()
            for s in self.streams:
                self._reclamar(s)
        res = self._redis.xreadgroup(self.grupo, self.consumidor, {s: ">" for s in self.streams},
                                     count=10, block=self.bloqueo_ms)
        for stream, entradas in res or []:
            nombre = stream.decode() if isinstance(stream, bytes) else stream
            for msg_id, campos in entradas:
                self._procesar(nombre, msg_id, campos)

    def iniciar(self):
        self._crear_grupos()
        self._corriendo.set()

        def bucle():
            while self._corriendo.is_set():
                try:
                    self.procesar_una_vez()
                except redis.RedisError as error:
                    if self._corriendo.is_set():
                        log.error("[bus] error leyendo (%s): %s", self.grupo, type(error).__name__)
                        time.sleep(1)

        self._hilo = threading.Thread(target=bucle, name=f"bus-{self.grupo}", daemon=True)
        self._hilo.start()

    def detener(self):
        self._corriendo.clear()
        if self._hilo:
            self._hilo.join(timeout=(self.bloqueo_ms / 1000) + 2)
