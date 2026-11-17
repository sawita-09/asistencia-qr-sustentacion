"""Contratos HTTP del cierre mensual y los avisos internos (Base §6.9, §7.8).
Las reglas viven en las RPC (ADR-03); aquí solo se valida la forma."""

from datetime import date, datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.access.schemas import Motivo

AlcanceMensual = Literal["AULA", "GRADO", "SECUNDARIA"]
EstadoAulaMensual = Literal[
    "LISTO",
    "CERRADO",
    "YA_CERRADO",
    "MES_EN_CURSO",
    "ANIO_CERRADO",
    "DIAS_SIN_CERRAR",
    "PENDIENTES",
    # N-61: un estudiante asignado sin clasificación en un día cerrado (casilla en blanco).
    "SIN_CLASIFICAR",
]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CierreMensualEntrada(_Entrada):
    operation_id: UUID
    mes: date
    alcance: AlcanceMensual
    aula_id: UUID | None = None
    grado: Annotated[int, Field(ge=1, le=5)] | None = None


class ReaperturaEntrada(_Entrada):
    """Solo el administrador, con motivo (RF-MES-04); lo decide la RPC."""

    operation_id: UUID
    aula_id: UUID
    mes: date
    motivo: Motivo


class SinClasificar(BaseModel):
    estudiante_id: UUID
    codigo: str
    apellidos: str
    nombres: str
    fecha: date


class AulaMensual(BaseModel):
    aula_id: UUID
    aula: str
    mes: date
    estado: EstadoAulaMensual
    dias_sin_cerrar: list[date]
    pendientes: int
    salidas_sin_registrar: int
    # Vacía con una base anterior a la migración 20261103100000.
    sin_clasificar: list[SinClasificar] = []
    estudiantes: int
    cierre: dict[str, Any] | None
    version_anterior: int | None


class ResultadoMensual(BaseModel):
    mes: date
    alcance: AlcanceMensual
    aulas: list[AulaMensual]


class CierreMensual(BaseModel):
    id: UUID
    aula_id: UUID
    aula: str
    mes: date
    version: int
    estado: Literal["VIGENTE", "SUSTITUIDA"]
    cerrado_en: datetime
    cerrado_por: str | None
    sustituido_en: datetime | None
    sustituido_por: str | None
    motivo_reapertura: str | None
    resumen: dict[str, Any]


class MesPendiente(BaseModel):
    mes: date
    aulas: list[str]


class Aviso(BaseModel):
    id: UUID
    tipo: str
    titulo: str
    referencia: dict[str, Any]
    creado_en: datetime
    leido_en: datetime | None


class Avisos(BaseModel):
    no_leidos: int
    avisos: list[Aviso]


class AvisoLeido(BaseModel):
    no_leidos: int


class AvisosLeidosEntrada(BaseModel):
    """Los avisos que la pantalla acaba de mostrar (N-222). El tope lo repite SQL."""

    aviso_ids: list[UUID] = Field(max_length=100)


class AvisosLeidos(BaseModel):
    marcados: int
    no_leidos: int
