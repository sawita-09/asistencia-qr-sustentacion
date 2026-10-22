"""Contratos HTTP de los movimientos (salidas anticipadas y temporales, retornos,
conversiones, reingresos). Las reglas viven en las RPC (ADR-03, N-47 a N-57);
aquí solo se valida la forma."""

from datetime import date, datetime, time
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, ConfigDict, StringConstraints

from app.modules.access.schemas import Motivo
from app.modules.attendance.schemas import HechoResumen, Nota

# Persona que autoriza, en texto libre (N-48).
Autoriza = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=150)]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SalidaAnticipadaEntrada(_Entrada):
    operation_id: UUID
    estudiante_id: UUID
    fecha: date | None = None
    motivo: Motivo
    autoriza: Autoriza
    # Hoy: opcional (hora del servidor). En una fecha pasada: obligatoria (N-55).
    hora_observada: time | None = None


class SalidaTemporalEntrada(SalidaAnticipadaEntrada):
    hora_prevista_retorno: time


class RetornoEntrada(_Entrada):
    operation_id: UUID
    estudiante_id: UUID
    fecha: date | None = None
    hora_observada: time | None = None
    # En un mes cerrado hace de motivo (N-56).
    nota: Nota | None = None


class ConversionEntrada(_Entrada):
    operation_id: UUID
    hecho_id: UUID
    motivo: Motivo
    autoriza: Autoriza


class ReingresoEntrada(SalidaAnticipadaEntrada):
    pass


class AnulacionEntrada(_Entrada):
    operation_id: UUID
    hecho_id: UUID
    motivo: Motivo


class FilaFuera(BaseModel):
    estudiante_id: UUID
    codigo: str
    apellidos: str
    nombres: str
    aula_id: UUID
    aula: str
    salida: HechoResumen
    hora_prevista_retorno: time
    # Hoy: minutos de retraso hasta ahora (0 si aún no vence). Otro día: nulo.
    minutos_retraso: int | None


class FueraAhora(BaseModel):
    fecha: date
    generado_en: datetime
    filas: list[FilaFuera]
