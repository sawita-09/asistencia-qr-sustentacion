"""Rutas de la bandeja de vínculos (E3, F11b): ADMIN y AUXILIAR aprueban, rechazan y
revocan (matriz §5). Cada ruta reenvía a su RPC con el JWT del usuario (ADR-04); la
verificación, la regla de N-118 y la resolución simultánea (N-128) las decide SQL."""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import TypeAdapter

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.family.schemas import (
    ApoderadoDeEstudiante,
    AprobacionEntrada,
    BandejaVinculos,
    CierreEntrada,
    CorreccionApoderadoEntrada,
    DetalleVinculo,
    EstadoVinculo,
    MisDatos,
    Vinculo,
)

router = APIRouter(prefix="/vinculos", tags=["vínculos"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]
_apoderados = TypeAdapter(list[ApoderadoDeEstudiante])


@router.get("")
async def listar(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    estado: Annotated[EstadoVinculo | Literal["TODOS"], Query()] = "PENDIENTE",
    buscar: Annotated[str | None, Query(max_length=100)] = None,
    limite: Annotated[int, Query(ge=1, le=100)] = 50,
    desplazamiento: Annotated[int, Query(ge=0)] = 0,
    aula_id: UUID | None = None,
) -> BandejaVinculos:
    """Bandeja: pendientes de la más antigua a la más reciente (N-124). Con `aula_id`, las que
    coincidieron con esa aula (N-182)."""
    resultado = await cliente.rpc(
        "vinculos_listar",
        {
            "p_estado": None if estado == "TODOS" else estado,
            "p_busqueda": buscar,
            "p_limite": limite,
            "p_desplazamiento": desplazamiento,
            "p_aula_id": str(aula_id) if aula_id else None,
        },
        token,
        request_id,
    )
    return BandejaVinculos.model_validate(resultado)


@router.get("/contador")
async def contador(cliente: Cliente, token: Token, request_id: RequestId) -> dict[str, int]:
    """Solicitudes pendientes, para el menú (N-125)."""
    resultado = await cliente.rpc("vinculos_contador", {}, token, request_id)
    return {"pendientes": int(resultado["pendientes"])}


@router.get("/estudiante/{estudiante_id}")
async def apoderados_del_estudiante(
    estudiante_id: UUID, cliente: Cliente, token: Token, request_id: RequestId
) -> list[ApoderadoDeEstudiante]:
    """Apoderados aprobados y pendientes de un estudiante, para su ficha (N-129)."""
    resultado = await cliente.rpc(
        "estudiante_apoderados", {"p_estudiante_id": str(estudiante_id)}, token, request_id
    )
    return _apoderados.validate_python(resultado)


@router.get("/{vinculo_id}")
async def detalle(
    vinculo_id: UUID, cliente: Cliente, token: Token, request_id: RequestId
) -> DetalleVinculo:
    """Datos para decidir (N-126, N-127)."""
    resultado = await cliente.rpc(
        "vinculo_detalle", {"p_vinculo_id": str(vinculo_id)}, token, request_id
    )
    return DetalleVinculo.model_validate(resultado)


@router.post("/{vinculo_id}/aprobar")
async def aprobar(
    vinculo_id: UUID,
    datos: AprobacionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> Vinculo:
    """Aprueba indicando cómo se verificó al apoderado (N-120) y la autorización (N-223)."""
    resultado = await cliente.rpc(
        "vinculo_aprobar",
        {
            "p_operation_id": str(datos.operation_id),
            "p_vinculo_id": str(vinculo_id),
            "p_verificacion": datos.verificacion,
            "p_verificacion_otro": datos.verificacion_otro,
            "p_autorizacion_escrita": datos.autorizacion_escrita,
        },
        token,
        request_id,
    )
    return Vinculo.model_validate(resultado)


async def _cerrar(
    rpc: str,
    vinculo_id: UUID,
    datos: CierreEntrada,
    cliente: SupabaseClient,
    token: str,
    request_id: str,
) -> Vinculo:
    resultado = await cliente.rpc(
        rpc,
        {
            "p_operation_id": str(datos.operation_id),
            "p_vinculo_id": str(vinculo_id),
            "p_motivo": datos.motivo,
        },
        token,
        request_id,
    )
    return Vinculo.model_validate(resultado)


@router.post("/{vinculo_id}/rechazar")
async def rechazar(
    vinculo_id: UUID, datos: CierreEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Vinculo:
    """Rechaza una pendiente con motivo interno (N-121)."""
    return await _cerrar("vinculo_rechazar", vinculo_id, datos, cliente, token, request_id)


@router.post("/{vinculo_id}/revocar")
async def revocar(
    vinculo_id: UUID, datos: CierreEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Vinculo:
    """Revoca un vínculo aprobado con motivo interno; el acceso se corta ya (invariante 9)."""
    return await _cerrar("vinculo_revocar", vinculo_id, datos, cliente, token, request_id)


@router.post("/{vinculo_id}/corregir-apoderado")
async def corregir_apoderado(
    vinculo_id: UUID,
    datos: CorreccionApoderadoEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> MisDatos:
    """Corrige nombres, apellidos y documento del apoderado de esta solicitud, con motivo
    (N-213). Quién puede y sobre qué solicitudes lo decide SQL (N-118, N-210)."""
    resultado = await cliente.rpc(
        "apoderado_datos_corregir",
        {
            "p_operation_id": str(datos.operation_id),
            "p_vinculo_id": str(vinculo_id),
            "p_nombres": datos.nombres,
            "p_apellidos": datos.apellidos,
            "p_tipo_documento": datos.tipo_documento,
            "p_numero_documento": datos.numero_documento,
            "p_motivo": datos.motivo,
        },
        token,
        request_id,
    )
    return MisDatos.model_validate(resultado)
