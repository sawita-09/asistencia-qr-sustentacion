"""Rutas del asistente de consultas del personal (Base §6.17; ADR-18 y ADR-21).

Quién puede usarlo, y qué ve, lo decide la base: el contexto y cada consulta van con el JWT de
la persona. Se registra la intención, sus parámetros, el perfil y la frase YA FILTRADA (sin
nombres de estudiantes, del personal ni de los apoderados, sin correos ni documentos), que la
base borra a los 90 días (RF-ASE-13, N-242). Las rutas
/asistente/admin/… solo responden al administrador (lo comprueba la base).
"""

import hashlib
import json
import logging
import time
from functools import lru_cache
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, StringConstraints, ValidationError

from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.assistant.filtro import frase_para_guardar
from app.modules.assistant.frecuentes import frase_de, frecuentes
from app.modules.assistant.fuentes import (
    ConsultasSupabase,
    EjemplosEnMemoria,
    NombresEnMemoria,
    PersonasEnMemoria,
    construir_contexto,
)
from app.modules.assistant.intenciones import Intencion, Interpretacion
from app.modules.assistant.interprete_local import InterpreteLocal
from app.modules.assistant.modelo import InterpreteWorkersAI
from app.modules.assistant.respuestas import Respuesta
from app.modules.assistant.servicio import Asistente

