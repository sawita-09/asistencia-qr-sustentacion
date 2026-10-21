"""Contratos HTTP de los bloqueos administrativos y las habilitaciones
excepcionales (RF-ORG-06, RF-ORG-07). Las reglas viven en las RPC (ADR-03)."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.access.schemas import Motivo

OperacionBloqueo = Literal["INGRESO", "SALIDA", "RETORNO"]
OperacionHabilitacion = Literal["INGRESO", "SALIDA"]
Medio = Literal["QR", "MANUAL", "AMBOS"]
Alcance = Literal["INSTITUCION", "GRADO", "AULA"]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


class _ReglaEntrada(_Entrada):
    operation_id: UUID
    medio: Medio
    alcance: Alcance
    grado: Annotated[int, Field(ge=1, le=5)] | None = None
    aula_id: UUID | None = None
    # Nulo = desde ahora (vigencia inmediata).
    desde: datetime | None = None
    motivo: Motivo


class BloqueoEntrada(_ReglaEntrada):
    operacion: OperacionBloqueo
    # Nulo = hasta que el administrador lo termine.
    hasta: datetime | None = None


class HabilitacionEntrada(_ReglaEntrada):
    operacion: OperacionHabilitacion
    hasta: datetime


class TerminoEntrada(_Entrada):
    operation_id: UUID
    motivo: Motivo


class ReglaOperativa(BaseModel):
    """Bloqueo o habilitación (mismo formato; en la habilitación, «terminado» = anulada)."""

    id: UUID
    operacion: OperacionBloqueo
    medio: Medio
    alcance: Alcance
    grado: int | None
    aula_id: UUID | None
    aula: str | None
    desde: datetime
    hasta: datetime | None
    motivo: str
    creado_en: datetime
    creado_por: str | None
    terminado_en: datetime | None
    motivo_termino: str | None


class ReglasOperativas(BaseModel):
    generado_en: datetime
    bloqueos: list[ReglaOperativa]
    habilitaciones: list[ReglaOperativa]
