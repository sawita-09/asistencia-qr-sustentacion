"""Contratos HTTP del módulo de estudiantes (identidad, documentos y asignaciones).
Las reglas viven en las RPC (ADR-03); aquí solo se valida la forma."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.modules.access.schemas import Motivo, Nombre

TipoDocumento = Literal["DNI", "CODIGO_ESTUDIANTE", "CE", "PASAPORTE"]
EstadoDocumento = Literal["VIGENTE", "ANULADO"]
CausaManual = Literal["TRASLADO_OTRA_IE", "RETIRO", "FALLECIMIENTO"]
OrigenAsignacion = Literal["REGISTRO", "INCORPORACION", "CAMBIO_AULA", "IMPORTACION"]

# El formato por tipo lo valida la base (N-17); aquí solo se acota el tamaño.
NumeroDocumento = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)
]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --- Lecturas ---------------------------------------------------------------------------


class AulaDelEstudiante(BaseModel):
    id: UUID
    nombre: str
    anio: int
    asignacion_id: UUID


class ProximaAula(AulaDelEstudiante):
    """Aula que empieza después de la fecha consultada, si hoy no tiene una vigente."""

    desde: date


class DocumentoPrincipal(BaseModel):
    tipo: TipoDocumento
    numero: str


FiltroApoderado = Literal["CON", "SIN", "PENDIENTE"]


class ApoderadosDelEstudiante(BaseModel):
    """Vínculos aprobados y solicitudes pendientes del estudiante (N-218)."""

    aprobados: int
    pendientes: int


class ResumenApoderados(BaseModel):
    """Conteos del aula elegida: con apoderado, sin apoderado y con solicitud pendiente."""

    con: int
    sin: int
    pendientes: int


class EstudianteResumen(BaseModel):
    """`fecha_nacimiento` y `documento` solo llegan para ADMIN y AUXILIAR (Base §5).
    `apoderados` solo llega a quien resuelve las solicitudes de ese estudiante (N-218)."""

    id: UUID
    codigo: str
    apellidos: str
    nombres: str
    aula: AulaDelEstudiante | None
    proxima_aula: ProximaAula | None = None
    fecha_nacimiento: date | None = None
    documento: DocumentoPrincipal | None = None
    apoderados: ApoderadosDelEstudiante | None = None


class PaginaEstudiantes(BaseModel):
    total: int
    limite: int
    desplazamiento: int
    fecha: date
    filas: list[EstudianteResumen]
    resumen_apoderados: ResumenApoderados | None = None


SituacionSinAsignacion = Literal["AUN_NO_ASIGNADO", "ASIGNACION_TERMINADA"]


class UltimaAula(BaseModel):
    id: UUID
    nombre: str
    anio: int
    hasta: date


class EstudianteSinAsignacion(BaseModel):
    """RF-EST-10: `ultima_aula` nula = «Sin aula anterior registrada»; `causa` solo si terminó."""

    id: UUID
    codigo: str
    apellidos: str
    nombres: str
    documento: DocumentoPrincipal | None
    situacion: SituacionSinAsignacion
    causa: str | None
    causa_descripcion: str | None
    ultima_aula: UltimaAula | None


class PaginaSinAsignacion(BaseModel):
    anio_id: UUID
    fecha: date
    total: int
    limite: int
    desplazamiento: int
    filas: list[EstudianteSinAsignacion]


class Documento(BaseModel):
    id: UUID
    tipo: TipoDocumento
    numero: str
    estado: EstadoDocumento
    registrado_en: datetime
    anulado_en: datetime | None
    motivo_anulacion: str | None
    reemplaza_a: UUID | None


class AulaDeAsignacion(BaseModel):
    id: UUID
    nombre: str
    grado: int
    seccion: str
    anio_id: UUID
    anio: int


class AsignacionEstudiante(BaseModel):
    id: UUID
    aula: AulaDeAsignacion
    inicio: date
    fin: date
    origen: OrigenAsignacion
    causa_termino: str | None
    causa_descripcion: str | None
    motivo_termino: str | None
    vigente: bool


class AsignacionAnulada(BaseModel):
    """Asignación anulada al compensar un lote (RF-IMP-09, N-38)."""

    id: UUID
    aula: str
    anio: int
    inicio: date
    fin: date
    anulada_en: datetime
    anulada_por: str | None
    motivo: str


class EstudianteDetalle(EstudianteResumen):
    """Ficha. El docente recibe solo el resumen (sin documentos ni historial)."""

    creado_en: datetime | None = None
    documentos: list[Documento] | None = None
    asignaciones: list[AsignacionEstudiante] | None = None
    asignaciones_anuladas: list[AsignacionAnulada] | None = None
    casos_abiertos: int | None = None


class Advertencia(BaseModel):
    codigo: Literal["homonimos", "caso_revision"]
    mensaje: str
    cantidad: int | None = None
    caso_id: UUID | None = None


class ResultadoEstudiante(BaseModel):
    estudiante: EstudianteDetalle
    advertencias: list[Advertencia]


class CausaTermino(BaseModel):
    codigo: str
    descripcion: str
    manual: bool
    solo_admin: bool


# --- Comandos ---------------------------------------------------------------------------


class RegistroEntrada(_Entrada):
    operation_id: UUID
    apellidos: Nombre
    nombres: Nombre
    fecha_nacimiento: date
    tipo_documento: TipoDocumento
    numero_documento: NumeroDocumento
    aula_id: UUID
    fecha_efectiva: date


class IncorporacionEntrada(_Entrada):
    operation_id: UUID
    aula_id: UUID
    fecha_efectiva: date


class CambioAulaEntrada(_Entrada):
    operation_id: UUID
    aula_id: UUID
    fecha_efectiva: date
    motivo: Motivo


class TerminoEntrada(_Entrada):
    operation_id: UUID
    fecha_efectiva: date
    causa: CausaManual
    motivo: Motivo


class DatosEntrada(_Entrada):
    operation_id: UUID
    apellidos: Nombre
    nombres: Nombre
    fecha_nacimiento: date
    motivo: Motivo


class DocumentoEntrada(_Entrada):
    operation_id: UUID
    tipo: TipoDocumento
    numero: NumeroDocumento
    motivo: Motivo


Limite = Annotated[int, Field(ge=1, le=100)]
