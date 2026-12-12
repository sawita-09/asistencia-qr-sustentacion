"""Contratos HTTP de la importación de nóminas (Base §6.4)."""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.modules.access.schemas import Motivo
from app.modules.school.schemas import Aula

Clasificacion = Literal["VALIDA", "DUPLICADA", "EN_CONFLICTO", "RECHAZADA"]


class EncabezadoNomina(BaseModel):
    anio: int | None
    numero_ie: str | None
    nombre_ie: str | None
    codigo_modular: str | None
    nivel: str | None
    modalidad: str | None
    grado: str | None
    seccion: str | None
    inicio: date | None
    fin: date | None


class ResumenNomina(BaseModel):
    hombres: int
    mujeres: int
    total: int
    repetidas: int
    paginas: int


class DatosFila(BaseModel):
    apellidos: str | None
    nombres: str | None
    tipo_documento: str | None
    numero_documento: str | None
    fecha_nacimiento: date | None
    situacion: str | None


class EstudianteExistente(BaseModel):
    id: UUID
    codigo: str


class FilaVistaPrevia(BaseModel):
    orden: int
    clasificacion: Clasificacion
    accion: Literal["REGISTRAR", "INCORPORAR"] | None
    motivo: str | None
    mensaje: str | None
    estudiante: EstudianteExistente | None
    datos: DatosFila
    repetida_en: list[int]


class VistaPrevia(BaseModel):
    huella: str
    encabezado: EncabezadoNomina
    resumen: ResumenNomina
    aula: Aula
    fecha_propuesta: date
    filas: list[FilaVistaPrevia]
    conteos: dict[str, int]


class FilaElegida(BaseModel):
    model_config = ConfigDict(extra="forbid")

    orden: int = Field(ge=1)
    fecha_efectiva: date


class EstudianteImportado(BaseModel):
    id: UUID
    codigo: str
    apellidos: str
    nombres: str


class FilaResultado(BaseModel):
    orden: int
    resultado: Literal["REGISTRADA", "INCORPORADA", "OMITIDA"]
    clasificacion: Clasificacion
    estudiante: EstudianteImportado | None = None
    caso_revision_id: UUID | None = None


class ResumenImportacion(BaseModel):
    filas: int
    total_nomina: int | None
    registradas: int
    incorporadas: int
    omitidas: int
    casos_revision: int


class ResultadoImportacion(BaseModel):
    lote_id: UUID
    aula: Aula
    resumen: ResumenImportacion
    filas: list[FilaResultado]


# --- Compensación de lotes (RF-IMP-09, N-38, N-39) ---------------------------------------------


class Compensacion(BaseModel):
    id: UUID
    creada_en: datetime
    por: str | None
    motivo: str
    resumen: dict[str, int]


class LoteImportacion(BaseModel):
    id: UUID
    creado_en: datetime
    autor: str | None
    aula: str
    anio: int
    registradas: int
    incorporadas: int
    omitidas: int
    compensacion: Compensacion | None


class PaginaLotes(BaseModel):
    total: int
    limite: int
    desplazamiento: int
    filas: list[LoteImportacion]


class DependenciasAsignacion(BaseModel):
    ingresos: int
    # Registros anulados que siguen guardados: también impiden deshacer (por defecto 0 mientras
    # la base no tenga la migración 20261213100000).
    ingresos_anulados: int = 0
    regularizaciones: int
    justificaciones: int
    meses_cerrados: list[str]
    movimiento_posterior: bool
    dias_derivados: int
    bloqueada: bool


class EstudianteDelLote(BaseModel):
    id: UUID
    codigo: str
    apellidos: str
    nombres: str


class AsignacionDelLote(BaseModel):
    id: UUID
    inicio: date
    fin: date


class FilaCompensacion(BaseModel):
    orden: int
    resultado: Literal["REGISTRADA", "INCORPORADA"]
    estudiante: EstudianteDelLote
    asignacion: AsignacionDelLote | None
    dependencias: DependenciasAsignacion | None


class LoteResumido(BaseModel):
    id: UUID
    creado_en: datetime
    autor: str | None
    aula: str
    anio: int


class VistaCompensacion(BaseModel):
    lote: LoteResumido
    compensacion: Compensacion | None
    filas: list[FilaCompensacion]
    bloqueadas: int
    compensable: bool
    resultado: dict[str, int] | None = None


class CompensacionEntrada(BaseModel):
    model_config = ConfigDict(extra="forbid")

    operation_id: UUID
    motivo: Motivo
