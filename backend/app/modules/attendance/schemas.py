"""Contratos HTTP de la asistencia (ingreso, salida, cierre diario y relación).
Las reglas viven en las RPC (ADR-03); aquí solo se valida la forma."""

from datetime import date, datetime, time
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints

from app.modules.access.schemas import Motivo

Clasificacion = Literal["PUNTUAL", "TARDANZA"]
AlcanceCierre = Literal["AULA", "GRADO", "SECUNDARIA"]
ResultadoComando = Literal["CONFIRMADO", "DUPLICADO", "YA_REGISTRADO_MANUALMENTE", "RECHAZADO"]
TokenTexto = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
Nota = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
# Estado de permanencia (§7.10): se calcula en SQL con los hechos del día.
Permanencia = Literal[
    "SIN_INGRESO",
    "DENTRO",
    "FUERA_TEMPORAL",
    "SALIDA_DEFINITIVA",
    "SALIDA_AUTOMATICA_NO_CONFIRMADA",
]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --- Entradas -----------------------------------------------------------------------------


class IngresoQrEntrada(_Entrada):
    operation_id: UUID
    token: TokenTexto
    # Solo lecturas de la cola sin conexión (N-196): hora del equipo con zona horaria.
    hora_dispositivo: AwareDatetime | None = None


class IngresoManualEntrada(_Entrada):
    """El auxiliar elige siempre la clasificación (RF-ASI-04); la hora real es opcional."""

    operation_id: UUID
    estudiante_id: UUID
    fecha: date | None = None
    clasificacion: Clasificacion
    hora_observada: time | None = None
    motivo_codigo: str | None = Field(default=None, max_length=40)
    nota: Nota | None = None


class SalidaQrEntrada(_Entrada):
    operation_id: UUID
    token: TokenTexto
    # Solo lecturas de la cola sin conexión (N-196): hora del equipo con zona horaria.
    hora_dispositivo: AwareDatetime | None = None


class SalidaManualEntrada(_Entrada):
    operation_id: UUID
    estudiante_id: UUID
    fecha: date | None = None
    hora_observada: time | None = None
    motivo: Motivo | None = None


class DeshacerCierreEntrada(_Entrada):
    operation_id: UUID
    aula_id: UUID
    fecha: date
    motivo: Motivo


class CierreEntrada(_Entrada):
    operation_id: UUID
    alcance: AlcanceCierre
    fecha: date
    aula_id: UUID | None = None
    grado: Annotated[int, Field(ge=1, le=5)] | None = None


class CierreAulasEntrada(_Entrada):
    """N-185: las aulas marcadas con casillas; cada una se cierra por separado."""

    operation_id: UUID
    fecha: date
    aula_ids: Annotated[list[UUID], Field(min_length=1, max_length=60)]


# --- Salidas ---------------------------------------------------------------------------------


class AutorizacionResumen(BaseModel):
    """Motivo y persona que autoriza un movimiento (N-48)."""

    id: UUID
    tipo: str
    motivo: str
    autoriza: str
    hora_prevista_retorno: time | None


class HechoResumen(BaseModel):
    id: UUID
    tipo: str
    origen: str
    fecha: date
    hora_observada: time | None
    registrada_en: datetime
    clasificacion: Clasificacion | None
    motivo_codigo: str | None
    nota: str | None
    motivo: str | None
    aula_id: UUID
    aula: str
    # Movimientos (F10b): hecho del que depende, retraso del retorno y autorización.
    relacionado_id: UUID | None = None
    minutos_retraso: int | None = None
    # Solo en la salida automática (F10d): no tiene hora observada.
    hora_programada: time | None = None
    autorizacion: AutorizacionResumen | None = None
    # Lectura del escáner registrada sin conexión (N-196) y la hora del equipo.
    diferido: bool = False
    hora_dispositivo: datetime | None = None


class EstadoResumen(BaseModel):
    resultado_base: str
    origen: str
    clasificacion_final: str


class Rechazo(BaseModel):
    codigo: str
    mensaje: str


class ResultadoAsistencia(BaseModel):
    """Lo que ve el auxiliar en cada escaneo (RF-ASI-02)."""

    resultado: ResultadoComando
    fecha: date
    estudiante: dict[str, Any]
    # Nulo cuando la presencia se fijó por regularización (sin hecho de ingreso).
    hecho: HechoResumen | None
    estado: EstadoResumen | None
    # REEMPLAZA_AUSENTE_MANUAL: el ingreso reemplazó un «Ausente» manual (§7.5).
    advertencia: str | None = None
    # Solo con RECHAZADO (p. ej. suspensión activa): el intento quedó auditado y no creó asistencia.
    rechazo: Rechazo | None = None
    # Solo en los movimientos: cómo queda el estudiante después del comando.
    permanencia: Permanencia | None = None


class MotivoManual(BaseModel):
    codigo: str
    nombre: str


class AulaCierre(BaseModel):
    aula_id: UUID
    aula: str
    estado: Literal["LISTA", "CERRADA", "YA_CERRADA", "NO_LECTIVO", "ANTES_DE_HORA", "SIN_HORARIO"]
    con_ingreso: int
    sin_ingreso: int
    cierre: dict[str, Any] | None


class ResultadoDeshacerCierre(AulaCierre):
    revertidos: int


class ResultadoCierre(BaseModel):
    fecha: date
    alcance: AlcanceCierre
    aulas: list[AulaCierre]


class ResultadoCierreAulas(BaseModel):
    fecha: date
    aulas: list[AulaCierre]


class AulaPendiente(BaseModel):
    aula_id: UUID
    aula: str
    sin_ingreso: int


class CierresPendientes(BaseModel):
    fecha: date
    aulas: list[AulaPendiente]


class FilaRelacion(BaseModel):
    estudiante_id: UUID
    codigo: str
    apellidos: str
    nombres: str
    documento: dict[str, Any] | None
    aula_id: UUID
    aula: str
    grado: int
    seccion: str
    estado: str
    origen: str | None
    ingreso: dict[str, Any] | None
    salida: dict[str, Any] | None
    # Nulo para el docente (N-58).
    permanencia: Permanencia | None = None


class AulaRelacion(BaseModel):
    aula_id: UUID
    aula: str
    grado: int
    seccion: str
    lectivo: bool
    cerrada: bool


class RelacionDiaria(BaseModel):
    fecha: date
    generado_en: datetime
    aulas: list[AulaRelacion]
    filas: list[FilaRelacion]
