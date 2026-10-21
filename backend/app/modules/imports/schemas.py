"""Contratos HTTP de la importación de nóminas (Base §6.4)."""

from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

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
