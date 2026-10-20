"""Cliente REST interno de reminders (X-Internal-Token), mismo patrón que
reports → reminders. prediction no lee el esquema reminders (regla 3): pide
el historial y las próximas tomas por HTTP.

Se usa urllib (biblioteca estándar) para no sumar una dependencia por dos GET.
"""
import json
from datetime import datetime
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from app.variables import Toma

TIMEOUT_S = 5


def _instante(valor: str | None) -> datetime | None:
    return datetime.fromisoformat(valor.replace("Z", "+00:00")) if valor else None


class ClienteReminders:
    def __init__(self, base_url: str, token: str, abrir=urlopen):
        self.base_url = base_url.rstrip("/")
        self.token = token
        self._abrir = abrir

    def _get(self, ruta: str, params: dict) -> object:
        pedido = Request(f"{self.base_url}{ruta}?{urlencode(params)}", headers={"X-Internal-Token": self.token})
        with self._abrir(pedido, timeout=TIMEOUT_S) as respuesta:
            return json.loads(respuesta.read())

    def tomas_resueltas(self, user_id: str, dias: int = 7) -> tuple[ZoneInfo, list[Toma]]:
        """Zona de la persona y sus tomas resueltas (ordenadas) de los últimos `dias`."""
        datos = self._get(f"/internal/users/{user_id}/tomas-resueltas", {"dias": dias})
        tomas = [Toma(_instante(t["programado_para"]), _instante(t["confirmado_en"]) if t["estado"] == "confirmado" else None)
                 for t in datos["tomas"]]
        return ZoneInfo(datos["zona_horaria"]), tomas

    def tomas_proximas(self, desde_min: int = 30, hasta_min: int = 90) -> list[dict]:
        return [{**t, "programado_para": _instante(t["programado_para"])}
                for t in self._get("/internal/tomas-proximas", {"desde_min": desde_min, "hasta_min": hasta_min})]
