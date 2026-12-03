"""Contratos HTTP de la predicción del riesgo de inasistencia (F19, Base §6.19, RF-PRE-01 a 05).
Solo demostración con un modelo entrenado con DATOS SIMULADOS (N-240). El cálculo, el modelo y
quién ve qué viven en SQL (ADR-03, ADR-20); aquí solo se reenvía."""

from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel

NivelRiesgo = Literal["ALTO", "MEDIO", "BAJO"]
EfectoFactor = Literal["SUBE", "BAJA"]


class Factor(BaseModel):
    """Una de las tres características que más pesan en el riesgo de un estudiante."""

    nombre: str
    valor: float
    peso: float
    efecto: EfectoFactor


class ModeloRiesgo(BaseModel):
    id: UUID
    version: str
    origen_datos: Literal["SIMULADOS", "REALES"]
    descripcion: str
    entrenado_en: datetime
    caracteristicas: list[str]
    umbral_alto: float
    umbral_medio: float
    metricas: dict[str, Any]


class EstudianteRiesgo(BaseModel):
    id: UUID
    codigo: str
    apellidos: str
    nombres: str


class AulaRiesgo(BaseModel):
    id: UUID
    nombre: str


class Prediccion(BaseModel):
    estudiante: EstudianteRiesgo
    aula: AulaRiesgo
    probabilidad: float
    nivel: NivelRiesgo
    fecha: date
    dias: int
    factores: list[Factor]
    caracteristicas: dict[str, float]
    calculada_en: datetime


class ListaRiesgo(BaseModel):
    activa: bool
    modelo: ModeloRiesgo | None
    calculada_en: datetime | None
    evaluados: int
    altos: int
    medios: int
    total: int
    filas: list[Prediccion]


class RiesgoEstudiante(BaseModel):
    activa: bool
    modelo: ModeloRiesgo | None
    prediccion: Prediccion | None
