"""Rutas de las correcciones de asistencia (Base §6.8, Corte 2). Cada ruta
reenvía a su RPC con el JWT del usuario (ADR-04); la precedencia (§7.5), los
periodos y la autorización los decide SQL."""

from datetime import date
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import TypeAdapter

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.corrections.schemas import (
    AnulacionEntrada,
    BandejaCasos,
    CasoRevision,
    DiaEstudiante,
    EstadoCaso,
    ExcepcionEntrada,
    Justificacion,
    JustificacionEntrada,
    LevantamientoEntrada,
    PaginaJustificaciones,
    PresenciaEntrada,
    RegularizacionEntrada,
    ResolucionEntrada,
    ResultadoJustificacion,
    ResultadoSuspension,
    Suspension,
    SuspensionEntrada,
    SuspensionesVigentes,
    TipoCaso,
)

router = APIRouter(prefix="/asistencia", tags=["correcciones"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]
_justificaciones = TypeAdapter(list[Justificacion])
_suspensiones = TypeAdapter(list[Suspension])


def _texto(valor: Any) -> Any:
    if isinstance(valor, UUID):
        return str(valor)
    if isinstance(valor, list):
        return [_texto(v) for v in valor]
    return valor.isoformat() if hasattr(valor, "isoformat") else valor


def _parametros(**valores: Any) -> dict[str, Any]:
    return {clave: _texto(valor) for clave, valor in valores.items()}


@router.get("/dia")
async def dia_estudiante(
    cliente: Cliente, token: Token, request_id: RequestId, estudiante_id: UUID, fecha: date
) -> DiaEstudiante:
    resultado = await cliente.rpc(
        "asistencia_dia_estudiante",
        _parametros(p_estudiante_id=estudiante_id, p_fecha=fecha),
        token,
        request_id,
    )
    return DiaEstudiante.model_validate(resultado)


@router.post("/regularizaciones", status_code=status.HTTP_201_CREATED)
async def regularizar(
    datos: RegularizacionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> DiaEstudiante:
    resultado = await cliente.rpc(
        "asistencia_regularizar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=datos.estudiante_id,
            p_fecha=datos.fecha,
            p_clasificacion=datos.clasificacion,
            p_motivo=datos.motivo,
            p_fundamento=datos.fundamento,
        ),
        token,
        request_id,
    )
    return DiaEstudiante.model_validate(resultado)


@router.post("/presencias", status_code=status.HTTP_201_CREATED)
async def confirmar_presencia(
    datos: PresenciaEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> DiaEstudiante:
    resultado = await cliente.rpc(
        "asistencia_confirmar_presencia",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=datos.estudiante_id,
            p_fecha=datos.fecha,
            p_nota=datos.nota,
        ),
        token,
        request_id,
    )
    return DiaEstudiante.model_validate(resultado)


@router.post("/ingresos/{hecho_id}/anular")
async def anular_ingreso(
    hecho_id: UUID,
    datos: AnulacionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> DiaEstudiante:
    """Anula un ingreso registrado por error y su salida dependiente (N-23)."""
    resultado = await cliente.rpc(
        "asistencia_anular_ingreso",
        _parametros(p_operation_id=datos.operation_id, p_hecho_id=hecho_id, p_motivo=datos.motivo),
        token,
        request_id,
    )
    return DiaEstudiante.model_validate(resultado)


@router.get("/justificaciones")
async def justificaciones_del_estudiante(
    cliente: Cliente, token: Token, request_id: RequestId, estudiante_id: UUID
) -> list[Justificacion]:
    return _justificaciones.validate_python(
        await cliente.rpc(
            "justificaciones_del_estudiante",
            _parametros(p_estudiante_id=estudiante_id),
            token,
            request_id,
        )
    )


@router.get("/justificaciones/lista")
async def justificaciones_recientes(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    estado: Literal["ACTIVA", "ANULADA", "TODAS"] = "ACTIVA",
    desde: date | None = None,
    hasta: date | None = None,
    aula_id: UUID | None = None,
    limite: Annotated[int, Query(ge=1, le=100)] = 20,
    desplazamiento: Annotated[int, Query(ge=0)] = 0,
) -> PaginaJustificaciones:
    """Justificaciones de toda la institución (N-180): vigentes por defecto; por fecha
    justificada y aula; la registrada más recientemente primero."""
    resultado = await cliente.rpc(
        "justificaciones_listar",
        _parametros(
            p_estado=estado,
            p_desde=desde,
            p_hasta=hasta,
            p_aula_id=aula_id,
            p_limite=limite,
            p_desplazamiento=desplazamiento,
        ),
        token,
        request_id,
    )
    return PaginaJustificaciones.model_validate(resultado)


@router.post("/justificaciones", status_code=status.HTTP_201_CREATED)
async def registrar_justificacion(
    datos: JustificacionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoJustificacion:
    resultado = await cliente.rpc(
        "justificacion_registrar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=datos.estudiante_id,
            p_fechas=datos.fechas,
            p_alcance=datos.alcance,
            p_referencia=datos.referencia,
        ),
        token,
        request_id,
    )
    return ResultadoJustificacion.model_validate(resultado)


@router.post("/justificaciones/{justificacion_id}/anular")
async def anular_justificacion(
    justificacion_id: UUID,
    datos: AnulacionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> ResultadoJustificacion:
    resultado = await cliente.rpc(
        "justificacion_anular",
        _parametros(
            p_operation_id=datos.operation_id,
            p_justificacion_id=justificacion_id,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return ResultadoJustificacion.model_validate(resultado)


@router.get("/suspensiones")
async def suspensiones_del_estudiante(
    cliente: Cliente, token: Token, request_id: RequestId, estudiante_id: UUID
) -> list[Suspension]:
    return _suspensiones.validate_python(
        await cliente.rpc(
            "suspensiones_del_estudiante",
            _parametros(p_estudiante_id=estudiante_id),
            token,
            request_id,
        )
    )


@router.get("/suspensiones/vigentes")
async def suspensiones_vigentes(
    cliente: Cliente, token: Token, request_id: RequestId, fecha: date | None = None
) -> SuspensionesVigentes:
    """Las suspensiones que rigen un día (por defecto, hoy) en toda la institución (N-180)."""
    resultado = await cliente.rpc(
        "suspensiones_vigentes", _parametros(p_fecha=fecha), token, request_id
    )
    return SuspensionesVigentes.model_validate(resultado)


@router.post("/suspensiones", status_code=status.HTTP_201_CREATED)
async def registrar_suspension(
    datos: SuspensionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoSuspension:
    resultado = await cliente.rpc(
        "suspension_registrar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=datos.estudiante_id,
            p_desde=datos.desde,
            p_hasta=datos.hasta,
            p_referencia=datos.referencia,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return ResultadoSuspension.model_validate(resultado)


@router.post("/suspensiones/{suspension_id}/levantar")
async def levantar_suspension(
    suspension_id: UUID,
    datos: LevantamientoEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> ResultadoSuspension:
    resultado = await cliente.rpc(
        "suspension_levantar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_suspension_id=suspension_id,
            p_desde=datos.desde,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return ResultadoSuspension.model_validate(resultado)


@router.post("/suspensiones/{suspension_id}/excepciones", status_code=status.HTTP_201_CREATED)
async def autorizar_excepcion(
    suspension_id: UUID,
    datos: ExcepcionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> ResultadoSuspension:
    """Fecha de la suspensión en la que el estudiante sí puede ingresar (N-24)."""
    resultado = await cliente.rpc(
        "suspension_autorizar_excepcion",
        _parametros(
            p_operation_id=datos.operation_id,
            p_suspension_id=suspension_id,
            p_fecha=datos.fecha,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return ResultadoSuspension.model_validate(resultado)


@router.get("/casos-revision")
async def casos_revision(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    estado: EstadoCaso | Literal["TODOS"] = "ABIERTO",
    tipo: TipoCaso | None = None,
    limite: Annotated[int, Query(ge=1, le=100)] = 50,
    desplazamiento: Annotated[int, Query(ge=0)] = 0,
    estudiante_id: UUID | None = None,
) -> BandejaCasos:
    """Bandeja de casos en revisión (RF-REV-01). Por defecto, los abiertos; TODOS = sin filtro.
    Con `estudiante_id`, los de ese estudiante (su ficha, N-178)."""
    resultado = await cliente.rpc(
        "casos_revision_listar",
        _parametros(
            p_estado=None if estado == "TODOS" else estado,
            p_tipo=tipo,
            p_limite=limite,
            p_desplazamiento=desplazamiento,
            p_estudiante_id=estudiante_id,
        ),
        token,
        request_id,
    )
    return BandejaCasos.model_validate(resultado)


@router.post("/casos-revision/{caso_id}/resolver")
async def resolver_caso(
    caso_id: UUID,
    datos: ResolucionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> CasoRevision:
    resultado = await cliente.rpc(
        "caso_revision_resolver",
        _parametros(
            p_operation_id=datos.operation_id,
            p_caso_id=caso_id,
            p_estado=datos.estado,
            p_resolucion=datos.resolucion,
        ),
        token,
        request_id,
    )
    return CasoRevision.model_validate(resultado)
