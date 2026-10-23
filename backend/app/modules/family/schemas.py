"""Contratos HTTP de las cuentas de familia (E3, F11a). Las reglas (identificación del
estudiante, límites, correo existente) viven en las RPC (N-98 a N-117); aquí solo se
valida la forma."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Nombre = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Texto = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
Parentesco = Literal["MADRE", "PADRE", "TUTOR_LEGAL", "ABUELO", "TIO", "HERMANO_MAYOR", "OTRO"]
EstadoVinculo = Literal["PENDIENTE", "APROBADO", "RECHAZADO", "REVOCADO"]


class _Entrada(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DatosEstudiante(_Entrada):
    """N-99: documento o ID del carnet, fecha de nacimiento, grado y sección."""

    estudiante: Texto
    fecha_nacimiento: date
    grado: Annotated[int, Field(ge=1, le=5)]
    seccion: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3)]
    parentesco: Parentesco
    parentesco_otro: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] | None
    ) = None


class PerfilApoderado(BaseModel):
    tipo_documento: Literal["DNI", "CE"]
    numero_documento: Texto
    telefono: Texto
    privacidad_version: Texto


class RegistroEntrada(DatosEstudiante, PerfilApoderado):
    model_config = ConfigDict(extra="forbid")

    operation_id: UUID
    captcha: Annotated[str, StringConstraints(min_length=1, max_length=4096)]
    correo: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=254)]
    nombres: Nombre
    apellidos: Nombre


class SolicitudEntrada(DatosEstudiante):
    operation_id: UUID
    # Solo la primera vez, para quien todavía no es apoderado (N-117).
    tipo_documento: Literal["DNI", "CE"] | None = None
    numero_documento: Texto | None = None
    telefono: Texto | None = None
    privacidad_version: Texto | None = None


class RegistroResultado(BaseModel):
    estado: Literal["REGISTRADA"]
    correo: str | None = None


class SolicitudResultado(BaseModel):
    estado: Literal["SOLICITADA"]
    solicitud_id: UUID


class AvisoPrivacidad(BaseModel):
    version: str
    texto: str
    borrador: bool


class EstudianteVinculado(BaseModel):
    id: UUID
    codigo: str
    apellidos: str
    nombres: str


class Solicitud(BaseModel):
    id: UUID
    grado: int
    seccion: str
    parentesco: Parentesco
    parentesco_otro: str | None
    estado: EstadoVinculo
    solicitado_en: datetime
    resuelto_en: datetime | None
    motivo: str | None
    # N-114: solo con el vínculo aprobado.
    estudiante: EstudianteVinculado | None


class ResumenFamilia(BaseModel):
    apoderado: PerfilApoderado | None
    solicitudes: list[Solicitud]
