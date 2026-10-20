"""Contratos HTTP de los carnets (credenciales QR). Las reglas viven en SQL (ADR-03)."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.modules.access.schemas import Motivo

EstadoCredencial = Literal["ACTIVA", "REVOCADA"]
TipoLote = Literal["EMISION", "REPOSICION"]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


class EmisionEntrada(_Entrada):
    """Emite (sin carnet activo) o repone (con motivo) los carnets de uno o varios estudiantes."""

    operation_id: UUID
    estudiantes: list[UUID] = Field(min_length=1, max_length=200)
    reposicion: bool = False
    motivo: Motivo | None = None


class TokenEntrada(_Entrada):
    token: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]


class Credencial(BaseModel):
    id: UUID
    estudiante_id: UUID
    estado: EstadoCredencial
    lote_id: UUID
    emitida_en: datetime
    revocada_en: datetime | None
    motivo_revocacion: str | None
    credencial_anterior_id: UUID | None


class FilaCarnets(BaseModel):
    estudiante_id: UUID
    codigo: str
    apellidos: str
    nombres: str
    credencial: Credencial | None
    total_emitidas: int


class ListadoCarnets(BaseModel):
    aula_id: UUID
    fecha: date
    filas: list[FilaCarnets]


class EstudianteResuelto(BaseModel):
    id: UUID
    codigo: str
    apellidos: str
    nombres: str
    aula: dict[str, object] | None
    proxima_aula: dict[str, object] | None


class ResolucionCredencial(BaseModel):
    credencial_id: UUID
    emitida_en: datetime
    estudiante: EstudianteResuelto
