"""Rutas de las correcciones de asistencia (Base §6.8, Corte 2). Cada ruta
reenvía a su RPC con el JWT del usuario (ADR-04); la precedencia (§7.5), los
periodos y la autorización los decide SQL."""

from datetime import date
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, status
from pydantic import TypeAdapter

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.corrections.schemas import (
    AnulacionEntrada,
    DiaEstudiante,
    Justificacion,
    JustificacionEntrada,
    PresenciaEntrada,
    RegularizacionEntrada,
    ResultadoJustificacion,
)

router = APIRouter(prefix="/asistencia", tags=["correcciones"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]
_justificaciones = TypeAdapter(list[Justificacion])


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
