"""Casos de uso de las cuentas de familia. Las reglas viven en las RPC; aquí se coordina
el registro con Auth, igual que la invitación del personal."""

import logging
from typing import Any
from uuid import UUID

from app.core.errors import ApiError
from app.core.supabase import SupabaseClient
from app.modules.family.schemas import RegistroEntrada

logger = logging.getLogger(__name__)

# Mismo mensaje para cualquier dato que no coincida: no revela si el estudiante existe (N-99).
NO_VERIFICADO = ApiError(
    422,
    "datos_no_verificados",
    "No pudimos verificar los datos del estudiante. Revísalos o acércate a la institución.",
)
LIMITADO = ApiError(
    429,
    "demasiados_intentos",
    "Hiciste demasiados intentos. Vuelve a intentarlo mañana o acércate a la institución.",
)


def traducir_estado(resultado: dict[str, Any]) -> None:
    """Convierte los estados de rechazo de las RPC en errores HTTP."""
    estado = resultado.get("estado")
    if estado == "NO_VERIFICADO":
        raise NO_VERIFICADO
    if estado == "LIMITADO":
        raise LIMITADO
    if estado == "CORREO_EN_USO":
        raise ApiError(
            409,
            "correo_en_uso",
            "Ya existe una cuenta con ese correo: ingresa o recupera tu contraseña.",
        )
    if estado == "CORREO_PERSONAL":
        raise ApiError(
            409,
            "correo_personal",
            "Ya tienes una cuenta: ingresa y agrega a tu hijo desde «Mi familia».",
        )
    if estado == "YA_SOLICITADO":
        raise ApiError(409, "ya_solicitado", "Ya enviaste una solicitud para ese estudiante.")


async def registrar(
    cliente: SupabaseClient,
    request_id: str,
    datos: RegistroEntrada,
    huella_conexion: str,
    redirigir_a: str,
) -> dict[str, Any]:
    """Registro público del apoderado con el primer hijo (N-98 a N-100).

    1. La base reserva el registro (límites, correo, identificación del hijo). Si los
       datos no coinciden, no se crea nada.
    2. Si la reserva reemplaza una cuenta de familia que nunca confirmó (N-107), se
       borra su usuario de Auth. Luego Auth crea el usuario y envía el enlace de
       activación (N-105), salvo que la reserva ya traiga uno conciliado.
    3. La base crea la cuenta, el perfil y la solicitud pendiente. Si falla y el
       usuario se creó en esta petición, se elimina para no dejarlo huérfano.
    """
    cliente.exigir_administracion_auth()
    reserva = await cliente.rpc_servicio(
        "familia_registro_reservar",
        {
            "p_operation_id": str(datos.operation_id),
            "p_huella_conexion": huella_conexion,
            "p_correo": datos.correo,
            "p_nombres": datos.nombres,
            "p_apellidos": datos.apellidos,
            "p_tipo_documento": datos.tipo_documento,
            "p_numero_documento": datos.numero_documento,
            "p_telefono": datos.telefono,
            "p_privacidad_version": datos.privacidad_version,
            "p_estudiante": datos.estudiante,
            "p_fecha_nacimiento": datos.fecha_nacimiento.isoformat(),
            "p_grado": datos.grado,
            "p_seccion": datos.seccion,
            "p_parentesco": datos.parentesco,
            "p_parentesco_otro": datos.parentesco_otro,
        },
        request_id,
    )
    traducir_estado(reserva)
    if reserva["estado"] == "CONFIRMADA":
        return {"estado": "REGISTRADA", "correo": None}

    correo = str(reserva["correo"])
    reemplazar = reserva.get("reemplazar_usuario_id")
    if reemplazar:
        await cliente.eliminar_usuario(UUID(str(reemplazar)), request_id)

    creado_en_esta_peticion = reserva.get("usuario_id") is None
    usuario_id = (
        await cliente.invitar(correo, redirigir_a, request_id, {"tipo": "FAMILIA"})
        if creado_en_esta_peticion
        else UUID(str(reserva["usuario_id"]))
    )
    try:
        await cliente.rpc_servicio(
            "familia_registro_confirmar",
            {"p_operation_id": str(datos.operation_id), "p_usuario_id": str(usuario_id)},
            request_id,
        )
    except ApiError:
        if creado_en_esta_peticion:
            eliminado = await cliente.eliminar_usuario(usuario_id, request_id)
            logger.warning(
                "Registro de familia fallido tras invitar (request_id=%s); usuario eliminado=%s",
                request_id,
                eliminado,
            )
        raise
    return {"estado": "REGISTRADA", "correo": correo}
