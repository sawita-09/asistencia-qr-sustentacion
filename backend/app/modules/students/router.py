"""Rutas HTTP de estudiantes. Cada ruta reenvía a su RPC con el JWT del usuario
(ADR-04); la autorización por rol y ámbito y las reglas se deciden en SQL."""

from datetime import date
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import TypeAdapter

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.students.schemas import (
    CambioAulaEntrada,
    CausaTermino,
    DatosEntrada,
    DocumentoEntrada,
    EstudianteDetalle,
    FiltroApoderado,
    IncorporacionEntrada,
    Limite,
    MesEstudiante,
    PaginaEstudiantes,
    PaginaSinAsignacion,
    RegistroEntrada,
    ResultadoEstudiante,
    SituacionSinAsignacion,
    TerminoEntrada,
)

router = APIRouter(tags=["estudiantes"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]

_causas = TypeAdapter(list[CausaTermino])


def _iso(valor: Any) -> Any:
    """UUID y fechas como texto para la API de datos; el resto, tal cual."""
    if isinstance(valor, UUID):
        return str(valor)
    return valor.isoformat() if hasattr(valor, "isoformat") else valor


def _parametros(**valores: Any) -> dict[str, Any]:
    return {clave: _iso(valor) for clave, valor in valores.items()}


@router.get("/estudiantes")
async def buscar_estudiantes(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    buscar: Annotated[str | None, Query(max_length=100)] = None,
    aula_id: UUID | None = None,
    anio_id: UUID | None = None,
    fecha: date | None = None,
    limite: Limite = 50,
    desplazamiento: Annotated[int, Query(ge=0)] = 0,
    grado: Annotated[int | None, Query(ge=1, le=5)] = None,
    apoderado: FiltroApoderado | None = None,
) -> PaginaEstudiantes:
    parametros = _parametros(
        p_buscar=buscar,
        p_aula_id=aula_id,
        p_anio_id=anio_id,
        p_fecha=fecha,
        p_limite=limite,
        p_desplazamiento=desplazamiento,
        p_grado=grado,
    )
    # N-218: el filtro viaja solo cuando se usa, para que la lista siga respondiendo si esta
    # versión de la API se publica antes de aplicar la migración que agrega el parámetro.
    if apoderado is not None:
        parametros["p_apoderado"] = apoderado
    datos = await cliente.rpc("estudiantes_buscar", parametros, token, request_id)
    return PaginaEstudiantes.model_validate(datos)


@router.post("/estudiantes", status_code=status.HTTP_201_CREATED)
async def registrar_estudiante(
    datos: RegistroEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoEstudiante:
    resultado = await cliente.rpc(
        "estudiante_registrar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_apellidos=datos.apellidos,
            p_nombres=datos.nombres,
            p_fecha_nacimiento=datos.fecha_nacimiento,
            p_tipo_documento=datos.tipo_documento,
            p_numero_documento=datos.numero_documento,
            p_aula_id=datos.aula_id,
            p_fecha_efectiva=datos.fecha_efectiva,
        ),
        token,
        request_id,
    )
    return ResultadoEstudiante.model_validate(resultado)


@router.get("/estudiantes/sin-asignacion")
async def estudiantes_sin_asignacion(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    anio_id: UUID,
    fecha: date | None = None,
    buscar: Annotated[str | None, Query(max_length=100)] = None,
    situacion: SituacionSinAsignacion | None = None,
    grado: Annotated[int | None, Query(ge=1, le=5)] = None,
    limite: Limite = 50,
    desplazamiento: Annotated[int, Query(ge=0)] = 0,
) -> PaginaSinAsignacion:
    """RF-EST-10 (N-36): estudiantes sin asignación vigente en la fecha del año."""
    datos = await cliente.rpc(
        "estudiantes_sin_asignacion",
        _parametros(
            p_anio_id=anio_id,
            p_fecha=fecha,
            p_buscar=buscar,
            p_situacion=situacion,
            p_grado=grado,
            p_limite=limite,
            p_desplazamiento=desplazamiento,
        ),
        token,
        request_id,
    )
    return PaginaSinAsignacion.model_validate(datos)


@router.get("/estudiantes/{estudiante_id}")
async def obtener_estudiante(
    estudiante_id: UUID, cliente: Cliente, token: Token, request_id: RequestId
) -> EstudianteDetalle:
    resultado = await cliente.rpc(
        "estudiante_obtener", _parametros(p_estudiante_id=estudiante_id), token, request_id
    )
    return EstudianteDetalle.model_validate(resultado)


@router.get("/estudiantes/{estudiante_id}/mes")
async def mes_estudiante(
    estudiante_id: UUID,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    mes: Annotated[date | None, Query()] = None,
) -> MesEstudiante:
    """Calendario del mes del año escolar actual (N-230); el ámbito lo decide la RPC."""
    resultado = await cliente.rpc(
        "estudiante_mes", _parametros(p_estudiante_id=estudiante_id, p_mes=mes), token, request_id
    )
    return MesEstudiante.model_validate(resultado)


@router.patch("/estudiantes/{estudiante_id}/datos")
async def corregir_datos(
    estudiante_id: UUID, datos: DatosEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> EstudianteDetalle:
    resultado = await cliente.rpc(
        "estudiante_corregir_datos",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=estudiante_id,
            p_apellidos=datos.apellidos,
            p_nombres=datos.nombres,
            p_fecha_nacimiento=datos.fecha_nacimiento,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return EstudianteDetalle.model_validate(resultado)


@router.post("/estudiantes/{estudiante_id}/documentos", status_code=status.HTTP_201_CREATED)
async def agregar_documento(
    estudiante_id: UUID,
    datos: DocumentoEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> EstudianteDetalle:
    resultado = await cliente.rpc(
        "estudiante_documento_agregar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=estudiante_id,
            p_tipo=datos.tipo,
            p_numero=datos.numero,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return EstudianteDetalle.model_validate(resultado)


@router.post("/estudiantes/documentos/{documento_id}/correccion")
async def corregir_documento(
    documento_id: UUID,
    datos: DocumentoEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> EstudianteDetalle:
    resultado = await cliente.rpc(
        "estudiante_documento_corregir",
        _parametros(
            p_operation_id=datos.operation_id,
            p_documento_id=documento_id,
            p_tipo=datos.tipo,
            p_numero=datos.numero,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return EstudianteDetalle.model_validate(resultado)


@router.post("/estudiantes/{estudiante_id}/asignaciones", status_code=status.HTTP_201_CREATED)
async def incorporar_estudiante(
    estudiante_id: UUID,
    datos: IncorporacionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> ResultadoEstudiante:
    resultado = await cliente.rpc(
        "estudiante_incorporar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=estudiante_id,
            p_aula_id=datos.aula_id,
            p_fecha_efectiva=datos.fecha_efectiva,
        ),
        token,
        request_id,
    )
    return ResultadoEstudiante.model_validate(resultado)


@router.post("/estudiantes/{estudiante_id}/cambio-aula")
async def cambiar_aula(
    estudiante_id: UUID,
    datos: CambioAulaEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> ResultadoEstudiante:
    resultado = await cliente.rpc(
        "estudiante_cambiar_aula",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=estudiante_id,
            p_aula_id=datos.aula_id,
            p_fecha_efectiva=datos.fecha_efectiva,
            p_motivo=datos.motivo,
            p_correccion_grado=datos.correccion_grado,
        ),
        token,
        request_id,
    )
    return ResultadoEstudiante.model_validate(resultado)


@router.post("/estudiantes/{estudiante_id}/termino")
async def terminar_asignacion(
    estudiante_id: UUID,
    datos: TerminoEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> ResultadoEstudiante:
    resultado = await cliente.rpc(
        "estudiante_terminar_asignacion",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=estudiante_id,
            p_fecha_efectiva=datos.fecha_efectiva,
            p_causa=datos.causa,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return ResultadoEstudiante.model_validate(resultado)


@router.get("/causas-termino")
async def listar_causas_termino(
    cliente: Cliente, token: Token, request_id: RequestId
) -> list[CausaTermino]:
    return _causas.validate_python(
        await cliente.rpc("causas_termino_listar", {}, token, request_id)
    )
