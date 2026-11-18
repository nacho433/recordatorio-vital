"""Validación de entrada. Los rangos son TÉCNICOS (que el dato sea medible y
coherente), nunca clínicos: el sistema no juzga si una presión es buena o mala
(regla 7.1)."""
from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MARGEN_RELOJ = timedelta(minutes=5)
# Particiones disponibles de vital_readings (docs/fase-6-salud.md)
PARTICION_DESDE = datetime(2026, 1, 1, tzinfo=timezone.utc)
PARTICION_HASTA = datetime(2028, 1, 1, tzinfo=timezone.utc)
MAX_LOTE = 500
# Fuentes que siempre traen la presión completa (el pulso es opcional)
FUENTES_DE_PRESION = frozenset({"carga_manual", "samsung_health_monitor"})


def _con_zona(valor: datetime) -> datetime:
    if valor.tzinfo is None:
        raise ValueError("el instante debe incluir zona horaria")
    return valor


def _no_futuro(valor: datetime) -> datetime:
    if valor > datetime.now(timezone.utc) + MARGEN_RELOJ:
        raise ValueError("el instante no puede estar en el futuro")
    return valor


class Estricto(BaseModel):
    # Campos no previstos se rechazan (superficie mínima)
    model_config = ConfigDict(extra="forbid")


class LecturaEntrada(Estricto):
    # UUID que genera el cliente UNA vez, al crear la lectura; los reintentos de
    # la cola offline reenvían el mismo (idempotencia, docs/decision-fase6.md)
    id_origen: UUID
    # Procedencia (regla 7.5): carga manual (6R.1, la base), pulso del reloj
    # propio (6R.2b) o presión del Galaxy Watch con Samsung Health Monitor, leída
    # con el Samsung Health Data SDK (6R.5, el agregado; id_origen = el uid
    # estable de Samsung Health). health_connect_samsung es histórico.
    fuente: Literal["carga_manual", "reloj_wear_os", "samsung_health_monitor"]
    # La presión (carga manual o Samsung) llega completa; el reloj propio, solo el
    # pulso (la presión queda en NULL SQL real, nunca el cifrado de un vacío)
    sistolica: int | None = Field(default=None, ge=40, le=300)
    diastolica: int | None = Field(default=None, ge=20, le=200)
    frecuencia_cardiaca: int | None = Field(default=None, ge=20, le=250)
    medido_en: datetime

    @field_validator("medido_en")
    @classmethod
    def _instante(cls, valor):
        valor = _no_futuro(_con_zona(valor))
        if not PARTICION_DESDE <= valor < PARTICION_HASTA:
            raise ValueError("el instante está fuera del período habilitado")
        return valor

    @model_validator(mode="after")
    def _coherencia(self):
        if self.fuente in FUENTES_DE_PRESION:
            if self.sistolica is None or self.diastolica is None:
                raise ValueError("una lectura de presión requiere la sistólica y la diastólica")
            if self.sistolica <= self.diastolica:
                raise ValueError("la sistólica debe ser mayor que la diastólica")
        else:  # reloj_wear_os: el reloj no mide presión (regla 7.5)
            if self.sistolica is not None or self.diastolica is not None:
                raise ValueError("el reloj no envía presión")
            if self.frecuencia_cardiaca is None:
                raise ValueError("una lectura del reloj requiere el pulso")
        return self


class LoteLecturas(Estricto):
    lecturas: list[LecturaEntrada] = Field(min_length=1, max_length=MAX_LOTE)


class Ubicacion(Estricto):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class CaidaEntrada(Estricto):
    detectado_en: datetime
    ubicacion: Ubicacion | None = None
    # boton_ayuda: el botón "Necesito ayuda" del teléfono; automatico: la caída
    # que detectó el reloj (6R.4). La columna fall_events.origen ya lo preveía.
    origen: Literal["boton_ayuda", "automatico"] = "boton_ayuda"

    @field_validator("detectado_en")
    @classmethod
    def _instante(cls, valor):
        return _no_futuro(_con_zona(valor))


class UbicacionEntrada(Estricto):
    """Fase 6U.2: posición del teléfono de la persona. Responde un pedido
    (pedido_id) o, sin pedido, actualiza la última conocida al sincronizar."""
    ubicacion: Ubicacion
    obtenida_en: datetime
    pedido_id: UUID | None = None

    @field_validator("obtenida_en")
    @classmethod
    def _instante(cls, valor):
        return _no_futuro(_con_zona(valor))
