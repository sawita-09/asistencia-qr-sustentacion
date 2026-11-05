"""Rutas de las alertas tempranas de asistencia (F14, Base §6.16). Reenvían a sus RPC con
el JWT del usuario (ADR-04): la detección, quién ve qué (§5) y el ciclo de vida (N-206)
los decide SQL. El cálculo programado lo hace pg_cron dentro de la base (ADR-09)."""

from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.alerts.schemas import (
    Alerta,
    Bandeja,
    Configuracion,
    ConfiguracionEntrada,
    DescarteEntrada,
    EstadoAlerta,
    EstadoAlertas,
    NivelAlerta,
    RecalculoEntrada,
    ResultadoRecalculo,
    RevisionEntrada,
    TipoAlerta,
)

router = APIRouter(prefix="/asistencia/alertas", tags=["alertas"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]


def _parametros(**valores: Any) -> dict[str, Any]:
    return {
        clave: str(valor) if isinstance(valor, UUID) else valor for clave, valor in valores.items()
    }


@router.get("")
async def bandeja(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    estado: EstadoAlerta | Literal["TODAS"] = "ABIERTA",
    tipo: TipoAlerta | None = None,
    nivel: NivelAlerta | None = None,
    aula_id: UUID | None = None,
    estudiante_id: UUID | None = None,
    limite: Annotated[int, Query(ge=1, le=100)] = 50,
    desplazamiento: Annotated[int, Query(ge=0)] = 0,
) -> Bandeja:
    """Bandeja (RF-ALE-04): abiertas y ALTA primero; `abiertas` no depende de los filtros."""
    resultado = await cliente.rpc(
        "alertas_listar",
        _parametros(
            p_estado=None if estado == "TODAS" else estado,
            p_tipo=tipo,
            p_nivel=nivel,
            p_aula_id=aula_id,
            p_estudiante_id=estudiante_id,
            p_limite=limite,
            p_desplazamiento=desplazamiento,
        ),
        token,
        request_id,
    )
    return Bandeja.model_validate(resultado)


@router.get("/estado")
async def estado_del_calculo(
    cliente: Cliente, token: Token, request_id: RequestId
) -> EstadoAlertas:
    """Interruptor, parámetros (N-204) y últimas ejecuciones (N-207)."""
    return EstadoAlertas.model_validate(await cliente.rpc("alertas_estado", {}, token, request_id))


@router.get("/{alerta_id}")
async def detalle(alerta_id: UUID, cliente: Cliente, token: Token, request_id: RequestId) -> Alerta:
    """Detalle con las cifras completas y las acciones del actor (RF-ALE-03)."""
    resultado = await cliente.rpc(
        "alerta_detalle", _parametros(p_alerta_id=alerta_id), token, request_id
    )
    return Alerta.model_validate(resultado)


@router.post("/{alerta_id}/revisar")
async def revisar(
    alerta_id: UUID, datos: RevisionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Alerta:
    """Marcar revisada, con nota opcional (N-205)."""
    resultado = await cliente.rpc(
        "alerta_revisar",
        _parametros(p_operation_id=datos.operation_id, p_alerta_id=alerta_id, p_nota=datos.nota),
        token,
        request_id,
    )
    return Alerta.model_validate(resultado)


@router.post("/{alerta_id}/descartar")
async def descartar(
    alerta_id: UUID, datos: DescarteEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Alerta:
    """Descartar con motivo obligatorio (N-205)."""
    resultado = await cliente.rpc(
        "alerta_descartar",
        _parametros(
            p_operation_id=datos.operation_id, p_alerta_id=alerta_id, p_motivo=datos.motivo
        ),
        token,
        request_id,
    )
    return Alerta.model_validate(resultado)


@router.post("/recalcular")
async def recalcular(
    datos: RecalculoEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoRecalculo:
    """«Recalcular ahora» (N-207): la misma ejecución que pg_cron, con el actor."""
    resultado = await cliente.rpc(
        "alertas_recalcular", _parametros(p_operation_id=datos.operation_id), token, request_id
    )
    return ResultadoRecalculo.model_validate(resultado)


@router.post("/configuracion")
async def configurar(
    datos: ConfiguracionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Configuracion:
    """Activar o desactivar las alertas: solo el administrador, con motivo (N-207)."""
    resultado = await cliente.rpc(
        "alertas_configurar",
        _parametros(
            p_operation_id=datos.operation_id, p_activa=datos.activa, p_motivo=datos.motivo
        ),
        token,
        request_id,
    )
    return Configuracion.model_validate(resultado)
