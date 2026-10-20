"""Contratos del reporte mensual (Base §6.10.1). Los datos los arma la RPC
api.reporte_mensual; la pantalla y el Excel usan la misma respuesta (§9.4)."""

from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel

# Sombreado de una celda: día no académico o fila fuera de la asignación (N-30).
Sombra = Literal["NO_ACADEMICO", "SIN_MATRICULA", "TRASLADADO", "RETIRADO", "FALLECIDO"]


class Celda(BaseModel):
    s: str  # símbolo: . F T J U P o vacío (N-29)
    z: Sombra | None = None


class Dia(BaseModel):
    dia: int
    fecha: date
    inicial: str
    lectivo: bool


class FilaReporte(BaseModel):
    orden: int
    estudiante_id: UUID
    codigo: str
    apellidos: str
    nombres: str
    documento: dict[str, Any] | None
    celdas: list[Celda]


class AulaReporte(BaseModel):
    aula_id: UUID
    aula: str
    grado: int
    grado_nombre: str
    seccion: str
    anio: int
    tipo: Literal["DEFINITIVO", "PRELIMINAR"]
    version: int | None
    cerrado_en: datetime | None
    dias: list[Dia]
    filas: list[FilaReporte]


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
    zona_horaria: str


class ReporteMensual(BaseModel):
    mes: date
    generado_en: datetime
    institucion: Institucion
    aulas: list[AulaReporte]
