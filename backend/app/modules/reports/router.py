"""Rutas del reporte mensual: los datos (para la pantalla) y el Excel. Ambos
salen de la misma RPC (§9.4); permisos y versiones los decide SQL."""

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.reports.excel import construir_excel, nombre_archivo
from app.modules.reports.schemas import ReporteMensual

router = APIRouter(prefix="/reportes", tags=["reportes"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]
Alcance = Literal["AULA", "GRADO", "SECUNDARIA"]
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


async def _datos(
    cliente: SupabaseClient,
    token: str,
    request_id: str,
    mes: date,
    alcance: Alcance,
    aula_id: UUID | None,
    grado: int | None,
) -> ReporteMensual:
    resultado = await cliente.rpc(
        "reporte_mensual",
        {
            "p_mes": mes.isoformat(),
            "p_alcance": alcance,
            "p_aula_id": str(aula_id) if aula_id else None,
            "p_grado": grado,
        },
        token,
        request_id,
    )
    return ReporteMensual.model_validate(resultado)


@router.get("/mensual")
async def reporte_mensual(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    mes: date,
    alcance: Alcance,
    aula_id: UUID | None = None,
    grado: Annotated[int | None, Query(ge=1, le=5)] = None,
) -> ReporteMensual:
    return await _datos(cliente, token, request_id, mes, alcance, aula_id, grado)


@router.get("/mensual/excel")
async def reporte_mensual_excel(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    mes: date,
    alcance: Alcance,
    aula_id: UUID | None = None,
    grado: Annotated[int | None, Query(ge=1, le=5)] = None,
) -> Response:
    """Una hoja por aula (N-31); «PRELIMINAR» en el título y el nombre si el mes está abierto."""
    datos = await _datos(cliente, token, request_id, mes, alcance, aula_id, grado)
    return Response(
        content=construir_excel(datos),
        media_type=XLSX,
        headers={
            "Content-Disposition": f'attachment; filename="{nombre_archivo(datos, alcance)}"',
            "Cache-Control": "no-store",
        },
    )
