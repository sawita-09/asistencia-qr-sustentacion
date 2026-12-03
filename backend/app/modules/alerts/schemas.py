"""Contratos HTTP de las alertas tempranas de asistencia (F14, Base §6.16, RF-ALE-01 a 07).
La detección, quién ve qué y el ciclo de vida viven en SQL (ADR-03, ADR-17)."""

from datetime import date, datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, StringConstraints

from app.modules.access.schemas import Motivo

# F18 (§6.18, solo demostración): DIA_FALTAS, DIA_TARDANZAS y FALTAN_JUNTOS son patrones.
TipoAlerta = Literal[
    "FALTAS",
    "TARDANZAS",
    "RACHA_FALTAS",
    "AULA_FALTAS",
    "DIA_FALTAS",
    "DIA_TARDANZAS",
    "FALTAN_JUNTOS",
]
EstadoAlerta = Literal["ABIERTA", "REVISADA", "DESCARTADA", "CADUCADA"]
NivelAlerta = Literal["ALTA", "MEDIA"]
MotivoCaducidad = Literal[
    "YA_NO_SE_CUMPLE", "SIN_ASIGNACION", "AULA_INHABILITADA", "ANIO_NO_ACTIVO"
]
EstadoEjecucion = Literal["HECHA", "OMITIDA", "FALLO"]
Nota = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RevisionEntrada(_Entrada):
    operation_id: UUID
    nota: Nota | None = None


class DescarteEntrada(_Entrada):
    operation_id: UUID
    motivo: Motivo


class RecalculoEntrada(_Entrada):
    operation_id: UUID


class ConfiguracionEntrada(_Entrada):
    operation_id: UUID
    activa: bool
    motivo: Motivo


class EstudianteAlerta(BaseModel):
    id: UUID
    codigo: str
    apellidos: str
    nombres: str


class AulaAlerta(BaseModel):
    id: UUID
    nombre: str


class AnioAlerta(BaseModel):
    id: UUID
    anio: int
    estado: str


class CompaneroAlerta(BaseModel):
    """En «faltan juntos» (F18, N-235): el compañero y cuántas veces faltaron el mismo día."""

    id: UUID
    codigo: str
    apellidos: str
    nombres: str
    juntos: int


class Acciones(BaseModel):
    revisar: bool
    descartar: bool


class Alerta(BaseModel):
    id: UUID
    tipo: TipoAlerta
    estado: EstadoAlerta
    nivel: NivelAlerta
    desde: date
    hasta: date
    explicacion: str
    detectada_en: datetime
    actualizada_en: datetime
    actualizaciones: int
    cerrada_en: datetime | None
    cerrada_por: str | None
    nota: str | None
    motivo: str | None
    motivo_caducidad: MotivoCaducidad | None
    estudiante: EstudianteAlerta | None
    aula: AulaAlerta
    anio: AnioAlerta
    # Las cifras completas solo vienen en el detalle; las acciones, según el actor.
    cifras: dict[str, Any] | None = None
    acciones: Acciones | None = None
    # Solo en el detalle de «faltan juntos» (lo ven el administrador y el auxiliar).
    companeros: list[CompaneroAlerta] | None = None


class Bandeja(BaseModel):
    total: int
    abiertas: int
    limite: int
    desplazamiento: int
    filas: list[Alerta]


class Ejecucion(BaseModel):
    id: UUID
    instante: datetime
    fecha: date
    origen: Literal["PG_CRON", "MANUAL"]
    actor: str | None
    estado: EstadoEjecucion
    estudiantes: int
    aulas: int
    nuevas: int
    actualizadas: int
    caducadas: int
    duracion_ms: int | None
    error: str | None


class EstadoAlertas(BaseModel):
    activa: bool
    actualizada_en: datetime
    actualizada_por: str | None
    configuracion: dict[str, Any]
    ultima: Ejecucion | None
    ejecuciones: list[Ejecucion]


class ResultadoRecalculo(BaseModel):
    ejecucion_id: UUID
    estado: EstadoEjecucion
    fecha: date
    activa: bool | None = None
    estudiantes: int
    aulas: int
    nuevas: int
    actualizadas: int
    caducadas: int
    altas: int
    duracion_ms: int | None = None
    error: str | None = None


class Configuracion(BaseModel):
    activa: bool
    actualizada_en: datetime
    actualizada_por: str | None
