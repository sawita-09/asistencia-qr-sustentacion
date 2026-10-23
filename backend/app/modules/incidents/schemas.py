"""Contratos HTTP de las incidencias docentes (E2, F10e, RF-INC-01 a 05). Las reglas
(quién crea, asume, reasigna o resuelve, fechas y estados) viven en las RPC
(ADR-03, N-84 a N-96); aquí solo se valida la forma."""

from datetime import date, datetime, time
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.modules.access.schemas import Motivo

EstadoIncidencia = Literal["PENDIENTE", "EN_ATENCION", "RESUELTA", "CANCELADA"]
Vista = Literal["TODAS", "RECIBIDAS", "PROPIAS"]
TipoEvento = Literal["CREADA", "EDITADA", "NOTA", "ASUMIDA", "REASIGNADA", "RESUELTA", "CANCELADA"]

# N-86: curso hasta 80 caracteres; observación, notas y resultado hasta 1000.
Curso = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]
TextoLargo = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=1000)]
Estudiantes = Annotated[list[UUID], Field(min_length=1, max_length=60)]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


class EdicionEntrada(_Entrada):
    operation_id: UUID
    estudiantes: Estudiantes
    curso: Curso
    fecha: date
    hora: time
    observacion: TextoLargo
    # «Todos los auxiliares» (N-87) o los elegidos.
    para_todos: bool
    destinatarios: list[UUID] | None = None


class IncidenciaEntrada(EdicionEntrada):
    aula_id: UUID


class NotaEntrada(_Entrada):
    operation_id: UUID
    texto: TextoLargo


class CancelacionEntrada(_Entrada):
    operation_id: UUID
    motivo: Motivo


class AsumirEntrada(_Entrada):
    operation_id: UUID


class ReasignacionEntrada(_Entrada):
    operation_id: UUID
    cuenta_id: UUID
    motivo: Motivo


class ResolucionEntrada(_Entrada):
    operation_id: UUID
    resultado: TextoLargo


class DuplicadosEntrada(_Entrada):
    aula_id: UUID
    fecha: date
    estudiantes: Annotated[list[UUID], Field(max_length=60)]
    incidencia_id: UUID | None = None


class Referencia(BaseModel):
    id: UUID
    nombre: str | None


class Destinatario(Referencia):
    por_reasignacion: bool


class EstudianteIncidencia(BaseModel):
    """Nombre e ID de estudiante; nunca el documento (matriz §5)."""

    estudiante_id: UUID
    codigo: str
    apellidos: str
    nombres: str


class Acciones(BaseModel):
    editar: bool
    cancelar: bool
    anadir_nota: bool
    asumir: bool
    resolver: bool
    reasignar: bool


class Incidencia(BaseModel):
    id: UUID
    aula: Referencia
    autor: Referencia
    curso: str
    fecha: date
    hora: time
    observacion: str
    para_todos: bool
    estado: EstadoIncidencia
    responsable: Referencia | None
    resultado: str | None
    resuelta_en: datetime | None
    motivo_cancelacion: str | None
    cancelada_en: datetime | None
    creada_en: datetime
    actualizada_en: datetime
    estudiantes: list[EstudianteIncidencia]
    destinatarios: list[Destinatario]
    # Solo en la lista y el detalle: qué puede hacer la cuenta (SQL lo vuelve a comprobar).
    acciones: Acciones | None = None


class Advertencia(BaseModel):
    codigo: Literal["posible_duplicado"]
    estudiante_id: UUID
    estudiante_codigo: str
    mensaje: str


class ResultadoIncidencia(BaseModel):
    incidencia: Incidencia
    advertencias: list[Advertencia]


class Advertencias(BaseModel):
    advertencias: list[Advertencia]


class ListaIncidencias(BaseModel):
    vista: Vista
    incidencias: list[Incidencia]


class Evento(BaseModel):
    tipo: TipoEvento
    actor: str | None
    texto: str | None
    datos: dict[str, Any]
    creado_en: datetime


class DetalleIncidencia(Incidencia):
    historial: list[Evento]
    # Solo si la cuenta puede reasignar: auxiliares activos.
    auxiliares: list[Referencia] | None = None


class Contador(BaseModel):
    por_asumir: int


class AulaOpcion(BaseModel):
    id: UUID
    nombre: str
    estudiantes: list[EstudianteIncidencia]


class Opciones(BaseModel):
    fecha: date
    aulas: list[AulaOpcion]
    auxiliares: list[Referencia]
