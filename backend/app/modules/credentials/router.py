"""Rutas de los carnets. La emisión responde directamente el PDF: el servidor no
lo guarda (RF-QR-03) y el token en claro solo existe en ese archivo."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response
from pydantic import TypeAdapter

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.credentials import service
from app.modules.credentials.schemas import (
    Credencial,
    EmisionEntrada,
    ListadoCarnets,
    ResolucionCredencial,
    TokenEntrada,
)

router = APIRouter(tags=["carnets"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]
_historial = TypeAdapter(list[Credencial])


@router.post(
    "/credenciales",
    responses={200: {"content": {"application/pdf": {}}, "description": "PDF con los carnets"}},
)
async def emitir_carnets(
    datos: EmisionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Response:
    pdf, lote = await service.emitir_carnets(cliente, token, request_id, datos)
    fecha = str(lote["emitido_en"])[:10].replace("-", "")
    nombre = f"carnets-{fecha}-{str(lote['lote_id'])[:8]}.pdf"
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{nombre}"',
            "Cache-Control": "no-store",
            "X-Lote-Id": str(lote["lote_id"]),
            "X-Carnets": str(len(lote.get("emitidas", []))),
        },
    )


@router.get("/aulas/{aula_id}/credenciales")
async def listar_carnets(
    aula_id: UUID, cliente: Cliente, token: Token, request_id: RequestId
) -> ListadoCarnets:
    datos = await cliente.rpc("credenciales_listar", {"p_aula_id": str(aula_id)}, token, request_id)
    return ListadoCarnets.model_validate(datos)


@router.get("/estudiantes/{estudiante_id}/credenciales")
async def historial_carnets(
    estudiante_id: UUID, cliente: Cliente, token: Token, request_id: RequestId
) -> list[Credencial]:
    datos = await cliente.rpc(
        "credencial_historial", {"p_estudiante_id": str(estudiante_id)}, token, request_id
    )
    return _historial.validate_python(datos)


@router.post("/credenciales/resolver")
async def resolver_carnet(
    datos: TokenEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResolucionCredencial:
    """Token leído por cámara o lector → estudiante. Exige sesión de ADMIN o AUXILIAR (RF-QR-05)."""
    resultado = await cliente.rpc(
        "credencial_resolver", {"p_token": datos.token}, token, request_id
    )
    return ResolucionCredencial.model_validate(resultado)
