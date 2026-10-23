"""Rutas de las incidencias docentes (E2, F10e). Cada ruta reenvía a su RPC con el JWT
del usuario (ADR-04); quién ve, crea, asume, reasigna o resuelve lo decide SQL (§5)."""

from datetime import date
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.incidents.schemas import (
    Advertencias,
    AsumirEntrada,
    CancelacionEntrada,
    Contador,
    DetalleIncidencia,
    DuplicadosEntrada,
    EdicionEntrada,
    EstadoIncidencia,
    Incidencia,
    IncidenciaEntrada,
    ListaIncidencias,
    NotaEntrada,
    Opciones,
    ReasignacionEntrada,
    ResolucionEntrada,
    ResultadoIncidencia,
    Vista,
)

router = APIRouter(prefix="/incidencias", tags=["incidencias"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]


def _texto(valor: Any) -> Any:
    if isinstance(valor, UUID):
        return str(valor)
    if isinstance(valor, list):
        return [_texto(v) for v in valor]
    return valor.isoformat() if hasattr(valor, "isoformat") else valor


def _parametros(**valores: Any) -> dict[str, Any]:
    return {clave: _texto(valor) for clave, valor in valores.items()}


def _caso(datos: EdicionEntrada) -> dict[str, Any]:
    return _parametros(
        p_operation_id=datos.operation_id,
        p_estudiantes=datos.estudiantes,
        p_curso=datos.curso,
        p_fecha=datos.fecha,
        p_hora=datos.hora,
        p_observacion=datos.observacion,
        p_para_todos=datos.para_todos,
        p_destinatarios=datos.destinatarios,
    )


@router.get("")
async def listar(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    vista: Annotated[Vista | None, Query()] = None,
    estado: Annotated[EstadoIncidencia | None, Query()] = None,
) -> ListaIncidencias:
    """Todas (administrador), las recibidas (auxiliar) o las propias (docente) (§5)."""
    resultado = await cliente.rpc(
        "incidencias_listar", _parametros(p_vista=vista, p_estado=estado), token, request_id
    )
    return ListaIncidencias.model_validate(resultado)


@router.get("/contador")
async def contador(cliente: Cliente, token: Token, request_id: RequestId) -> Contador:
    """Pendientes que el auxiliar puede asumir, para el menú (N-93)."""
    return Contador.model_validate(await cliente.rpc("incidencias_contador", {}, token, request_id))


@router.get("/opciones")
async def opciones(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    fecha: Annotated[date | None, Query()] = None,
) -> Opciones:
    """Aulas del docente en esa fecha con sus estudiantes, y auxiliares activos."""
    resultado = await cliente.rpc(
        "incidencia_opciones", _parametros(p_fecha=fecha), token, request_id
    )
    return Opciones.model_validate(resultado)


@router.post("/duplicados")
async def duplicados(
    datos: DuplicadosEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Advertencias:
    """Aviso previo de posible duplicado mientras se llena el formulario (N-92)."""
    resultado = await cliente.rpc(
        "incidencia_duplicados",
        _parametros(
            p_aula_id=datos.aula_id,
            p_fecha=datos.fecha,
            p_estudiantes=datos.estudiantes,
            p_incidencia_id=datos.incidencia_id,
        ),
        token,
        request_id,
    )
    return Advertencias.model_validate(resultado)


@router.post("", status_code=status.HTTP_201_CREATED)
async def crear(
    datos: IncidenciaEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoIncidencia:
    """El docente reporta a uno o varios estudiantes de su aula (RF-INC-01)."""
    resultado = await cliente.rpc(
        "incidencia_crear",
        _caso(datos) | _parametros(p_aula_id=datos.aula_id),
        token,
        request_id,
    )
    return ResultadoIncidencia.model_validate(resultado)


@router.get("/{incidencia_id}")
async def detalle(
    incidencia_id: UUID, cliente: Cliente, token: Token, request_id: RequestId
) -> DetalleIncidencia:
    """El caso con su historial y las acciones de la cuenta."""
    resultado = await cliente.rpc(
        "incidencia_detalle", _parametros(p_incidencia_id=incidencia_id), token, request_id
    )
    return DetalleIncidencia.model_validate(resultado)


@router.post("/{incidencia_id}/editar")
async def editar(
    incidencia_id: UUID,
    datos: EdicionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> ResultadoIncidencia:
    """El autor cambia el caso mientras está pendiente; nunca el aula (N-91)."""
    resultado = await cliente.rpc(
        "incidencia_editar",
        _caso(datos) | _parametros(p_incidencia_id=incidencia_id),
        token,
        request_id,
    )
    return ResultadoIncidencia.model_validate(resultado)


@router.post("/{incidencia_id}/nota")
async def anadir_nota(
    incidencia_id: UUID, datos: NotaEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Incidencia:
    """El autor añade información mientras el caso está en atención (RF-INC-03)."""
    resultado = await cliente.rpc(
        "incidencia_anadir_nota",
        _parametros(
            p_operation_id=datos.operation_id, p_incidencia_id=incidencia_id, p_texto=datos.texto
        ),
        token,
        request_id,
    )
    return Incidencia.model_validate(resultado)


@router.post("/{incidencia_id}/cancelar")
async def cancelar(
    incidencia_id: UUID,
    datos: CancelacionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> Incidencia:
    """El autor cancela con motivo mientras está pendiente (N-90)."""
    resultado = await cliente.rpc(
        "incidencia_cancelar",
        _parametros(
            p_operation_id=datos.operation_id, p_incidencia_id=incidencia_id, p_motivo=datos.motivo
        ),
        token,
        request_id,
    )
    return Incidencia.model_validate(resultado)


@router.post("/{incidencia_id}/asumir")
async def asumir(
    incidencia_id: UUID, datos: AsumirEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Incidencia:
    """Un auxiliar destinatario pasa a ser el único responsable (RF-INC-02, N-88)."""
    resultado = await cliente.rpc(
        "incidencia_asumir",
        _parametros(p_operation_id=datos.operation_id, p_incidencia_id=incidencia_id),
        token,
        request_id,
    )
    return Incidencia.model_validate(resultado)


@router.post("/{incidencia_id}/reasignar")
async def reasignar(
    incidencia_id: UUID,
    datos: ReasignacionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> Incidencia:
    """El administrador o el responsable la pasan a otro auxiliar, con motivo (N-89)."""
    resultado = await cliente.rpc(
        "incidencia_reasignar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_incidencia_id=incidencia_id,
            p_cuenta_id=datos.cuenta_id,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return Incidencia.model_validate(resultado)


@router.post("/{incidencia_id}/resolver")
async def resolver(
    incidencia_id: UUID,
    datos: ResolucionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> Incidencia:
    """Solo el responsable actual, con el resultado (RF-INC-02, Q50)."""
    resultado = await cliente.rpc(
        "incidencia_resolver",
        _parametros(
            p_operation_id=datos.operation_id,
            p_incidencia_id=incidencia_id,
            p_resultado=datos.resultado,
        ),
        token,
        request_id,
    )
    return Incidencia.model_validate(resultado)
