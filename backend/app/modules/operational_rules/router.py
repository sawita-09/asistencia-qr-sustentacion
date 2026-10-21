"""Rutas de los bloqueos y las habilitaciones. Cada ruta reenvía a su RPC con
el JWT del usuario (ADR-04); que solo el administrador los gestione lo decide SQL."""

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, status

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.operational_rules.schemas import (
    BloqueoEntrada,
    HabilitacionEntrada,
    ReglaOperativa,
    ReglasOperativas,
    TerminoEntrada,
)

router = APIRouter(tags=["bloqueos y habilitaciones"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]


def _texto(valor: Any) -> Any:
    if isinstance(valor, UUID):
        return str(valor)
    return valor.isoformat() if hasattr(valor, "isoformat") else valor


def _regla(datos: BloqueoEntrada | HabilitacionEntrada) -> dict[str, Any]:
    valores = {
        "p_operation_id": datos.operation_id,
        "p_operacion": datos.operacion,
        "p_medio": datos.medio,
        "p_alcance": datos.alcance,
        "p_grado": datos.grado,
        "p_aula_id": datos.aula_id,
        "p_desde": datos.desde,
        "p_hasta": datos.hasta,
        "p_motivo": datos.motivo,
    }
    return {clave: _texto(valor) for clave, valor in valores.items()}


@router.get("/bloqueos-y-habilitaciones")
async def listar(cliente: Cliente, token: Token, request_id: RequestId) -> ReglasOperativas:
    resultado = await cliente.rpc("reglas_operativas_listar", {}, token, request_id)
    return ReglasOperativas.model_validate(resultado)


@router.post("/bloqueos", status_code=status.HTTP_201_CREATED)
async def crear_bloqueo(
    datos: BloqueoEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ReglaOperativa:
    resultado = await cliente.rpc("bloqueo_crear", _regla(datos), token, request_id)
    return ReglaOperativa.model_validate(resultado)


@router.post("/bloqueos/{bloqueo_id}/terminar")
async def terminar_bloqueo(
    bloqueo_id: UUID, datos: TerminoEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ReglaOperativa:
    resultado = await cliente.rpc(
        "bloqueo_terminar",
        {
            "p_operation_id": str(datos.operation_id),
            "p_bloqueo_id": str(bloqueo_id),
            "p_motivo": datos.motivo,
        },
        token,
        request_id,
    )
    return ReglaOperativa.model_validate(resultado)


@router.post("/habilitaciones", status_code=status.HTTP_201_CREATED)
async def crear_habilitacion(
    datos: HabilitacionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ReglaOperativa:
    resultado = await cliente.rpc("habilitacion_crear", _regla(datos), token, request_id)
    return ReglaOperativa.model_validate(resultado)


@router.post("/habilitaciones/{habilitacion_id}/anular")
async def anular_habilitacion(
    habilitacion_id: UUID,
    datos: TerminoEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> ReglaOperativa:
    resultado = await cliente.rpc(
        "habilitacion_anular",
        {
            "p_operation_id": str(datos.operation_id),
            "p_habilitacion_id": str(habilitacion_id),
            "p_motivo": datos.motivo,
        },
        token,
        request_id,
    )
    return ReglaOperativa.model_validate(resultado)
