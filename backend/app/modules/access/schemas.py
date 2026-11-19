"""Contratos HTTP del módulo de acceso (cuentas, sesión y personal)."""

from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

RolPersonal = Literal["ADMIN", "AUXILIAR", "DOCENTE"]
EstadoCuenta = Literal["ACTIVA", "INACTIVA"]

Nombre = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Motivo = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]
Correo = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=254)]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --- Sesión ---------------------------------------------------------------------


class CuentaActual(BaseModel):
    id: UUID
    tipo: Literal["PERSONAL", "FAMILIA"]
    nombres: str
    apellidos: str
    correo: str | None
    roles: list[RolPersonal]
    # Tiene perfil de apoderado (ADR-14). La base ya lo enviaba; la API lo descartaba.
    apoderado: bool = False
    sesion_vence_en: datetime
    # Plazo de inactividad de la cuenta (N-143, N-167, N-227): 8 horas o 7 días. Si la base aún no
    # lo envía (migración pendiente), el navegador usa una hora.
    inactividad_segundos: int = 3600


class ActividadSesion(BaseModel):
    sesion_vence_en: datetime


# --- Personal --------------------------------------------------------------------


class Personal(BaseModel):
    id: UUID
    nombres: str
    apellidos: str
    correo: str | None
    roles: list[RolPersonal]
    estado: EstadoCuenta
    activacion_pendiente: bool
    ultimo_ingreso: datetime | None
    creada_en: datetime


class FichaPersonal(Personal):
    """Ficha del personal (N-175): además, la última actividad humana registrada."""

    ultima_actividad: datetime | None


class PaginaPersonal(BaseModel):
    total: int
    limite: int
    desplazamiento: int
    # N-174: cuántas personas hay por rol (con los mismos filtros de texto y estado).
    por_rol: dict[RolPersonal, int]
    filas: list[Personal]


class InvitacionEntrada(_Entrada):
    operation_id: UUID
    correo: Correo
    nombres: Nombre
    apellidos: Nombre
    roles: list[RolPersonal] = Field(min_length=1, max_length=3)


class CambioEstadoEntrada(_Entrada):
    operation_id: UUID
    estado: EstadoCuenta
    motivo: Motivo


class RolesEntrada(_Entrada):
    operation_id: UUID
    roles: list[RolPersonal] = Field(min_length=1, max_length=3)
    motivo: Motivo


class OperacionEntrada(_Entrada):
    operation_id: UUID


class CancelacionEntrada(_Entrada):
    operation_id: UUID
    motivo: Motivo


class InvitacionGestionada(BaseModel):
    cuenta_id: UUID
    estado: Literal["REENVIADA", "CANCELADA"]


class DatosPersonalesEntrada(_Entrada):
    operation_id: UUID
    nombres: Nombre
    apellidos: Nombre
    motivo: Motivo


# --- Operaciones -------------------------------------------------------------------


class ResultadoOperacion(BaseModel):
    """`confirmada` es false si la operación no se confirmó (o no es propia)."""

    confirmada: bool
    resultado: dict[str, Any] | None
