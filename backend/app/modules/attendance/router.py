"""Rutas de la asistencia del día (Corte 1). Cada ruta reenvía a su RPC con el
JWT del usuario (ADR-04); la autorización, las ventanas y la clasificación
las decide SQL."""

from datetime import date
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status
from pydantic import TypeAdapter

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.attendance.excel import construir_excel_relacion, nombre_archivo_relacion
from app.modules.attendance.schemas import (
    AlcanceCierre,
    CierreAulasEntrada,
    CierreEntrada,
    CierresPendientes,
    DeshacerCierreEntrada,
    IngresoManualEntrada,
    IngresoQrEntrada,
    MotivoManual,
    RelacionDiaria,
    ResultadoAsistencia,
    ResultadoCierre,
    ResultadoCierreAulas,
    ResultadoDeshacerCierre,
    SalidaManualEntrada,
    SalidaQrEntrada,
)

router = APIRouter(prefix="/asistencia", tags=["asistencia"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]
_motivos = TypeAdapter(list[MotivoManual])


def _texto(valor: Any) -> Any:
    if isinstance(valor, UUID):
        return str(valor)
    return valor.isoformat() if hasattr(valor, "isoformat") else valor


def _parametros(**valores: Any) -> dict[str, Any]:
    return {clave: _texto(valor) for clave, valor in valores.items()}


def _parametros_qr(datos: IngresoQrEntrada | SalidaQrEntrada) -> dict[str, Any]:
    """La hora del dispositivo solo viaja si la lectura viene de la cola (N-196); en línea
    la RPC usa la hora del servidor."""
    parametros = _parametros(p_operation_id=datos.operation_id, p_token=datos.token)
    if datos.hora_dispositivo is not None:
        parametros["p_hora_dispositivo"] = datos.hora_dispositivo.isoformat()
    return parametros


@router.post("/ingresos/qr", status_code=status.HTTP_201_CREATED)
async def ingreso_qr(
    datos: IngresoQrEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoAsistencia:
    """Escaneo de ingreso. El servidor decide hora, ventana y clasificación (RF-ASI-03)."""
    resultado = await cliente.rpc(
        "asistencia_ingreso_qr",
        _parametros_qr(datos),
        token,
        request_id,
    )
    return ResultadoAsistencia.model_validate(resultado)


@router.post("/ingresos/manual", status_code=status.HTTP_201_CREATED)
async def ingreso_manual(
    datos: IngresoManualEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoAsistencia:
    resultado = await cliente.rpc(
        "asistencia_ingreso_manual",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=datos.estudiante_id,
            p_fecha=datos.fecha,
            p_clasificacion=datos.clasificacion,
            p_hora_observada=datos.hora_observada,
            p_motivo_codigo=datos.motivo_codigo,
            p_nota=datos.nota,
        ),
        token,
        request_id,
    )
    return ResultadoAsistencia.model_validate(resultado)


@router.post("/salidas/qr", status_code=status.HTTP_201_CREATED)
async def salida_qr(
    datos: SalidaQrEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoAsistencia:
    resultado = await cliente.rpc(
        "asistencia_salida_qr",
        _parametros_qr(datos),
        token,
        request_id,
    )
    return ResultadoAsistencia.model_validate(resultado)


@router.post("/salidas/manual", status_code=status.HTTP_201_CREATED)
async def salida_manual(
    datos: SalidaManualEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoAsistencia:
    resultado = await cliente.rpc(
        "asistencia_salida_manual",
        _parametros(
            p_operation_id=datos.operation_id,
            p_estudiante_id=datos.estudiante_id,
            p_fecha=datos.fecha,
            p_hora_observada=datos.hora_observada,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return ResultadoAsistencia.model_validate(resultado)


@router.get("/motivos")
async def motivos_manuales(
    cliente: Cliente, token: Token, request_id: RequestId
) -> list[MotivoManual]:
    return _motivos.validate_python(
        await cliente.rpc("motivos_registro_manual", {}, token, request_id)
    )


@router.get("/cierres/vista-previa")
async def vista_previa_cierre(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    alcance: AlcanceCierre,
    fecha: date,
    aula_id: UUID | None = None,
    grado: Annotated[int | None, Query(ge=1, le=5)] = None,
) -> ResultadoCierre:
    resultado = await cliente.rpc(
        "cierre_diario_vista_previa",
        _parametros(p_alcance=alcance, p_fecha=fecha, p_aula_id=aula_id, p_grado=grado),
        token,
        request_id,
    )
    return ResultadoCierre.model_validate(resultado)


@router.post("/cierres", status_code=status.HTTP_201_CREATED)
async def ejecutar_cierre(
    datos: CierreEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoCierre:
    resultado = await cliente.rpc(
        "cierre_diario_ejecutar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_alcance=datos.alcance,
            p_fecha=datos.fecha,
            p_aula_id=datos.aula_id,
            p_grado=datos.grado,
        ),
        token,
        request_id,
    )
    return ResultadoCierre.model_validate(resultado)


@router.post("/cierres/aulas", status_code=status.HTTP_201_CREATED)
async def ejecutar_cierre_por_aulas(
    datos: CierreAulasEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoCierreAulas:
    """Las aulas marcadas con casillas (N-185): cada una por separado, con su informe."""
    resultado = await cliente.rpc(
        "cierre_diario_ejecutar_aulas",
        _parametros(
            p_operation_id=datos.operation_id,
            p_fecha=datos.fecha,
            p_aula_ids=[str(a) for a in datos.aula_ids],
        ),
        token,
        request_id,
    )
    return ResultadoCierreAulas.model_validate(resultado)


@router.post("/cierres/deshacer")
async def deshacer_cierre(
    datos: DeshacerCierreEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ResultadoDeshacerCierre:
    """Solo el administrador, con motivo: las F y J del cierre vuelven a pendiente (RF-ASI-13)."""
    resultado = await cliente.rpc(
        "cierre_diario_deshacer",
        _parametros(
            p_operation_id=datos.operation_id,
            p_aula_id=datos.aula_id,
            p_fecha=datos.fecha,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return ResultadoDeshacerCierre.model_validate(resultado)


@router.get("/cierres/pendientes")
async def cierres_pendientes(
    cliente: Cliente, token: Token, request_id: RequestId, fecha: date | None = None
) -> CierresPendientes:
    resultado = await cliente.rpc(
        "cierres_pendientes", _parametros(p_fecha=fecha), token, request_id
    )
    return CierresPendientes.model_validate(resultado)


XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


@router.get("/relacion/excel")
async def relacion_diaria_excel(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    fecha: date,
    aula_id: UUID | None = None,
    grado: Annotated[int | None, Query(ge=1, le=5)] = None,
) -> Response:
    """La misma relación, en Excel por hojas (N-183). Lo que ve cada rol lo decide SQL."""
    resultado = await cliente.rpc(
        "relacion_diaria",
        _parametros(p_fecha=fecha, p_aula_id=aula_id, p_grado=grado),
        token,
        request_id,
    )
    datos = RelacionDiaria.model_validate(resultado)
    return Response(
        content=construir_excel_relacion(datos),
        media_type=XLSX,
        headers={
            "Content-Disposition": f'attachment; filename="{nombre_archivo_relacion(datos)}"',
            "Cache-Control": "no-store",
        },
    )


@router.get("/relacion")
async def relacion_diaria(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    fecha: date,
    aula_id: UUID | None = None,
    grado: Annotated[int | None, Query(ge=1, le=5)] = None,
) -> RelacionDiaria:
    resultado = await cliente.rpc(
        "relacion_diaria",
        _parametros(p_fecha=fecha, p_aula_id=aula_id, p_grado=grado),
        token,
        request_id,
    )
    return RelacionDiaria.model_validate(resultado)
