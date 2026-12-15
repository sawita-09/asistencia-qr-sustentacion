"""Contratos HTTP de la organización escolar (años, aulas, calendario, horarios,
institución y asignaciones docentes). Las reglas viven en las RPC (ADR-03)."""

from datetime import date, datetime, time
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.modules.access.schemas import Motivo

EstadoAnio = Literal["PREPARACION", "ACTIVO", "EN_CIERRE", "CERRADO", "REABIERTO"]
EstadoAula = Literal["ACTIVA", "INHABILITADA"]
Alcance = Literal["INSTITUCION", "GRADO", "AULA"]
TipoExcepcionCalendario = Literal["NO_LECTIVO", "JORNADA_ESPECIAL", "INTERRUPCION"]
TipoAsignacionDocente = Literal["CURSO", "TUTORIA"]

Grado = Annotated[int, Field(ge=1, le=5)]
Seccion = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3)]
Tolerancia = Annotated[int, Field(ge=0, le=180)]
TextoInstitucional = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --- Años y aulas ---------------------------------------------------------------------


class MesAbierto(BaseModel):
    """Mes del año con aulas sin cierre mensual (lo que falta para cerrar el año)."""

    mes: date
    aulas: list[str]


class Anio(BaseModel):
    id: UUID
    anio: int
    inicio: date
    fin: date
    estado: EstadoAnio
    aulas: int
    creado_en: datetime
    # Limpieza (N-191): el año sigue CERRADO; estas columnas dicen si ya se limpió.
    limpiado_en: datetime | None = None
    limpiado_por: UUID | None = None
    exportacion_id: UUID | None = None


class AnioEntrada(_Entrada):
    operation_id: UUID
    anio: Annotated[int, Field(ge=2020, le=2100)]
    inicio: date
    fin: date


class SoloOperacion(_Entrada):
    operation_id: UUID


class FechasAnioEntrada(_Entrada):
    operation_id: UUID
    inicio: date
    fin: date
    motivo: Motivo


class GradoCatalogo(BaseModel):
    numero: int
    nombre: str


class Aula(BaseModel):
    id: UUID
    anio_id: UUID
    anio: int
    grado: int
    grado_nombre: str
    seccion: str
    nombre: str
    estado: EstadoAula
    creada_en: datetime


class AulaEntrada(_Entrada):
    operation_id: UUID
    anio_id: UUID
    grado: Grado
    seccion: Seccion


class EstadoAulaEntrada(_Entrada):
    operation_id: UUID
    estado: EstadoAula
    motivo: Motivo


# --- Calendario ------------------------------------------------------------------------


# N-28: solo en NO_LECTIVO; para ver el calendario por colores. Nula = sin categoría.
CategoriaNoLectivo = Literal["FERIADO", "VACACIONES", "SIN_CLASES"]


class ExcepcionCalendario(BaseModel):
    id: UUID
    anio_id: UUID
    fecha: date
    alcance: Alcance
    grado: int | None
    aula_id: UUID | None
    aula: str | None
    tipo: TipoExcepcionCalendario
    categoria: CategoriaNoLectivo | None = None
    hora_interrupcion: time | None
    motivo: str
    creada_en: datetime
    # Solo al crear o eliminar: caso abierto si la fecha ya tenía registros (§7.2).
    caso_revision_id: UUID | None = None


class ExcepcionCalendarioEntrada(_Entrada):
    operation_id: UUID
    anio_id: UUID
    fecha: date
    alcance: Alcance
    grado: Grado | None = None
    aula_id: UUID | None = None
    tipo: TipoExcepcionCalendario
    hora_interrupcion: time | None = None
    motivo: Motivo
    categoria: CategoriaNoLectivo | None = None


class ExcepcionesRangoEntrada(_Entrada):
    """Varios días sin clases de una vez (N-212): de lunes a viernes entre desde y hasta."""

    operation_id: UUID
    anio_id: UUID
    desde: date
    hasta: date
    alcance: Alcance
    grado: Grado | None = None
    aula_id: UUID | None = None
    categoria: CategoriaNoLectivo | None = None
    motivo: Motivo


class ExcepcionesRango(BaseModel):
    excepciones: list[ExcepcionCalendario]
    dias: int
    casos_revision: int


class EliminarEntrada(_Entrada):
    operation_id: UUID
    motivo: Motivo


class DiaEscolar(BaseModel):
    aula_id: UUID
    fecha: date
    lectivo: bool
    origen: str
    tipo: TipoExcepcionCalendario | None
    excepcion_id: UUID | None
    hora_interrupcion: time | None


# --- Horarios ---------------------------------------------------------------------------


class _ValoresHorario(BaseModel):
    apertura: time
    entrada: time
    tolerancia_minutos: int
    limite_qr: time
    salida_regular: time
    fin_salida: time


class HorarioVersion(_ValoresHorario):
    id: UUID
    numero: int
    vigente_desde: datetime
    motivo: str
    creada_en: datetime


class HorarioVersionEntrada(_Entrada):
    operation_id: UUID
    apertura: time
    entrada: time
    tolerancia_minutos: Tolerancia
    limite_qr: time
    salida_regular: time
    fin_salida: time
    motivo: Motivo


class ExcepcionHorario(_ValoresHorario):
    id: UUID
    anio_id: UUID
    fecha: date
    alcance: Alcance
    grado: int | None
    aula_id: UUID | None
    aula: str | None
    motivo: str
    creada_en: datetime
    # Solo al crear: caso abierto si ese día ya había ingresos (no se reclasifican; hallazgo 36).
    caso_revision_id: UUID | None = None


