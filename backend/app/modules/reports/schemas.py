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


# --- Estadísticas (RF-REP-05/06), actividad (RF-REP-08) y auditoría (RF-AUD-01) ---


class Conteo(BaseModel):
    puntuales: int
    tardanzas: int
    tardanzas_justificadas: int
    faltas: int
    justificadas: int
    pendientes: int
    # Nulo = «sin días evaluables» (RF-REP-06).
    porcentaje: float | None


class ConteoGrado(Conteo):
    grado: int


class ConteoAula(Conteo):
    aula_id: UUID
    aula: str


class ConteoEstudiante(Conteo):
    estudiante_id: UUID
    codigo: str
    apellidos: str
    nombres: str


class Estadisticas(BaseModel):
    desde: date
    hasta: date
    alcance: Literal["AULA", "GRADO", "SECUNDARIA"]
    total: Conteo
    grados: list[ConteoGrado]
    aulas: list[ConteoAula]
    estudiantes: list[ConteoEstudiante] | None
    # Días del periodo con ingresos en algún aula que aún no cerró: ahí todavía no hay faltas
    # y el porcentaje solo cuenta a quienes llegaron.
    dias_sin_cerrar: int = 0


class ActividadPersona(BaseModel):
    cuenta_id: UUID
    nombre: str
    ingresos_qr: int
    ingresos_manuales: int
    salidas: int
    # Retornos y reingresos (F10b).
    retornos: int = 0
    correcciones: int
    cierres_diarios: int
    cierres_mensuales: int


class Actividad(BaseModel):
    desde: date
    hasta: date
    personas: list[ActividadPersona]
    automaticos: dict[str, int] | None


class FilaAuditoria(BaseModel):
    id: int
    ocurrido_en: datetime
    tipo_actor: Literal["USUARIO", "SISTEMA"]
    actor_id: UUID | None = None
    actor: str | None
    accion: str
    entidad: str
    entidad_id: str | None
    objeto: str | None = None
    motivo: str | None
    antes: Any
    despues: Any
    request_id: str | None


class PaginaAuditoria(BaseModel):
    total: int
    limite: int
    desplazamiento: int
    filas: list[FilaAuditoria]
