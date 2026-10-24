"""Rutas HTTP del acceso: sesión, personal y consulta de operaciones."""

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status

from app.core.config import get_settings
from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.access import service
from app.modules.access.schemas import (
    ActividadSesion,
    CambioEstadoEntrada,
    CancelacionEntrada,
    CuentaActual,
    DatosPersonalesEntrada,
    EstadoCuenta,
    FichaPersonal,
    InvitacionEntrada,
    InvitacionGestionada,
    OperacionEntrada,
    PaginaPersonal,
    Personal,
    ResultadoOperacion,
    RolesEntrada,
    RolPersonal,
)

router = APIRouter()
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]


# --- Sesión ---------------------------------------------------------------------


@router.post("/sesion/iniciar", tags=["sesión"])
async def iniciar_sesion(cliente: Cliente, token: Token, request_id: RequestId) -> CuentaActual:
    """Registra la sesión recién abierta en Auth y devuelve la cuenta."""
    return CuentaActual.model_validate(await cliente.rpc("sesion_iniciar", {}, token, request_id))


@router.post("/sesion/actividad", tags=["sesión"])
async def registrar_actividad(
    cliente: Cliente, token: Token, request_id: RequestId
) -> ActividadSesion:
    """Actividad humana (clic, tecla, escaneo): renueva el plazo de inactividad."""
    datos = await cliente.rpc("sesion_registrar_actividad", {}, token, request_id)
    return ActividadSesion.model_validate(datos)


@router.get("/sesion/yo", tags=["sesión"])
async def mi_cuenta(cliente: Cliente, token: Token, request_id: RequestId) -> CuentaActual:
    """Cuenta actual. No cuenta como actividad humana."""
    return CuentaActual.model_validate(await cliente.rpc("mi_cuenta", {}, token, request_id))


@router.post("/sesion/cerrar", status_code=status.HTTP_204_NO_CONTENT, tags=["sesión"])
async def cerrar_sesion(cliente: Cliente, token: Token, request_id: RequestId) -> Response:
    await cliente.rpc("sesion_cerrar", {}, token, request_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Personal --------------------------------------------------------------------


@router.get("/personal", tags=["personal"])
async def listar_personal(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    buscar: Annotated[str | None, Query(max_length=100)] = None,
    estado: EstadoCuenta | None = None,
    rol: RolPersonal | None = None,
    limite: Annotated[int, Query(ge=1, le=100)] = 50,
    desplazamiento: Annotated[int, Query(ge=0)] = 0,
) -> PaginaPersonal:
    datos = await cliente.rpc(
        "personal_listar",
        {
            "p_buscar": buscar,
            "p_estado": estado,
            "p_rol": rol,
            "p_limite": limite,
            "p_desplazamiento": desplazamiento,
        },
        token,
        request_id,
    )
    return PaginaPersonal.model_validate(datos)


@router.post("/personal", status_code=status.HTTP_201_CREATED, tags=["personal"])
async def invitar_personal(
    datos: InvitacionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Personal:
    redirigir_a = f"{get_settings().frontend_url.rstrip('/')}/activar"
    resultado = await service.invitar_personal(cliente, token, request_id, datos, redirigir_a)
    return Personal.model_validate(resultado)


@router.post("/personal/{cuenta_id}/invitacion/reenviar", tags=["personal"])
async def reenviar_invitacion(
    cuenta_id: UUID,
    datos: OperacionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> InvitacionGestionada:
    """N-172: la base registra el reenvío (y lo limita a uno por minuto); luego Auth envía el
    correo. Un reintento con la misma clave vuelve a enviarlo (al menos una vez)."""
    cliente.exigir_administracion_auth()
    resultado = await cliente.rpc(
        "personal_invitacion_reenviar",
        {"p_operation_id": str(datos.operation_id), "p_cuenta_id": str(cuenta_id)},
        token,
        request_id,
    )
    redirigir_a = f"{get_settings().frontend_url.rstrip('/')}/activar"
    await service.reenviar_correo(cliente, str(resultado["correo"]), redirigir_a, request_id)
    return InvitacionGestionada(cuenta_id=cuenta_id, estado="REENVIADA")


@router.post("/personal/{cuenta_id}/invitacion/cancelar", tags=["personal"])
async def cancelar_invitacion(
    cuenta_id: UUID,
    datos: CancelacionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> InvitacionGestionada:
    """N-171: la base borra la cuenta pendiente y su usuario de Auth en una sola transacción."""
    resultado = await cliente.rpc(
        "personal_invitacion_cancelar",
        {
            "p_operation_id": str(datos.operation_id),
            "p_cuenta_id": str(cuenta_id),
            "p_motivo": datos.motivo,
        },
        token,
        request_id,
    )
    return InvitacionGestionada.model_validate(resultado)


@router.patch("/personal/{cuenta_id}/estado", tags=["personal"])
async def cambiar_estado(
    cuenta_id: UUID,
    datos: CambioEstadoEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> Personal:
    resultado = await cliente.rpc(
        "personal_cambiar_estado",
        {
            "p_operation_id": str(datos.operation_id),
            "p_cuenta_id": str(cuenta_id),
            "p_estado": datos.estado,
            "p_motivo": datos.motivo,
        },
        token,
        request_id,
    )
    return Personal.model_validate(resultado)


@router.put("/personal/{cuenta_id}/roles", tags=["personal"])
async def actualizar_roles(
    cuenta_id: UUID,
    datos: RolesEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> Personal:
    resultado = await cliente.rpc(
        "personal_actualizar_roles",
        {
            "p_operation_id": str(datos.operation_id),
            "p_cuenta_id": str(cuenta_id),
            "p_roles": list(datos.roles),
            "p_motivo": datos.motivo,
        },
        token,
        request_id,
    )
    return Personal.model_validate(resultado)


@router.get("/personal/{cuenta_id}", tags=["personal"])
async def ficha_personal(
    cuenta_id: UUID, cliente: Cliente, token: Token, request_id: RequestId
) -> FichaPersonal:
    """El administrador abre cualquier ficha; el auxiliar, solo la suya (lo decide SQL)."""
    resultado = await cliente.rpc(
        "personal_obtener", {"p_cuenta_id": str(cuenta_id)}, token, request_id
    )
    return FichaPersonal.model_validate(resultado)


@router.patch("/personal/{cuenta_id}", tags=["personal"])
async def actualizar_datos(
    cuenta_id: UUID,
    datos: DatosPersonalesEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> Personal:
    resultado = await cliente.rpc(
        "personal_actualizar_datos",
        {
            "p_operation_id": str(datos.operation_id),
            "p_cuenta_id": str(cuenta_id),
            "p_nombres": datos.nombres,
            "p_apellidos": datos.apellidos,
            "p_motivo": datos.motivo,
        },
        token,
        request_id,
    )
    return Personal.model_validate(resultado)


# --- Operaciones -------------------------------------------------------------------


@router.get("/operaciones/{operation_id}", tags=["operaciones"])
async def resultado_operacion(
    operation_id: UUID, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoOperacion:
    """Resuelve un resultado «incierto»: si la operación se confirmó, devuelve su resultado."""
    resultado: Any = await cliente.rpc(
        "operacion_resultado", {"p_operation_id": str(operation_id)}, token, request_id
    )
    return ResultadoOperacion(confirmada=resultado is not None, resultado=resultado)