class ExcepcionHorarioEntrada(_Entrada):
    operation_id: UUID
    anio_id: UUID
    fecha: date
    alcance: Alcance
    grado: Grado | None = None
    aula_id: UUID | None = None
    apertura: time
    entrada: time
    tolerancia_minutos: Tolerancia
    limite_qr: time
    salida_regular: time
    fin_salida: time
    motivo: Motivo


class HorarioEfectivo(BaseModel):
    aula_id: UUID
    fecha: date
    origen: str
    version_id: UUID | None
    version_numero: int | None
    excepcion_id: UUID | None
    apertura: time | None
    entrada: time | None
    tolerancia_minutos: int | None
    limite_qr: time | None
    salida_regular: time | None
    fin_salida: time | None


# --- Institución --------------------------------------------------------------------------

CAMPOS_INSTITUCION = (
    "numero_ie",
    "nombre_ie",
    "codigo_modular",
    "dre_codigo",
    "dre_nombre",
    "ugel_codigo",
    "ugel_nombre",
    "gestion",
    "nivel",
    "turno",
    "departamento",
    "provincia",
    "distrito",
)


class Institucion(BaseModel):
    numero_ie: str
    nombre_ie: str
    codigo_modular: str
    dre_codigo: str
    dre_nombre: str
    ugel_codigo: str
    ugel_nombre: str
    gestion: str
    nivel: str
    turno: str
    departamento: str
    provincia: str
    distrito: str
    zona_horaria: str
    actualizado_en: datetime


class DatosInstitucion(_Entrada):
    numero_ie: TextoInstitucional | None = None
    nombre_ie: TextoInstitucional | None = None
    codigo_modular: TextoInstitucional | None = None
    dre_codigo: TextoInstitucional | None = None
    dre_nombre: TextoInstitucional | None = None
    ugel_codigo: TextoInstitucional | None = None
    ugel_nombre: TextoInstitucional | None = None
    gestion: TextoInstitucional | None = None
    nivel: TextoInstitucional | None = None
    turno: TextoInstitucional | None = None
    departamento: TextoInstitucional | None = None
    provincia: TextoInstitucional | None = None
    distrito: TextoInstitucional | None = None


class InstitucionEntrada(_Entrada):
    operation_id: UUID
    datos: DatosInstitucion
    motivo: Motivo


# --- Asignaciones docentes ------------------------------------------------------------------


class CuentaResumen(BaseModel):
    id: UUID
    nombres: str
    apellidos: str
    correo: str | None


class AulaResumen(BaseModel):
    id: UUID
    anio_id: UUID
    anio: int
    nombre: str
    estado: EstadoAula


class AsignacionDocente(BaseModel):
    id: UUID
    cuenta: CuentaResumen
    aula: AulaResumen
    tipo: TipoAsignacionDocente
    inicio: date
    fin: date
    vigente: bool
    # N-215: vigente hoy o, si el año todavía no empieza, su primer día. Por defecto falso para
    # que la API siga respondiendo si la base aún no tiene la migración que lo agrega.
    vigente_al_empezar: bool = False
    motivo_termino: str | None
    creada_en: datetime


class AsignacionDocenteEntrada(_Entrada):
    """N-177: varias aulas con el mismo tipo y fechas; se guardan todas o ninguna."""

    operation_id: UUID
    cuenta_id: UUID
    aula_ids: Annotated[list[UUID], Field(min_length=1, max_length=40)]
    tipo: TipoAsignacionDocente
    inicio: date | None = None
    fin: date | None = None


class AsignacionesCreadas(BaseModel):
    asignaciones: list[AsignacionDocente]


class TerminarAsignacionEntrada(_Entrada):
    operation_id: UUID
    fin: date
    motivo: Motivo


class AnularAsignacionEntrada(_Entrada):
    """Hallazgo 9: retirar una asignación registrada por error (aún sin actividad)."""

    operation_id: UUID
    motivo: Motivo


# --- Limpieza de años cerrados (RF-DAT-01, §11.4, N-191) y almacenamiento (N-192) -------


class Exportacion(BaseModel):
    """Exportación verificada: huella SHA-256 del ZIP con los reportes definitivos."""

    id: UUID
    huella: str
    bytes: int
    archivos: int
    generada_por: UUID | None = None
    generada_en: datetime


class LimpiezaVistaPrevia(BaseModel):
    anio: Anio
    elegible: bool
    motivo_no_elegible: Literal["ya_limpiado", "no_cerrado", "conservacion"] | None
    cerrados_posteriores: int
    requeridos: int
    por_borrar: dict[str, int]
    por_seudonimizar: int
    se_conservan: dict[str, int]
    exportaciones: list[Exportacion]


class LimpiarEntrada(_Entrada):
    operation_id: UUID
    exportacion_id: UUID
    motivo: Motivo
    # Declaración del administrador de que archivó la exportación fuera del sistema (N-191).
    archivada: Literal[True]


class ConservacionEntrada(_Entrada):
    """Años cerrados que se conservan en línea además del año en curso (N-224)."""

    anios: int = Field(ge=0, le=2)
    motivo: Motivo


class Conservacion(BaseModel):
    anios_cerrados_conservados: int


class ResultadoLimpieza(BaseModel):
    anio: Anio
    borrado: dict[str, int]
    seudonimizadas: int
    resumen_filas: int
    exportacion_id: UUID


class Almacenamiento(BaseModel):
    bytes: int
    limite_bytes: int
    porcentaje: float
    umbral_porcentaje: int
    encima: bool
    medido_en: datetime | None