router = APIRouter(prefix="/asistente", tags=["asistente"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]
logger = logging.getLogger(__name__)

POR_HORA = 60  # RF-ASE-08: preguntas por persona y hora (protege el cupo gratuito)


class PreguntaEntrada(BaseModel):
    frase: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    estudiante_id: UUID | None = None
    # Lo que se entendió de la pregunta anterior (intención y parámetros, sin frase ni
    # estudiante), para continuar la conversación («¿y en noviembre?»).
    anterior: dict[str, object] | None = None

    def interpretacion_anterior(self) -> Interpretacion | None:
        if not self.anterior:
            return None
        try:
            previa = Interpretacion.model_validate(self.anterior)
        except ValidationError:
            return None
        sin_contexto = (Intencion.NO_ENTENDIDA, Intencion.NO_PERMITIDA, Intencion.AYUDA)
        return None if previa.intencion in sin_contexto else previa


class RespuestaAsistente(Respuesta):
    uso_id: UUID | None = None


class ValoracionEntrada(BaseModel):
    util: bool


class CorreccionEntrada(BaseModel):
    intencion: Intencion


Perfil = Literal["ADMIN", "AUXILIAR", "TUTOR", "DOCENTE"]


@lru_cache
def obtener_asistente() -> Asistente:
    settings = get_settings()
    if not settings.asistente_configurado():
        return Asistente(None)
    if settings.asistente_interprete == "local":
        return Asistente(obtener_interprete_local())
    return Asistente(
        InterpreteWorkersAI(
            settings.cloudflare_account_id.strip(),
            settings.cloudflare_ai_token.get_secret_value().strip(),
            settings.asistente_modelo,
        )
    )


@lru_cache
def obtener_interprete_local() -> InterpreteLocal:
    return InterpreteLocal()


@lru_cache
def obtener_nombres() -> NombresEnMemoria:
    return NombresEnMemoria()


@lru_cache
def obtener_personas() -> PersonasEnMemoria:
    return PersonasEnMemoria()


@lru_cache
def obtener_ejemplos() -> EjemplosEnMemoria:
    return EjemplosEnMemoria()


class _Limite:
    """Cuántas preguntas hizo cada sesión en la última hora (en memoria: una sola instancia)."""

    def __init__(self) -> None:
        self._marcas: dict[str, list[float]] = {}

    def permitir(self, token: str) -> bool:
        clave = hashlib.sha256(token.encode()).hexdigest()
        ahora = time.monotonic()
        recientes = [t for t in self._marcas.get(clave, []) if ahora - t < 3600]
        if len(recientes) >= POR_HORA:
            self._marcas[clave] = recientes
            return False
        recientes.append(ahora)
        self._marcas[clave] = recientes
        if len(self._marcas) > 2000:
            self._marcas = {clave: recientes}
        return True


@lru_cache
def obtener_limite() -> _Limite:
    return _Limite()


AsistenteDep = Annotated[Asistente, Depends(obtener_asistente)]
NombresDep = Annotated[NombresEnMemoria, Depends(obtener_nombres)]
EjemplosDep = Annotated[EjemplosEnMemoria, Depends(obtener_ejemplos)]
PersonasDep = Annotated[PersonasEnMemoria, Depends(obtener_personas)]
LimiteDep = Annotated[_Limite, Depends(obtener_limite)]


@router.post("/preguntar")
async def preguntar(
    datos: PreguntaEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    asistente: AsistenteDep,
    nombres: NombresDep,
    limite: LimiteDep,
    ejemplos: EjemplosDep,
    personas: PersonasDep,
) -> RespuestaAsistente:
    inicio = time.monotonic()
    # El contexto va primero: sin sesión de personal válida, la base responde 401/403.
    contexto = await construir_contexto(cliente, token, request_id, nombres)
    if not limite.permitir(token):
        raise ApiError(
            429, "demasiadas_preguntas", "Hiciste muchas preguntas seguidas. Espera un momento."
        )
    interprete = asistente.interprete
    if isinstance(interprete, InterpreteLocal):
        # RF-ASE-15: lo que el administrador corrigió se usa al instante, sin reentrenar.
        try:
            if interprete.usar_ejemplos(await ejemplos.obtener(cliente, request_id)):
                asistente.olvidar()
        except ApiError as error:
            logger.warning(
                "Sin frases corregidas del asistente (request_id=%s): %s", request_id, error.codigo
            )
    respuesta = await asistente.responder(
        datos.frase,
        contexto,
        ConsultasSupabase(cliente, token, request_id),
        datos.estudiante_id,
        datos.interpretacion_anterior(),
    )
    resultado = RespuestaAsistente(**respuesta.model_dump())
    entendida = respuesta.tipo not in ("no_entendida", "sin_servicio")
    intencion = respuesta.intencion.value if respuesta.intencion else respuesta.tipo
    # RF-ASE-13: lo que se guarda va sin nombres de estudiantes, del personal ni de los
    # apoderados, sin correos ni números de 7 cifras (hallazgo 22). El reconocimiento del
    # personal en la respuesta ya se hizo con la frase original. Si no se pueden leer los
    # nombres de las cuentas, la pregunta se registra SIN la frase (nunca sin tapar).
    frase_guardada: str | None
    try:
        frase_guardada = frase_para_guardar(
            datos.frase, contexto.indice, await personas.obtener(cliente, request_id)
        )
    except ApiError as error:
        frase_guardada = None
        logger.warning(
            "Sin nombres de cuentas para tapar la frase (request_id=%s): %s",
            request_id,
            error.codigo,
        )
    try:
        uso = await cliente.rpc(
            "asistente_registrar",
            {
                "p_intencion": intencion,
                "p_parametros": respuesta.parametros,
                "p_entendida": entendida,
                "p_tiempo_ms": int((time.monotonic() - inicio) * 1000),
                # La base, además, descarta la frase si trae un correo o 7 cifras seguidas.
                "p_frase": frase_guardada,
            },
            token,
            request_id,
        )
        resultado.uso_id = UUID(str(uso)) if uso else None
    except ApiError as error:
        # El registro de uso no debe impedir la respuesta.
        logger.warning(
            "No se registró el uso del asistente (request_id=%s): %s", request_id, error.codigo
        )
    return resultado


@router.get("/frecuentes")
async def preguntas_frecuentes(cliente: Cliente, token: Token, request_id: RequestId) -> list[str]:
    """Las de la persona, después las más comunes de su perfil (RF-ASE-16) y las generales."""
    registradas = await cliente.rpc("asistente_frecuentes", {"p_limite": 5}, token, request_id)
    recomendadas = await cliente.rpc("asistente_recomendadas", {"p_limite": 5}, token, request_id)
    del_perfil = list((recomendadas or {}).get("preguntas") or [])
    return frecuentes(list(registradas or []), del_perfil)


@router.get("/recomendadas")
async def preguntas_recomendadas(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    perfil: Annotated[Perfil | None, Query()] = None,
) -> dict[str, Any]:
    """Las más comunes de un perfil en 30 días. Solo el administrador puede pedir otro perfil."""
    datos = await cliente.rpc(
        "asistente_recomendadas", {"p_perfil": perfil, "p_limite": 10}, token, request_id
    )
    preguntas = []
    for fila in (datos or {}).get("preguntas") or []:
        frase = frase_de(str(fila.get("intencion")), dict(fila.get("parametros") or {}))
        if frase:
            preguntas.append({**fila, "frase": frase})
    return {"perfil": (datos or {}).get("perfil"), "preguntas": preguntas}


# ------------------------------------------------------------ apartado del administrador
@router.get("/admin/preguntas")
async def admin_preguntas(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    perfil: Annotated[Perfil | None, Query()] = None,
    sin_revisar: Annotated[bool, Query()] = False,
    limite: Annotated[int, Query(ge=1, le=500)] = 200,
) -> dict[str, Any]:
    datos = await cliente.rpc(
        "asistente_preguntas",
        {"p_perfil": perfil, "p_solo_sin_revisar": sin_revisar, "p_limite": limite},
        token,
        request_id,
    )
    return dict(datos or {})


@router.post("/admin/preguntas/{uso_id}/correccion")
async def admin_corregir(
    uso_id: UUID,
    datos: CorreccionEntrada,
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    ejemplos: EjemplosDep,
) -> dict[str, Any]:
    resultado = await cliente.rpc(
        "asistente_corregir",
        {"p_id": str(uso_id), "p_intencion": datos.intencion.value},
        token,
        request_id,
    )
    ejemplos.vencer()  # la corrección se usa desde la siguiente pregunta
    return dict(resultado or {})


@router.get("/admin/entrenamiento")
async def admin_entrenamiento(cliente: Cliente, token: Token, request_id: RequestId) -> Response:
    """Frases corregidas para reentrenar en la PC. El archivo no va al repositorio (ADR-21)."""
    frases = await cliente.rpc("asistente_entrenamiento", {}, token, request_id)
    cuerpo = json.dumps(
        [{"frase": f["frase"], "intencion": f["intencion"]} for f in frases or []],
        ensure_ascii=False,
        indent=1,
    )
    return Response(
        content=cuerpo,
        media_type="application/json",
        headers={
            "Content-Disposition": 'attachment; filename="frases_corregidas_asistente.json"',
            "Cache-Control": "no-store",
        },
    )


@router.post("/usos/{uso_id}/valoracion", status_code=204)
async def valorar(
    uso_id: UUID, datos: ValoracionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Response:
    await cliente.rpc(
        "asistente_valorar", {"p_id": str(uso_id), "p_util": datos.util}, token, request_id
    )
    return Response(status_code=204)
