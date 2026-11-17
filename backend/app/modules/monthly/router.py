"""Rutas del cierre mensual y de los avisos internos. Cada ruta reenvía a su
RPC con el JWT del usuario (ADR-04); requisitos, permisos y versiones los
decide SQL."""

from datetime import date
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import TypeAdapter

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.monthly.schemas import (
    AlcanceMensual,
    AulaMensual,
    AvisoLeido,
    Avisos,
    AvisosLeidos,
    AvisosLeidosEntrada,
    CierreMensual,
    CierreMensualEntrada,
    MesPendiente,
    ReaperturaEntrada,
    ResultadoMensual,
)

router = APIRouter()
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]
_cierres = TypeAdapter(list[CierreMensual])
_pendientes = TypeAdapter(list[MesPendiente])


def _texto(valor: Any) -> Any:
    if isinstance(valor, UUID):
        return str(valor)
    return valor.isoformat() if hasattr(valor, "isoformat") else valor


def _parametros(**valores: Any) -> dict[str, Any]:
    return {clave: _texto(valor) for clave, valor in valores.items()}


@router.get("/cierres-mensuales/vista-previa", tags=["cierre mensual"])
async def vista_previa(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    mes: date,
    alcance: AlcanceMensual,
    aula_id: UUID | None = None,
    grado: Annotated[int | None, Query(ge=1, le=5)] = None,
) -> ResultadoMensual:
    resultado = await cliente.rpc(
        "cierre_mensual_vista_previa",
        _parametros(p_mes=mes, p_alcance=alcance, p_aula_id=aula_id, p_grado=grado),
        token,
        request_id,
    )
    return ResultadoMensual.model_validate(resultado)


@router.post("/cierres-mensuales", status_code=status.HTTP_201_CREATED, tags=["cierre mensual"])
async def cerrar(
    datos: CierreMensualEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoMensual:
    resultado = await cliente.rpc(
        "cierre_mensual_ejecutar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_mes=datos.mes,
            p_alcance=datos.alcance,
            p_aula_id=datos.aula_id,
            p_grado=datos.grado,
        ),
        token,
        request_id,
    )
    return ResultadoMensual.model_validate(resultado)


@router.post("/cierres-mensuales/reabrir", tags=["cierre mensual"])
async def reabrir(
    datos: ReaperturaEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> AulaMensual:
    resultado = await cliente.rpc(
        "cierre_mensual_reabrir",
        _parametros(
            p_operation_id=datos.operation_id,
            p_aula_id=datos.aula_id,
            p_mes=datos.mes,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return AulaMensual.model_validate(resultado)


@router.get("/cierres-mensuales", tags=["cierre mensual"])
async def listar(
    cliente: Cliente, token: Token, request_id: RequestId, anio_id: UUID, mes: date | None = None
) -> list[CierreMensual]:
    return _cierres.validate_python(
        await cliente.rpc(
            "cierres_mensuales_listar", _parametros(p_anio_id=anio_id, p_mes=mes), token, request_id
        )
    )


@router.get("/cierres-mensuales/pendientes", tags=["cierre mensual"])
async def pendientes(cliente: Cliente, token: Token, request_id: RequestId) -> list[MesPendiente]:
    return _pendientes.validate_python(
        await cliente.rpc("meses_pendientes_cierre", {}, token, request_id)
    )


@router.get("/avisos", tags=["avisos"])
async def avisos(
    cliente: Cliente, token: Token, request_id: RequestId, solo_no_leidos: bool = False
) -> Avisos:
    resultado = await cliente.rpc(
        "avisos_listar", {"p_solo_no_leidos": solo_no_leidos}, token, request_id
    )
    return Avisos.model_validate(resultado)


@router.post("/avisos/{aviso_id}/leido", tags=["avisos"])
async def marcar_leido(
    aviso_id: UUID, cliente: Cliente, token: Token, request_id: RequestId
) -> AvisoLeido:
    resultado = await cliente.rpc(
        "aviso_marcar_leido", {"p_aviso_id": str(aviso_id)}, token, request_id
    )
    return AvisoLeido.model_validate(resultado)


@router.post("/avisos/leidos", tags=["avisos"])
async def marcar_leidos(
    entrada: AvisosLeidosEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> AvisosLeidos:
    """Al abrir la campana o la bandeja, lo mostrado queda leído en una sola llamada (N-222)."""
    resultado = await cliente.rpc(
        "avisos_marcar_leidos",
        {"p_aviso_ids": [str(aviso_id) for aviso_id in entrada.aviso_ids]},
        token,
        request_id,
    )
    return AvisosLeidos.model_validate(resultado)
