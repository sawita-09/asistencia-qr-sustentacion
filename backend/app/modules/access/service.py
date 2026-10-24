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
    """Invita a una persona del personal con estado durable por `operation_id`.

    1. La base reserva la invitación: autoriza al administrador, valida los
       datos y guarda su huella. Un reintento con la misma clave y otro
       contenido responde 409. Si la invitación ya se confirmó, devuelve su
       resultado sin tocar Auth. Si Auth ya había creado al usuario en un
       intento anterior cuya respuesta se perdió, la reserva lo trae conciliado.
    2. Solo si la reserva no trae usuario, Auth lo crea y envía el enlace.
    3. La base registra la cuenta con los datos GUARDADOS en la reserva
       (auditado, idempotente). Si este paso falla y el usuario de Auth se
       creó en esta misma petición, se elimina para no dejarlo huérfano; un
       usuario conciliado nunca se borra. Si la cuenta llegó a confirmarse, la
       clave foránea impide el borrado.
    """
    # Sin una clave secreta válida Auth respondería 401: se rechaza antes de reservar.
    cliente.exigir_administracion_auth()
    reserva = await cliente.rpc(
        "personal_invitacion_reservar",
        {
            "p_operation_id": str(datos.operation_id),
            "p_correo": datos.correo,
            "p_nombres": datos.nombres,
            "p_apellidos": datos.apellidos,
            "p_roles": list(datos.roles),
        },
        token,
        request_id,
    )
    if reserva["estado"] == "CONFIRMADA":
        return reserva["personal"]

    creado_en_esta_peticion = reserva.get("usuario_id") is None
    usuario_id: UUID = (
        await cliente.invitar(str(reserva["correo"]), redirigir_a, request_id)
        if creado_en_esta_peticion
        else UUID(str(reserva["usuario_id"]))
    )

    try:
        return await cliente.rpc(
            "personal_registrar",
            {"p_operation_id": str(datos.operation_id), "p_usuario_id": str(usuario_id)},
            token,
            request_id,
        )
    except ApiError:
        if creado_en_esta_peticion:
            eliminado = await cliente.eliminar_usuario(usuario_id, request_id)
            logger.warning(
                "Registro fallido tras invitar (request_id=%s); usuario de Auth eliminado=%s",
                request_id,
                eliminado,
            )
        raise


async def reenviar_correo(
    cliente: SupabaseClient, correo: str, redirigir_a: str, request_id: str
) -> None:
    """Vuelve a enviar la invitación de Auth (N-172) con mensajes propios del reenvío."""
    try:
        await cliente.invitar(correo, redirigir_a, request_id)
    except ApiError as error:
        if error.codigo == "correo_en_uso":
            # Auth ya no la considera pendiente: la persona activó la cuenta entretanto.
            raise ApiError(
                409,
                "invitacion_ya_activada",
                "La persona ya activó su cuenta: no hace falta reenviar la invitación.",
            ) from error
        if error.codigo == "limite_de_correos":
            raise ApiError(
                429,
                "limite_de_correos",
                "Se alcanzó el límite de envío de correos. Espera unos minutos y vuelve a "
                "reenviar la invitación.",
            ) from error
        raise
