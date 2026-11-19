"""Contratos HTTP de las cuentas de familia (E3, F11a). Las reglas (identificación del
estudiante, límites, correo existente) viven en las RPC (N-98 a N-117); aquí solo se
valida la forma."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.modules.access.schemas import Motivo

Nombre = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Texto = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
Parentesco = Literal["MADRE", "PADRE", "TUTOR_LEGAL", "ABUELO", "TIO", "HERMANO_MAYOR", "OTRO"]
EstadoVinculo = Literal["PENDIENTE", "APROBADO", "RECHAZADO", "REVOCADO", "RETIRADO"]
Verificacion = Literal["PRESENCIAL", "LLAMADA", "FICHA_MATRICULA", "OTRO"]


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
    # N-114: solo con el vínculo aprobado. El motivo de un rechazo no se muestra (N-121).
    estudiante: EstudianteVinculado | None


class ResumenFamilia(BaseModel):
    apoderado: PerfilApoderado | None
    solicitudes: list[Solicitud]


# --- Bandeja de vínculos (F11b, N-120 a N-131) -------------------------------------------------


class OperacionEntrada(_Entrada):
    operation_id: UUID


class MisDatos(BaseModel):
    """Datos del apoderado (N-213). El correo pendiente es el nuevo mientras no se confirme."""

    nombres: str
    apellidos: str
    correo: str | None
    correo_pendiente: str | None = None
    correo_editable: bool
    tipo_documento: str
    numero_documento: str
    telefono: str
    actualizado_en: datetime


class TelefonoEntrada(_Entrada):
    operation_id: UUID
    telefono: Texto


class CorreccionApoderadoEntrada(_Entrada):
    """N-213: nombres, apellidos y documento los corrige la institución, con motivo."""

    operation_id: UUID
    nombres: Nombre
    apellidos: Nombre
    tipo_documento: Literal["DNI", "CE"]
    numero_documento: Texto
    motivo: Motivo


class AprobacionEntrada(_Entrada):
    operation_id: UUID
    verificacion: Verificacion
    verificacion_otro: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None
    ) = None
    # N-223: constancia de la autorización escrita del padre, la madre o el tutor legal.
    autorizacion_escrita: bool = False


class CierreEntrada(_Entrada):
    operation_id: UUID
    motivo: Motivo


class EstudianteResumen(BaseModel):
    codigo: str
    apellidos: str
    nombres: str


class FilaVinculo(BaseModel):
    id: UUID
    estado: EstadoVinculo
    parentesco: Parentesco
    parentesco_otro: str | None
    grado: int
    seccion: str
    solicitado_en: datetime
    resuelto_en: datetime | None
    dias_habiles_espera: int | None
    solicitante: str
    estudiante: EstudianteResumen
    propia: bool
    # N-220: otra cuenta con el mismo documento pidió al mismo estudiante.
    posible_duplicado: bool = False


class ConteosVinculos(BaseModel):
    """N-182: por estado, de toda la institución (no dependen de los filtros)."""

    pendientes: int
    aprobados: int
    rechazados: int
    revocados: int
    retirados: int


class BandejaVinculos(BaseModel):
    total: int
    pendientes: int
    conteos: ConteosVinculos
    filas: list[FilaVinculo]


class Referencia(BaseModel):
    id: UUID
    nombre: str


class EstudianteVinculo(EstudianteResumen):
    id: UUID


class Vinculo(BaseModel):
    id: UUID
    estado: EstadoVinculo
    parentesco: Parentesco
    parentesco_otro: str | None
    grado: int
    seccion: str
    identificado_con: str
    solicitado_en: datetime
    resuelto_en: datetime | None
    resuelto_por: str | None
    motivo: str | None
    aprobado_en: datetime | None
    aprobado_por: str | None
    verificacion: Verificacion | None
    verificacion_otro: str | None
    autorizacion_escrita: bool = False
    requiere_autorizacion: bool = False
    apoderado: Referencia
    estudiante: EstudianteVinculo


class AccionesVinculo(BaseModel):
    aprobar: bool
    rechazar: bool
    revocar: bool


class Solicitante(BaseModel):
    nombres: str
    apellidos: str
    correo: str | None
    correo_confirmado: bool
    tipo_documento: str
    numero_documento: str
    telefono: str
    es_personal: bool


class DocumentoEstudiante(BaseModel):
    tipo: str
    numero: str


class EstudianteDetalle(BaseModel):
    fecha_nacimiento: date
    documento: DocumentoEstudiante | None
    aula_actual: str | None
    cambio_de_aula: bool


class OtroApoderado(BaseModel):
    nombre: str
    parentesco: Parentesco
    parentesco_otro: str | None
    estado: EstadoVinculo


class OtraSolicitud(BaseModel):
    estudiante: str
    codigo: str
    estado: EstadoVinculo
    solicitado_en: datetime


class Antecedente(BaseModel):
    estado: EstadoVinculo
    resuelto_en: datetime | None
    motivo: str | None


class PosibleDuplicado(BaseModel):
    id: UUID
    estado: EstadoVinculo
    solicitado_en: datetime


class DetalleVinculo(Vinculo):
    propia: bool
    posible_duplicado: PosibleDuplicado | None = None
    acciones: AccionesVinculo
    solicitante: Solicitante
    estudiante_detalle: EstudianteDetalle
    otros_apoderados: list[OtroApoderado]
    otras_solicitudes: list[OtraSolicitud]
    antecedentes: list[Antecedente]


class ApoderadoDeEstudiante(BaseModel):
    id: UUID
    estado: EstadoVinculo
    parentesco: Parentesco
    parentesco_otro: str | None
    nombre: str
    telefono: str
    solicitado_en: datetime
    aprobado_en: datetime | None
    puede_revocar: bool


class Retiro(BaseModel):
    id: UUID
    estado: Literal["RETIRADO"]


# --- Consulta de la familia (F11c, N-133 a N-144) ----------------------------------------------

EstadoDia = Literal[
    "PUNTUAL",
    "TARDANZA",
    "FALTA",
    "JUSTIFICADA",
    "TARDANZA_JUSTIFICADA",
    "ASISTIO",
    "SIN_REGISTRO",
    "SIN_CLASES",
    "SIN_AULA",
    "FUTURO",
]
TipoMovimiento = Literal[
    "SALIDA_ANTICIPADA", "SALIDA_TEMPORAL", "RETORNO", "REINGRESO", "SALIDA_AUTOMATICA"
]


class MovimientoFamilia(BaseModel):
    """Tipo y hora; nunca quién, motivo ni autorización (N-133)."""

    tipo: TipoMovimiento
    hora: str | None


class DiaFamilia(BaseModel):
    fecha: date
    estado: EstadoDia
    # Solo en días con clases y hasta hoy.
    cierre_pendiente: bool | None = None
    hora_ingreso: str | None = None
    hora_salida: str | None = None
    justificacion: Literal["FALTA", "TARDANZA", "AMBAS"] | None = None
    movimientos: list[MovimientoFamilia] = []


class Conteo(BaseModel):
    puntuales: int
    tardanzas: int
    tardanzas_justificadas: int
    faltas: int
    justificadas: int
    pendientes: int
    porcentaje: float | None


class HijoFamilia(BaseModel):
    id: UUID
    codigo: str
    apellidos: str
    nombres: str
    parentesco: Parentesco
    parentesco_otro: str | None
    aula: str | None
    hoy: DiaFamilia


class AnioFamilia(BaseModel):
    anio: int
    inicio: date
    fin: date


class EstudianteFamilia(BaseModel):
    id: UUID
    codigo: str
    apellidos: str
    nombres: str


class MesFamilia(BaseModel):
    estudiante: EstudianteFamilia
    aula: str | None
    anio: AnioFamilia
    mes: date
    dias: list[DiaFamilia]
    resumen_mes: Conteo
    resumen_anio: Conteo


# --- Avisos al celular (F11e, N-156 a N-165) --------------------------------------------------

# El endpoint de un servicio de avisos es una URL larga; la RPC decide si el servicio se
# acepta (N-157). Las claves vienen del navegador en base64url.
Endpoint = Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=2048)]
ClaveNavegador = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{16,100}={0,2}$")]


class AvisosConfiguracion(BaseModel):
    disponible: bool
    clave_publica: str | None


class AvisosEstadoEntrada(_Entrada):
    endpoint: Endpoint | None = None


class AvisosActivarEntrada(_Entrada):
    operation_id: UUID
    endpoint: Endpoint
    p256dh: ClaveNavegador
    auth: ClaveNavegador


class AvisosDesactivarEntrada(_Entrada):
    operation_id: UUID
    endpoint: Endpoint


class AvisosEstado(BaseModel):
    activa: bool
    dispositivos: int
