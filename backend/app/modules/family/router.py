"""Rutas de las cuentas de familia (E3, F11a).

- El registro y el aviso de privacidad son públicos: los atiende la API con su clave
  secreta, tras verificar el CAPTCHA (N-101). La base solo le permite esas funciones.
- El resumen y las solicitudes desde la sesión reenvían el JWT del usuario (ADR-04).
"""

from datetime import date
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import TypeAdapter

from app.core.config import get_settings
from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.family import service
from app.modules.family.captcha import SIN_PROXY, Captcha, huella_conexion, ip_cliente
from app.modules.family.schemas import (
    AvisoPrivacidad,
    DiaFamilia,
    HijoFamilia,
    MesFamilia,
    MisDatos,
    OperacionEntrada,
    RegistroEntrada,
    RegistroResultado,
    ResumenFamilia,
    Retiro,
    SolicitudEntrada,
    SolicitudResultado,
    TelefonoEntrada,
)

router = APIRouter(prefix="/familia", tags=["familia"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]
_hijos = TypeAdapter(list[HijoFamilia])


@router.get("/aviso-privacidad")
async def aviso_privacidad(cliente: Cliente, request_id: RequestId) -> AvisoPrivacidad:
    """Texto vigente del aviso de privacidad (N-115). Público."""
    cliente.exigir_administracion_auth()
    return AvisoPrivacidad.model_validate(
        await cliente.rpc_servicio("familia_aviso_privacidad", {}, request_id)
    )


@router.post("/registro", status_code=status.HTTP_201_CREATED)
async def registrar(
    datos: RegistroEntrada,
    request: Request,
    cliente: Cliente,
    captcha: Captcha,
    request_id: RequestId,
) -> RegistroResultado:
    """Registro público del apoderado con el primer hijo (N-98 a N-101). Público."""
    settings = get_settings()
    ip = ip_cliente(request, settings)
    # A Turnstile solo se le pasa una IP real (opcional para Cloudflare).
    await captcha.verificar(datos.captcha, None if ip == SIN_PROXY else ip, request_id)
    resultado = await service.registrar(
        cliente,
        request_id,
        datos,
        huella_conexion(ip, settings),
        f"{settings.frontend_url.rstrip('/')}/activar",
    )
    return RegistroResultado.model_validate(resultado)


@router.get("/resumen")
async def resumen(cliente: Cliente, token: Token, request_id: RequestId) -> ResumenFamilia:
    """Datos del apoderado y sus solicitudes (N-114)."""
    return ResumenFamilia.model_validate(
        await cliente.rpc("familia_resumen", {}, token, request_id)
    )


@router.post("/vinculos", status_code=status.HTTP_201_CREATED)
async def solicitar_vinculo(
    datos: SolicitudEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> SolicitudResultado:
    """Agregar un estudiante desde la sesión (N-102) o, para el personal, el primero (N-117)."""
    parametros: dict[str, Any] = {
        "p_operation_id": str(datos.operation_id),
        "p_estudiante": datos.estudiante,
        "p_fecha_nacimiento": datos.fecha_nacimiento.isoformat(),
        "p_grado": datos.grado,
        "p_seccion": datos.seccion,
        "p_parentesco": datos.parentesco,
        "p_parentesco_otro": datos.parentesco_otro,
        "p_tipo_documento": datos.tipo_documento,
        "p_numero_documento": datos.numero_documento,
        "p_telefono": datos.telefono,
        "p_privacidad_version": datos.privacidad_version,
    }
    resultado = await cliente.rpc("familia_solicitar_vinculo", parametros, token, request_id)
    service.traducir_estado(resultado)
    return SolicitudResultado.model_validate(resultado)


@router.post("/vinculos/{vinculo_id}/retirar")
async def retirar_vinculo(
    vinculo_id: UUID,
    datos: OperacionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> Retiro:
    """El apoderado retira su solicitud o su vínculo, sin motivo (N-122)."""
    resultado = await cliente.rpc(
        "familia_retirar_vinculo",
        {"p_operation_id": str(datos.operation_id), "p_vinculo_id": str(vinculo_id)},
        token,
        request_id,
    )
    return Retiro.model_validate(resultado)


@router.get("/mis-datos")
async def mis_datos(cliente: Cliente, token: Token, request_id: RequestId) -> MisDatos:
    """Los datos del apoderado (N-213)."""
    return MisDatos.model_validate(await cliente.rpc("familia_mis_datos", {}, token, request_id))


@router.post("/mis-datos/telefono")
async def cambiar_telefono(
    datos: TelefonoEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> MisDatos:
    """El apoderado cambia su celular (N-110, N-213); lo valida y normaliza SQL."""
    resultado = await cliente.rpc(
        "familia_telefono_cambiar",
        {"p_operation_id": str(datos.operation_id), "p_telefono": datos.telefono},
        token,
        request_id,
    )
    return MisDatos.model_validate(resultado)


@router.get("/estudiantes")
async def estudiantes(cliente: Cliente, token: Token, request_id: RequestId) -> list[HijoFamilia]:
    """Hijos con vínculo aprobado, su aula y su estado de hoy (N-141, N-142)."""
    return _hijos.validate_python(await cliente.rpc("familia_estudiantes", {}, token, request_id))


@router.get("/estudiantes/{estudiante_id}/mes")
async def mes(
    estudiante_id: UUID,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    mes: Annotated[date | None, Query()] = None,
) -> MesFamilia:
    """Un mes del año escolar actual con su resumen y el del año (N-138 a N-140)."""
    resultado = await cliente.rpc(
        "familia_mes",
        {"p_estudiante_id": str(estudiante_id), "p_mes": mes.isoformat() if mes else None},
        token,
        request_id,
    )
    return MesFamilia.model_validate(resultado)


@router.get("/estudiantes/{estudiante_id}/dia")
async def dia(
    estudiante_id: UUID,
    fecha: Annotated[date, Query()],
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> DiaFamilia:
    """Detalle de un día: clasificación, horas y movimientos (N-133)."""
    resultado = await cliente.rpc(
        "familia_dia",
        {"p_estudiante_id": str(estudiante_id), "p_fecha": fecha.isoformat()},
        token,
        request_id,
    )
    return DiaFamilia.model_validate(resultado)
