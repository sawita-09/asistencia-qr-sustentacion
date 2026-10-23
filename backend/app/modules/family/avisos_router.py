"""Rutas de los avisos al celular (E3, F11e; RF-NOT-01, N-156 a N-165).

El apoderado activa, desactiva o consulta los avisos de *su* dispositivo; cada ruta
reenvía a su RPC con el JWT del usuario (ADR-04). El endpoint del navegador viaja en el
cuerpo, nunca en la URL: es una dirección de capacidad y no debe quedar en registros.
"""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.config import get_settings
from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.family.schemas import (
    AvisosActivarEntrada,
    AvisosConfiguracion,
    AvisosDesactivarEntrada,
    AvisosEstado,
    AvisosEstadoEntrada,
)

router = APIRouter(prefix="/familia/avisos", tags=["familia"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]


@router.get("/configuracion")
async def configuracion(token: Token) -> AvisosConfiguracion:
    """Clave pública VAPID para suscribirse. Sin ella, los avisos no están disponibles."""
    clave = get_settings().vapid_public_key.strip()
    return AvisosConfiguracion(disponible=bool(clave), clave_publica=clave or None)


@router.post("/estado")
async def estado(
    datos: AvisosEstadoEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> AvisosEstado:
    """Si este dispositivo recibe avisos y cuántos tiene activos el apoderado."""
    resultado = await cliente.rpc(
        "familia_avisos_estado", {"p_endpoint": datos.endpoint}, token, request_id
    )
    return AvisosEstado.model_validate(resultado)


@router.post("/activar")
async def activar(
    datos: AvisosActivarEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> AvisosEstado:
    """Activa los avisos de este dispositivo (N-158, N-163)."""
    resultado = await cliente.rpc(
        "familia_avisos_activar",
        {
            "p_operation_id": str(datos.operation_id),
            "p_endpoint": datos.endpoint,
            "p_p256dh": datos.p256dh,
            "p_auth": datos.auth,
        },
        token,
        request_id,
    )
    return AvisosEstado.model_validate(resultado)


@router.post("/desactivar")
async def desactivar(
    datos: AvisosDesactivarEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> AvisosEstado:
    """Desactiva los avisos de este dispositivo; también al cerrar sesión (N-159)."""
    resultado = await cliente.rpc(
        "familia_avisos_desactivar",
        {"p_operation_id": str(datos.operation_id), "p_endpoint": datos.endpoint},
        token,
        request_id,
    )
    return AvisosEstado.model_validate(resultado)
