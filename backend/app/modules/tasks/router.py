"""Rutas de las tareas automáticas (F10d). Reenvían a sus RPC con el JWT del usuario
(ADR-04); permisos, horas y ejecución los decide SQL. La ejecución periódica la hace
pg_cron dentro de la base de datos, no esta API (ADR-09)."""

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.tasks.schemas import (
    ConfiguracionEntrada,
    EjecutarEntrada,
    EstadoTareas,
    ResultadoEjecucion,
    Tarea,
    TareaConfiguracion,
)

router = APIRouter(prefix="/tareas-automaticas", tags=["tareas automáticas"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]


def _parametros(**valores: Any) -> dict[str, Any]:
    return {
        clave: str(valor) if isinstance(valor, UUID) else valor for clave, valor in valores.items()
    }


@router.get("")
async def estado(cliente: Cliente, token: Token, request_id: RequestId) -> EstadoTareas:
    """Configuración, horario efectivo de hoy y últimas ejecuciones (RF-ORG-09)."""
    return EstadoTareas.model_validate(
        await cliente.rpc("tareas_automaticas_estado", {}, token, request_id)
    )


@router.post("/{tarea}/configuracion")
async def configurar(
    tarea: Tarea, datos: ConfiguracionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> TareaConfiguracion:
    """Activa o desactiva una tarea y cambia sus minutos, con motivo (N-80)."""
    resultado = await cliente.rpc(
        "tarea_configurar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_tarea=tarea,
            p_activa=datos.activa,
            p_minutos=datos.minutos,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return TareaConfiguracion.model_validate(resultado)


@router.post("/ejecutar")
async def ejecutar_ahora(
    datos: EjecutarEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoEjecucion:
    """«Ejecutar ahora»: solo el administrador (N-80)."""
    resultado = await cliente.rpc(
        "tareas_automaticas_ejecutar",
        _parametros(p_operation_id=datos.operation_id),
        token,
        request_id,
    )
    return ResultadoEjecucion.model_validate(resultado)
