"""Contratos HTTP de los movimientos (salidas anticipadas y temporales, retornos,
conversiones, reingresos). Las reglas viven en las RPC (ADR-03, N-47 a N-57);
aquí solo se valida la forma."""

from datetime import date, datetime, time
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.modules.access.schemas import Motivo
from app.modules.attendance.schemas import HechoResumen, Nota

# Persona que autoriza, en texto libre (N-48).
Autoriza = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=150)]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SalidaAnticipadaEntrada(_Entrada):
    operation_id: UUID
    estudiante_id: UUID
    fecha: date | None = None
    motivo: Motivo
    autoriza: Autoriza
    # Hoy: opcional (hora del servidor). En una fecha pasada: obligatoria (N-55).
    hora_observada: time | None = None


class SalidaTemporalEntrada(SalidaAnticipadaEntrada):
    hora_prevista_retorno: time


class RetornoEntrada(_Entrada):
    operation_id: UUID
    estudiante_id: UUID
    fecha: date | None = None
    hora_observada: time | None = None
    # En un mes cerrado hace de motivo (N-56).
    nota: Nota | None = None


class ConversionEntrada(_Entrada):
    operation_id: UUID
    hecho_id: UUID
    motivo: Motivo
    autoriza: Autoriza


class ReingresoEntrada(SalidaAnticipadaEntrada):
    pass


class AnulacionEntrada(_Entrada):
    operation_id: UUID
    hecho_id: UUID
    motivo: Motivo


class FilaFuera(BaseModel):
    estudiante_id: UUID
    codigo: str
    apellidos: str
    nombres: str
    aula_id: UUID
    aula: str
    salida: HechoResumen
    hora_prevista_retorno: time
    # Hoy: minutos de retraso hasta ahora (0 si aún no vence). Otro día: nulo.
    minutos_retraso: int | None


class FueraAhora(BaseModel):
    fecha: date
    generado_en: datetime
    filas: list[FilaFuera]


# --- Permanencias autorizadas (F10c, RF-SAL-06) -----------------------------------------------


class PermanenciaEntrada(_Entrada):
    operation_id: UUID
    estudiantes: Annotated[list[UUID], Field(min_length=1, max_length=300)]
    desde: date
    # Nulo = un solo día (N-62).
    hasta: date | None = None
    hora_limite: time
    # La actividad.
    motivo: Motivo
    autoriza: Autoriza
    responsable: Autoriza
    responsable_cuenta_id: UUID | None = None


class AnulacionPermanenciaEntrada(_Entrada):
    operation_id: UUID
    motivo: Motivo


class QuitarEstudianteEntrada(_Entrada):
    operation_id: UUID
    estudiante_id: UUID
    motivo: Motivo


class EstudiantePermanencia(BaseModel):
    estudiante_id: UUID
    codigo: str
    apellidos: str
    nombres: str
    quitado_en: datetime | None
    motivo_quitado: str | None


class CuentaReferencia(BaseModel):
    id: UUID
    nombre: str | None


class Permanencia(BaseModel):
    id: UUID
    tipo: Literal["PERMANENCIA"]
    desde: date
    hasta: date
    hora_limite: time
    motivo: str
    autoriza: str
    responsable: str
    responsable_cuenta: CuentaReferencia | None
    registrada_en: datetime
    registrada_por: str | None
    anulada_en: datetime | None
    motivo_anulacion: str | None
    estudiantes: list[EstudiantePermanencia]


EstadoEnPermanencia = Literal[
    "SIN_INGRESO", "DENTRO", "VENCIDA", "SALIO", "FUERA_TEMPORAL", "SALIDA_AUTOMATICA_NO_CONFIRMADA"
]


class SituacionPermanencia(BaseModel):
    estudiante_id: UUID
    estado: EstadoEnPermanencia
    aula: str | None


class PermanenciaDelDia(Permanencia):
    situacion: list[SituacionPermanencia]


class PermanenciasDelDia(BaseModel):
    fecha: date
    generado_en: datetime
    permanencias: list[PermanenciaDelDia]


class Responsable(BaseModel):
    id: UUID
    nombre: str
    roles: list[str]


# --- Pendientes de salida (RF-SAL-08) ---------------------------------------------------------

CategoriaPendiente = Literal[
    "SIN_SALIDA", "TEMPORAL_SIN_RETORNO", "PERMANENCIA_VENCIDA", "AUTOMATICA_SIN_CONFIRMAR"
]


class FilaPendiente(BaseModel):
    estudiante_id: UUID
    codigo: str
    apellidos: str
    nombres: str
    aula_id: UUID
    aula: str
    categoria: CategoriaPendiente
    ingreso: dict[str, Any] | None
    ultimo: HechoResumen | None
    # Hoy, en una salida temporal: minutos de retraso hasta ahora.
    minutos_retraso: int | None
    permanencia: dict[str, Any] | None


class PendientesSalida(BaseModel):
    fecha: date
    generado_en: datetime
    alcance: Literal["AULA", "GRADO", "SECUNDARIA"]
    conteos: dict[CategoriaPendiente, int]
    filas: list[FilaPendiente]
