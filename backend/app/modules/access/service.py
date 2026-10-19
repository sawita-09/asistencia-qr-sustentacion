"""Casos de uso del acceso. Cada regla vive en su RPC; aquí solo se coordina."""

import logging
from typing import Any
from uuid import UUID

from app.core.errors import ApiError
from app.core.supabase import SupabaseClient
from app.modules.access.schemas import InvitacionEntrada

logger = logging.getLogger(__name__)


async def invitar_personal(
    cliente: SupabaseClient,
    token: str,
    request_id: str,
    datos: InvitacionEntrada,
    redirigir_a: str,
) -> Any:
    """Invita a una persona del personal.

    1. Si la operación ya se confirmó (reintento), devuelve su resultado.
    2. La base valida al administrador, los datos y que el correo esté libre.
    3. Auth crea el usuario y envía el enlace de invitación.
    4. La base registra la cuenta y los roles (auditado, idempotente).
       Si este paso falla, se elimina el usuario recién creado en Auth para no
       dejar usuarios huérfanos. Si la cuenta llegó a confirmarse, la clave
       foránea impide el borrado: nunca se pierde una cuenta registrada.
    """
    previo = await cliente.rpc(
        "operacion_resultado", {"p_operation_id": str(datos.operation_id)}, token, request_id
    )
    if previo is not None:
        return previo

    roles = list(datos.roles)
    validado = await cliente.rpc(
        "personal_validar_invitacion",
        {
            "p_correo": datos.correo,
            "p_nombres": datos.nombres,
            "p_apellidos": datos.apellidos,
            "p_roles": roles,
        },
        token,
        request_id,
    )
    correo = str(validado["correo"])

    usuario_id: UUID = await cliente.invitar(correo, redirigir_a, request_id)
    try:
        return await cliente.rpc(
            "personal_registrar",
            {
                "p_operation_id": str(datos.operation_id),
                "p_usuario_id": str(usuario_id),
                "p_nombres": datos.nombres,
                "p_apellidos": datos.apellidos,
                "p_roles": roles,
            },
            token,
            request_id,
        )
    except ApiError:
        eliminado = await cliente.eliminar_usuario(usuario_id, request_id)
        logger.warning(
            "Registro de cuenta fallido tras invitar (request_id=%s); usuario de Auth eliminado=%s",
            request_id,
            eliminado,
        )
        raise
