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
    # Procedencia (regla 7.5). Desde el cliente solo la carga manual en la 6R.1;
    # la 6R.2 suma reloj_wear_os. health_connect_samsung es histórico: nadie lo escribe.
    fuente: Literal["carga_manual"]
    sistolica: int = Field(ge=40, le=300)
    diastolica: int = Field(ge=20, le=200)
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
        if self.sistolica <= self.diastolica:
            raise ValueError("la sistólica debe ser mayor que la diastólica")
        return self


class LoteLecturas(Estricto):
    lecturas: list[LecturaEntrada] = Field(min_length=1, max_length=MAX_LOTE)


class Ubicacion(Estricto):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class CaidaEntrada(Estricto):
    detectado_en: datetime
    ubicacion: Ubicacion | None = None

    @field_validator("detectado_en")
    @classmethod
    def _instante(cls, valor):
        return _no_futuro(_con_zona(valor))
