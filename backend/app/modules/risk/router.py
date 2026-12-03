"""Rutas de la predicción del riesgo de inasistencia (F19, Base §6.19). Reenvían a sus RPC con
el JWT del usuario (ADR-04): el modelo, la puntuación nocturna y quién ve qué los decide SQL.
Solo demostración: el modelo se entrenó con datos simulados (N-240)."""

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.risk.schemas import ListaRiesgo, RiesgoEstudiante

router = APIRouter(prefix="/asistencia/riesgo", tags=["riesgo"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]


def _parametros(**valores: Any) -> dict[str, Any]:
    return {
        clave: str(valor) if isinstance(valor, UUID) else valor for clave, valor in valores.items()
    }


@router.get("")
async def lista(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    incluir_bajo: bool = False,
    aula_id: UUID | None = None,
) -> ListaRiesgo:
    """Riesgo estimado (RF-PRE-04): alto y medio por defecto, de mayor a menor probabilidad."""
    resultado = await cliente.rpc(
        "riesgo_listar",
        _parametros(p_incluir_bajo=incluir_bajo, p_aula_id=aula_id),
        token,
        request_id,
    )
    return ListaRiesgo.model_validate(resultado)


@router.get("/{estudiante_id}")
async def de_estudiante(
    estudiante_id: UUID, cliente: Cliente, token: Token, request_id: RequestId
) -> RiesgoEstudiante:
    """El riesgo de un estudiante para su ficha; `prediccion` nula si no tiene 40 días."""
    resultado = await cliente.rpc(
        "riesgo_estudiante", _parametros(p_estudiante_id=estudiante_id), token, request_id
    )
    return RiesgoEstudiante.model_validate(resultado)
