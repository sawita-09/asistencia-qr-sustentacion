"""Rutas del reporte mensual: los datos (para la pantalla) y el Excel. Ambos
salen de la misma RPC (§9.4); permisos y versiones los decide SQL."""

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from pydantic import StringConstraints

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.reports.excel import construir_excel, nombre_archivo
from app.modules.reports.schemas import Actividad, Estadisticas, PaginaAuditoria, ReporteMensual

router = APIRouter(prefix="/reportes", tags=["reportes"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]
Alcance = Literal["AULA", "GRADO", "SECUNDARIA"]
# Tema de la auditoría: lo que va antes del punto en el código de la acción.
Tema = Annotated[str, StringConstraints(pattern=r"^[a-z_]{2,40}$")]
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


@router.get("/estadisticas")
async def estadisticas(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    desde: date,
    hasta: date,
    alcance: Alcance,
    aula_id: UUID | None = None,
    grado: Annotated[int | None, Query(ge=1, le=5)] = None,
) -> Estadisticas:
    """Conteos y % de asistencia (RF-REP-05/06); el alcance permitido lo decide SQL (§5)."""
    resultado = await cliente.rpc(
        "estadisticas",
        {
            "p_desde": desde.isoformat(),
            "p_hasta": hasta.isoformat(),
            "p_alcance": alcance,
            "p_aula_id": str(aula_id) if aula_id else None,
            "p_grado": grado,
        },
        token,
        request_id,
    )
    return Estadisticas.model_validate(resultado)


@router.get("/actividad")
async def actividad(
    cliente: Cliente, token: Token, request_id: RequestId, desde: date, hasta: date
) -> Actividad:
    resultado = await cliente.rpc(
        "actividad_resumen",
        {"p_desde": desde.isoformat(), "p_hasta": hasta.isoformat()},
        token,
        request_id,
    )
    return Actividad.model_validate(resultado)


@router.get("/auditoria")
async def auditoria(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    desde: date,
    hasta: date,
    tema: Annotated[list[Tema] | None, Query(max_length=40)] = None,
    actor_id: UUID | None = None,
    sistema: bool = False,
    entidad: Annotated[str | None, Query(max_length=62)] = None,
    entidad_id: Annotated[str | None, Query(max_length=80)] = None,
    limite: Annotated[int, Query(ge=1, le=100)] = 50,
    desplazamiento: Annotated[int, Query(ge=0)] = 0,
) -> PaginaAuditoria:
    """Temas, persona y procesos automáticos (N-176). El auxiliar solo ve lo
    suyo: si pide a otra persona, la RPC responde 403."""
    resultado = await cliente.rpc(
        "auditoria_consultar",
        {
            "p_desde": desde.isoformat(),
            "p_hasta": hasta.isoformat(),
            "p_temas": tema or None,
            "p_actor_id": str(actor_id) if actor_id else None,
            "p_solo_sistema": sistema,
            "p_entidad": entidad,
            "p_entidad_id": entidad_id,
            "p_limite": limite,
            "p_desplazamiento": desplazamiento,
        },
        token,
        request_id,
    )
    return PaginaAuditoria.model_validate(resultado)
