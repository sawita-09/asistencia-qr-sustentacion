"""Contratos HTTP de las tareas automáticas (F10d, RF-ORG-09): cierre diario y
salida automáticos. Las reglas viven en SQL (ADR-03, ADR-09)."""

from datetime import date, datetime, time
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.access.schemas import Motivo

Tarea = Literal["CIERRE_DIARIO", "SALIDA_AUTOMATICA"]
EstadoEjecucion = Literal["HECHA", "OMITIDA", "FALLO"]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ConfiguracionEntrada(_Entrada):
    operation_id: UUID
    activa: bool
    minutos: Annotated[int, Field(ge=0, le=240)]
    motivo: Motivo


class EjecutarEntrada(_Entrada):
    operation_id: UUID


class UltimaEjecucion(BaseModel):
    fecha: date
    hora_efectiva: datetime
    estado: EstadoEjecucion


class TareaConfiguracion(BaseModel):
    tarea: Tarea
    activa: bool
    minutos: int
    actualizada_en: datetime
    actualizada_por: str | None
    # Solo en el estado: la última ejecución y cuántas quedaron en fallo.
    ultima: UltimaEjecucion | None = None
    fallos: int | None = None


class AulaHoy(BaseModel):
    aula_id: UUID
    aula: str
    lectivo: bool | None
    limite_qr: time | None
    fin_salida: time | None
    cierre_previsto: time | None
    salida_prevista: time | None


class Ejecucion(BaseModel):
    tarea: Tarea
    fecha: date
    aula_id: UUID
    aula: str | None
    hora_prevista: datetime
    hora_efectiva: datetime
    retraso_minutos: int
    intentos: int
    estado: EstadoEjecucion
    origen: Literal["PG_CRON", "MANUAL"]
    detalle: dict[str, Any]
    error: str | None


class EstadoTareas(BaseModel):
    fecha: date
    generado_en: datetime
    tareas: list[TareaConfiguracion]
    hoy: list[AulaHoy]
    ejecuciones: list[Ejecucion]


class ResultadoEjecucion(BaseModel):
    instante: datetime
    hechas: int
    omitidas: int
    fallos: int
