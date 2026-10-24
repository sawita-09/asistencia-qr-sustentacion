"""Rutas HTTP de la organización escolar. Cada ruta reenvía a su RPC con el JWT
del usuario (ADR-04); la autorización y las reglas se deciden en SQL."""

from datetime import date
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import TypeAdapter

from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.school.schemas import (
    Anio,
    AnioEntrada,
    AsignacionDocente,
    AsignacionDocenteEntrada,
    AsignacionesCreadas,
    Aula,
    AulaEntrada,
    DiaEscolar,
    EliminarEntrada,
    EstadoAulaEntrada,
    ExcepcionCalendario,
    ExcepcionCalendarioEntrada,
    ExcepcionHorario,
    ExcepcionHorarioEntrada,
    FechasAnioEntrada,
    GradoCatalogo,
    HorarioEfectivo,
    HorarioVersion,
    HorarioVersionEntrada,
    Institucion,
    InstitucionEntrada,
    MesAbierto,
    SoloOperacion,
    TerminarAsignacionEntrada,
)

router = APIRouter()
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]

_anios = TypeAdapter(list[Anio])
_meses_abiertos = TypeAdapter(list[MesAbierto])
_grados = TypeAdapter(list[GradoCatalogo])
_aulas = TypeAdapter(list[Aula])
_excepciones_calendario = TypeAdapter(list[ExcepcionCalendario])
_versiones = TypeAdapter(list[HorarioVersion])
_excepciones_horario = TypeAdapter(list[ExcepcionHorario])
_asignaciones = TypeAdapter(list[AsignacionDocente])


def _iso(valor: Any) -> Any:
    """UUID, fechas y horas como texto para la API de datos; el resto, tal cual."""
    if isinstance(valor, UUID):
        return str(valor)
    return valor.isoformat() if hasattr(valor, "isoformat") else valor


def _parametros(**valores: Any) -> dict[str, Any]:
    return {clave: _iso(valor) for clave, valor in valores.items()}


# --- Años, grados y aulas ----------------------------------------------------------------


@router.get("/anios", tags=["organización"])
async def listar_anios(cliente: Cliente, token: Token, request_id: RequestId) -> list[Anio]:
    return _anios.validate_python(await cliente.rpc("anios_listar", {}, token, request_id))


