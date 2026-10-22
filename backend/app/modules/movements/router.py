"""Rutas de los movimientos (E2, F10b). Cada ruta reenvía a su RPC con el JWT del
usuario (ADR-04); permisos, estados de permanencia, bloqueos y horas los decide SQL."""

from datetime import date
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, status

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.attendance.schemas import ResultadoAsistencia
from app.modules.corrections.schemas import DiaEstudiante
from app.modules.movements.schemas import (
    AnulacionEntrada,
    ConversionEntrada,
    FueraAhora,
    ReingresoEntrada,
    RetornoEntrada,
    SalidaAnticipadaEntrada,
    SalidaTemporalEntrada,
)

router = APIRouter(prefix="/movimientos", tags=["movimientos"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]


def _texto(valor: Any) -> Any:
    if isinstance(valor, UUID):
        return str(valor)
    return valor.isoformat() if hasattr(valor, "isoformat") else valor


def _parametros(**valores: Any) -> dict[str, Any]:
    return {clave: _texto(valor) for clave, valor in valores.items()}


@router.post("/salidas-anticipadas", status_code=status.HTTP_201_CREATED)
async def salida_anticipada(
    datos: SalidaAnticipadaEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoAsistencia:
    """Salida definitiva autorizada antes de la hora de salida (RF-SAL-01)."""
    resultado = await cliente.rpc(
        "movimiento_salida_anticipada",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=datos.estudiante_id,
            p_fecha=datos.fecha,
            p_motivo=datos.motivo,
            p_autoriza=datos.autoriza,
            p_hora_observada=datos.hora_observada,
        ),
        token,
        request_id,
    )
    return ResultadoAsistencia.model_validate(resultado)


@router.post("/salidas-temporales", status_code=status.HTTP_201_CREATED)
async def salida_temporal(
    datos: SalidaTemporalEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoAsistencia:
    """Salida con hora prevista de retorno (RF-SAL-02)."""
    resultado = await cliente.rpc(
        "movimiento_salida_temporal",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=datos.estudiante_id,
            p_fecha=datos.fecha,
            p_motivo=datos.motivo,
            p_autoriza=datos.autoriza,
            p_hora_prevista_retorno=datos.hora_prevista_retorno,
            p_hora_observada=datos.hora_observada,
        ),
        token,
        request_id,
    )
    return ResultadoAsistencia.model_validate(resultado)


@router.post("/retornos", status_code=status.HTTP_201_CREATED)
async def retorno(
    datos: RetornoEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoAsistencia:
    """Retorno ligado a la salida temporal pendiente; guarda el retraso (RF-SAL-03)."""
    resultado = await cliente.rpc(
        "movimiento_retorno",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=datos.estudiante_id,
            p_fecha=datos.fecha,
            p_hora_observada=datos.hora_observada,
            p_nota=datos.nota,
        ),
        token,
        request_id,
    )
    return ResultadoAsistencia.model_validate(resultado)


@router.post("/conversiones", status_code=status.HTTP_201_CREATED)
async def convertir_definitiva(
    datos: ConversionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoAsistencia:
    """Una salida temporal (o manual de C1) pasa a anticipada; la original se conserva."""
    resultado = await cliente.rpc(
        "movimiento_convertir_definitiva",
        _parametros(
            p_operation_id=datos.operation_id,
            p_hecho_id=datos.hecho_id,
            p_motivo=datos.motivo,
            p_autoriza=datos.autoriza,
        ),
        token,
        request_id,
    )
    return ResultadoAsistencia.model_validate(resultado)


@router.post("/reingresos", status_code=status.HTTP_201_CREATED)
async def reingreso(
    datos: ReingresoEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoAsistencia:
    """Reingreso excepcional después de una salida definitiva (RF-SAL-05)."""
    resultado = await cliente.rpc(
        "movimiento_reingreso",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=datos.estudiante_id,
            p_fecha=datos.fecha,
            p_motivo=datos.motivo,
            p_autoriza=datos.autoriza,
            p_hora_observada=datos.hora_observada,
        ),
        token,
        request_id,
    )
    return ResultadoAsistencia.model_validate(resultado)


@router.post("/anulaciones")
async def anular(
    datos: AnulacionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> DiaEstudiante:
    """Anula el último movimiento vigente del día, con motivo (N-57)."""
    resultado = await cliente.rpc(
        "movimiento_anular",
        _parametros(
            p_operation_id=datos.operation_id, p_hecho_id=datos.hecho_id, p_motivo=datos.motivo
        ),
        token,
        request_id,
    )
    return DiaEstudiante.model_validate(resultado)


@router.get("/fuera")
async def fuera_ahora(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    fecha: date | None = None,
    aula_id: UUID | None = None,
) -> FueraAhora:
    """Salidas temporales sin retorno, con la hora prevista y el retraso (N-52)."""
    resultado = await cliente.rpc(
        "movimientos_fuera", _parametros(p_fecha=fecha, p_aula_id=aula_id), token, request_id
    )
    return FueraAhora.model_validate(resultado)
