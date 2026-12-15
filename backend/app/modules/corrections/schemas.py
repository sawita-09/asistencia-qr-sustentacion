"""Contratos HTTP de las correcciones de asistencia: justificaciones,
regularizaciones, presencia confirmada y anulación de ingresos (Base §6.8).
Las reglas viven en las RPC (ADR-03); aquí solo se valida la forma."""

from datetime import date, datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.modules.access.schemas import Motivo
from app.modules.attendance.schemas import HechoResumen, Nota, Permanencia

AlcanceJustificacion = Literal["FALTA", "TARDANZA", "AMBAS"]
ClasificacionRegularizacion = Literal[
    "PUNTUAL", "TARDANZA", "FALTA", "JUSTIFICADA", "TARDANZA_JUSTIFICADA"
]
Referencia = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200)]
Fundamento = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --- Entradas -----------------------------------------------------------------------------


class JustificacionEntrada(_Entrada):
    """Una o varias fechas, también futuras dentro del año (N-22)."""

    operation_id: UUID
    estudiante_id: UUID
    fechas: Annotated[list[date], Field(min_length=1, max_length=120)]
    alcance: AlcanceJustificacion
    referencia: Referencia


class AnulacionEntrada(_Entrada):
    operation_id: UUID
    motivo: Motivo


class RegularizacionEntrada(_Entrada):
    """J y U exigen una justificación registrada; eso lo comprueba la RPC."""

    operation_id: UUID
    estudiante_id: UUID
    fecha: date
    clasificacion: ClasificacionRegularizacion
    motivo: Motivo
    fundamento: Fundamento


class PresenciaEntrada(_Entrada):
    operation_id: UUID
    estudiante_id: UUID
    fecha: date | None = None
    nota: Nota | None = None


EstadoCaso = Literal["ABIERTO", "RESUELTO", "DESCARTADO"]
TipoCaso = Literal[
    "INCORPORACION_RETROACTIVA",
    "SUSPENSION_RETROACTIVA",
    "CAMBIO_CALENDARIO",
    "SALIDA_AUTOMATICA_INCIERTA",
    "CONFLICTO_CIERRE",
    "CAMBIO_HORARIO",
]


class ResolucionEntrada(_Entrada):
    operation_id: UUID
    estado: Literal["RESUELTO", "DESCARTADO"]
    resolucion: Fundamento


class SuspensionEntrada(_Entrada):
    """RF-SUS-01: ADMIN y AUXILIAR. Levantar y autorizar excepciones es solo del administrador."""

    operation_id: UUID
    estudiante_id: UUID
    desde: date
    hasta: date
    referencia: Referencia
    motivo: Motivo


class LevantamientoEntrada(_Entrada):
    operation_id: UUID
    desde: date | None = None
    motivo: Motivo


class ExcepcionEntrada(_Entrada):
    operation_id: UUID
    fecha: date
    motivo: Motivo


# --- Salidas ---------------------------------------------------------------------------------


class Justificacion(BaseModel):
    id: UUID
    estudiante_id: UUID
    alcance: AlcanceJustificacion
    referencia: str
    estado: Literal["ACTIVA", "ANULADA"]
    creada_en: datetime
    creada_por: str | None
    anulada_en: datetime | None
    motivo_anulacion: str | None
    fechas: list[date]


class FechaOmitida(BaseModel):
    fecha: date
    razon: Literal["SIN_ASIGNACION", "NO_LECTIVO"]


class ResultadoJustificacion(BaseModel):
    justificacion: Justificacion
    omitidas: list[FechaOmitida] = []


class EstudianteConAula(BaseModel):
    """Estudiante con el aula que tiene en la fecha consultada (N-180)."""

    id: UUID
    codigo: str
    apellidos: str
    nombres: str
    aula: str | None


class JustificacionConEstudiante(Justificacion):
    estudiante: EstudianteConAula


class PaginaJustificaciones(BaseModel):
    total: int
    limite: int
    desplazamiento: int
    filas: list[JustificacionConEstudiante]


class HechoDia(HechoResumen):
    anulado_en: datetime | None
    motivo_anulacion: str | None
    relacionado_id: UUID | None


class Regularizacion(BaseModel):
    id: UUID
    clasificacion: ClasificacionRegularizacion
    motivo: str
    fundamento: str
    creada_en: datetime
    actor: str | None


class EstadoDia(BaseModel):
    resultado_base: str
    origen: str
    clasificacion_final: str
    hecho_id: UUID | None
    cierre_id: UUID | None
    regularizacion_id: UUID | None
    justificacion_id: UUID | None


class DiaEstudiante(BaseModel):
    """Todo lo que se sabe de un estudiante en una fecha (pantalla de corrección)."""

    fecha: date
    estudiante: dict[str, Any]
    lectivo: bool
    con_asignacion: bool
    cerrado: bool
    estado: EstadoDia | None
    permanencia: Permanencia | None = None
    hechos: list[HechoDia]
    regularizaciones: list[Regularizacion]
    justificaciones: list[Justificacion]
    # Solo en la respuesta de anular: el ingreso y sus hechos dependientes.
    anulado: dict[str, Any] | None = None


class ExcepcionSuspension(BaseModel):
    fecha: date
    motivo: str
    autorizada_por: str | None


class Suspension(BaseModel):
    id: UUID
    estudiante_id: UUID
    desde: date
    hasta: date
    hasta_efectivo: date
    referencia: str
    motivo: str
    creada_en: datetime
    creada_por: str | None
    levantada_desde: date | None
    levantada_en: datetime | None
    motivo_levantamiento: str | None
    excepciones: list[ExcepcionSuspension]


class SuspensionConEstudiante(Suspension):
    estudiante: EstudianteConAula


class SuspensionesVigentes(BaseModel):
    fecha: date
    total: int
    filas: list[SuspensionConEstudiante]


class ResultadoSuspension(BaseModel):
    suspension: Suspension
    # Solo al registrar: caso abierto si ya había presencia en esas fechas (RF-SUS-03).
    caso_revision_id: UUID | None = None


class CasoRevision(BaseModel):
    id: UUID
    tipo: TipoCaso
    estado: EstadoCaso
    estudiante: dict[str, Any] | None
    aula_id: UUID | None
    aula: str | None
    desde: date | None
    hasta: date | None
    referencias: dict[str, Any]
    creado_en: datetime
    creado_por: str | None
    resuelto_en: datetime | None
    resuelto_por: str | None
    resolucion: str | None


class BandejaCasos(BaseModel):
    total: int
    abiertos: int
    limite: int
    desplazamiento: int
    filas: list[CasoRevision]