@router.post("/anios", status_code=status.HTTP_201_CREATED, tags=["organización"])
async def crear_anio(
    datos: AnioEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Anio:
    resultado = await cliente.rpc(
        "anio_crear",
        _parametros(
            p_operation_id=datos.operation_id,
            p_anio=datos.anio,
            p_inicio=datos.inicio,
            p_fin=datos.fin,
        ),
        token,
        request_id,
    )
    return Anio.model_validate(resultado)


@router.post("/anios/{anio_id}/activar", tags=["organización"])
async def activar_anio(
    anio_id: UUID, datos: SoloOperacion, cliente: Cliente, token: Token, request_id: RequestId
) -> Anio:
    resultado = await cliente.rpc(
        "anio_activar",
        _parametros(p_operation_id=datos.operation_id, p_anio_id=anio_id),
        token,
        request_id,
    )
    return Anio.model_validate(resultado)


@router.post("/anios/{anio_id}/cerrar", tags=["organización"])
async def cerrar_anio(
    anio_id: UUID, datos: SoloOperacion, cliente: Cliente, token: Token, request_id: RequestId
) -> Anio:
    """Solo con todos sus meses cerrados (RF-ANO-01, E-19); lo decide la RPC."""
    resultado = await cliente.rpc(
        "anio_cerrar",
        _parametros(p_operation_id=datos.operation_id, p_anio_id=anio_id),
        token,
        request_id,
    )
    return Anio.model_validate(resultado)


@router.post("/anios/{anio_id}/reabrir", tags=["organización"])
async def reabrir_anio(
    anio_id: UUID, datos: EliminarEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Anio:
    """Solo el administrador, con motivo; sus meses siguen cerrados (§7.9)."""
    resultado = await cliente.rpc(
        "anio_reabrir",
        _parametros(p_operation_id=datos.operation_id, p_anio_id=anio_id, p_motivo=datos.motivo),
        token,
        request_id,
    )
    return Anio.model_validate(resultado)


@router.get("/anios/{anio_id}/meses-abiertos", tags=["organización"])
async def meses_abiertos(
    anio_id: UUID, cliente: Cliente, token: Token, request_id: RequestId
) -> list[MesAbierto]:
    return _meses_abiertos.validate_python(
        await cliente.rpc("anio_meses_abiertos", _parametros(p_anio_id=anio_id), token, request_id)
    )


@router.patch("/anios/{anio_id}/fechas", tags=["organización"])
async def actualizar_fechas_anio(
    anio_id: UUID,
    datos: FechasAnioEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> Anio:
    resultado = await cliente.rpc(
        "anio_actualizar_fechas",
        _parametros(
            p_operation_id=datos.operation_id,
            p_anio_id=anio_id,
            p_inicio=datos.inicio,
            p_fin=datos.fin,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return Anio.model_validate(resultado)


@router.get("/grados", tags=["organización"])
async def listar_grados(
    cliente: Cliente, token: Token, request_id: RequestId
) -> list[GradoCatalogo]:
    return _grados.validate_python(await cliente.rpc("grados_listar", {}, token, request_id))


@router.get("/anios/{anio_id}/aulas", tags=["organización"])
async def listar_aulas(
    anio_id: UUID, cliente: Cliente, token: Token, request_id: RequestId
) -> list[Aula]:
    resultado = await cliente.rpc("aulas_listar", _parametros(p_anio_id=anio_id), token, request_id)
    return _aulas.validate_python(resultado)


@router.post("/aulas", status_code=status.HTTP_201_CREATED, tags=["organización"])
async def crear_aula(
    datos: AulaEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Aula:
    resultado = await cliente.rpc(
        "aula_crear",
        _parametros(
            p_operation_id=datos.operation_id,
            p_anio_id=datos.anio_id,
            p_grado=datos.grado,
            p_seccion=datos.seccion,
        ),
        token,
        request_id,
    )
    return Aula.model_validate(resultado)


@router.patch("/aulas/{aula_id}/estado", tags=["organización"])
async def cambiar_estado_aula(
    aula_id: UUID,
    datos: EstadoAulaEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> Aula:
    resultado = await cliente.rpc(
        "aula_cambiar_estado",
        _parametros(
            p_operation_id=datos.operation_id,
            p_aula_id=aula_id,
            p_estado=datos.estado,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return Aula.model_validate(resultado)


# --- Calendario ---------------------------------------------------------------------------


@router.get("/anios/{anio_id}/calendario", tags=["calendario"])
async def listar_calendario(
    anio_id: UUID,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    desde: date | None = None,
    hasta: date | None = None,
) -> list[ExcepcionCalendario]:
    resultado = await cliente.rpc(
        "calendario_listar",
        _parametros(p_anio_id=anio_id, p_desde=desde, p_hasta=hasta),
        token,
        request_id,
    )
    return _excepciones_calendario.validate_python(resultado)


@router.post("/calendario/excepciones", status_code=status.HTTP_201_CREATED, tags=["calendario"])
async def crear_excepcion_calendario(
    datos: ExcepcionCalendarioEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ExcepcionCalendario:
    resultado = await cliente.rpc(
        "calendario_excepcion_crear",
        _parametros(
            p_operation_id=datos.operation_id,
            p_anio_id=datos.anio_id,
            p_fecha=datos.fecha,
            p_alcance=datos.alcance,
            p_grado=datos.grado,
            p_aula_id=datos.aula_id,
            p_tipo=datos.tipo,
            p_hora_interrupcion=datos.hora_interrupcion,
            p_motivo=datos.motivo,
            p_categoria=datos.categoria,
        ),
        token,
        request_id,
    )
    return ExcepcionCalendario.model_validate(resultado)


@router.post("/calendario/excepciones/{excepcion_id}/eliminar", tags=["calendario"])
async def eliminar_excepcion_calendario(
    excepcion_id: UUID,
    datos: EliminarEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> ExcepcionCalendario:
    resultado = await cliente.rpc(
        "calendario_excepcion_eliminar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_excepcion_id=excepcion_id,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return ExcepcionCalendario.model_validate(resultado)


@router.get("/aulas/{aula_id}/dia", tags=["calendario"])
async def consultar_dia(
    aula_id: UUID,
    fecha: Annotated[date, Query()],
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> DiaEscolar:
    resultado = await cliente.rpc(
        "calendario_dia", _parametros(p_aula_id=aula_id, p_fecha=fecha), token, request_id
    )
    return DiaEscolar.model_validate(resultado)


# --- Horarios ---------------------------------------------------------------------------


@router.get("/horarios/versiones", tags=["horarios"])
async def listar_versiones_horario(
    cliente: Cliente, token: Token, request_id: RequestId
) -> list[HorarioVersion]:
    resultado = await cliente.rpc("horario_versiones_listar", {}, token, request_id)
    return _versiones.validate_python(resultado)


@router.post("/horarios/versiones", status_code=status.HTTP_201_CREATED, tags=["horarios"])
async def crear_version_horario(
    datos: HorarioVersionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> HorarioVersion:
    resultado = await cliente.rpc(
        "horario_version_crear",
        _parametros(
            p_operation_id=datos.operation_id,
            p_apertura=datos.apertura,
            p_entrada=datos.entrada,
            p_tolerancia_minutos=datos.tolerancia_minutos,
            p_limite_qr=datos.limite_qr,
            p_salida_regular=datos.salida_regular,
            p_fin_salida=datos.fin_salida,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return HorarioVersion.model_validate(resultado)


@router.get("/anios/{anio_id}/horarios/excepciones", tags=["horarios"])
async def listar_excepciones_horario(
    anio_id: UUID,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    desde: date | None = None,
    hasta: date | None = None,
) -> list[ExcepcionHorario]:
    resultado = await cliente.rpc(
        "horario_excepciones_listar",
        _parametros(p_anio_id=anio_id, p_desde=desde, p_hasta=hasta),
        token,
        request_id,
    )
    return _excepciones_horario.validate_python(resultado)


@router.post("/horarios/excepciones", status_code=status.HTTP_201_CREATED, tags=["horarios"])
async def crear_excepcion_horario(
    datos: ExcepcionHorarioEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> ExcepcionHorario:
    resultado = await cliente.rpc(
        "horario_excepcion_crear",
        _parametros(
            p_operation_id=datos.operation_id,
            p_anio_id=datos.anio_id,
            p_fecha=datos.fecha,
            p_alcance=datos.alcance,
            p_grado=datos.grado,
            p_aula_id=datos.aula_id,
            p_apertura=datos.apertura,
            p_entrada=datos.entrada,
            p_tolerancia_minutos=datos.tolerancia_minutos,
            p_limite_qr=datos.limite_qr,
            p_salida_regular=datos.salida_regular,
            p_fin_salida=datos.fin_salida,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return ExcepcionHorario.model_validate(resultado)


@router.post("/horarios/excepciones/{excepcion_id}/eliminar", tags=["horarios"])
async def eliminar_excepcion_horario(
    excepcion_id: UUID,
    datos: EliminarEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> ExcepcionHorario:
    resultado = await cliente.rpc(
        "horario_excepcion_eliminar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_excepcion_id=excepcion_id,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return ExcepcionHorario.model_validate(resultado)


@router.get("/aulas/{aula_id}/horario", tags=["horarios"])
async def consultar_horario_efectivo(
    aula_id: UUID,
    fecha: Annotated[date, Query()],
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> HorarioEfectivo:
    resultado = await cliente.rpc(
        "horario_efectivo_consultar",
        _parametros(p_aula_id=aula_id, p_fecha=fecha),
        token,
        request_id,
    )
    return HorarioEfectivo.model_validate(resultado)


# --- Institución ----------------------------------------------------------------------------


@router.get("/institucion", tags=["institución"])
async def consultar_institucion(
    cliente: Cliente, token: Token, request_id: RequestId
) -> Institucion:
    resultado = await cliente.rpc("institucion_consultar", {}, token, request_id)
    return Institucion.model_validate(resultado)


@router.patch("/institucion", tags=["institución"])
async def actualizar_institucion(
    datos: InstitucionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Institucion:
    resultado = await cliente.rpc(
        "institucion_actualizar",
        {
            "p_operation_id": str(datos.operation_id),
            # Solo los campos enviados: los demás se conservan en la base.
            "p_datos": datos.datos.model_dump(exclude_none=True),
            "p_motivo": datos.motivo,
        },
        token,
        request_id,
    )
    return Institucion.model_validate(resultado)


# --- Asignaciones docentes -------------------------------------------------------------------


@router.get("/anios/{anio_id}/asignaciones-docentes", tags=["docentes"])
async def listar_asignaciones_docentes(
    anio_id: UUID,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    aula_id: UUID | None = None,
    cuenta_id: UUID | None = None,
) -> list[AsignacionDocente]:
    resultado = await cliente.rpc(
        "asignaciones_docentes_listar",
        _parametros(p_anio_id=anio_id, p_aula_id=aula_id, p_cuenta_id=cuenta_id),
        token,
        request_id,
    )
    return _asignaciones.validate_python(resultado)


@router.get("/asignaciones-docentes/mias", tags=["docentes"])
async def mis_asignaciones_docentes(
    cliente: Cliente, token: Token, request_id: RequestId
) -> list[AsignacionDocente]:
    resultado = await cliente.rpc("mis_asignaciones_docentes", {}, token, request_id)
    return _asignaciones.validate_python(resultado)


@router.post("/asignaciones-docentes", status_code=status.HTTP_201_CREATED, tags=["docentes"])
async def crear_asignaciones_docentes(
    datos: AsignacionDocenteEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> AsignacionesCreadas:
    resultado = await cliente.rpc(
        "asignaciones_docentes_crear",
        _parametros(
            p_operation_id=datos.operation_id,
            p_cuenta_id=datos.cuenta_id,
            p_aula_ids=[str(a) for a in datos.aula_ids],
            p_tipo=datos.tipo,
            p_inicio=datos.inicio,
            p_fin=datos.fin,
        ),
        token,
        request_id,
    )
    return AsignacionesCreadas.model_validate(resultado)


@router.post("/asignaciones-docentes/{asignacion_id}/terminar", tags=["docentes"])
async def terminar_asignacion_docente(
    asignacion_id: UUID,
    datos: TerminarAsignacionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
) -> AsignacionDocente:
    resultado = await cliente.rpc(
        "asignacion_docente_terminar",
        _parametros(
            p_operation_id=datos.operation_id,
            p_asignacion_id=asignacion_id,
            p_fin=datos.fin,
            p_motivo=datos.motivo,
        ),
        token,
        request_id,
    )
    return AsignacionDocente.model_validate(resultado)
