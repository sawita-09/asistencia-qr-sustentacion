"""Rutas del asistente de consultas del personal (Base §6.17; ADR-18).

Quién puede usarlo, y qué ve, lo decide la base: el contexto y cada consulta van con el JWT de
la persona. La frase no se guarda; se registra la intención y sus parámetros (RF-ASE-09).
"""

import hashlib
import logging
import time
from functools import lru_cache
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, StringConstraints, ValidationError

from app.core.config import get_settings
from app.core.errors import ApiError
from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.assistant.frecuentes import frecuentes
from app.modules.assistant.fuentes import ConsultasSupabase, NombresEnMemoria, construir_contexto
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


@lru_cache
def obtener_asistente() -> Asistente:
    settings = get_settings()
    if not settings.asistente_configurado():
        return Asistente(None)
    if settings.asistente_interprete == "local":
        return Asistente(InterpreteLocal())
    return Asistente(
        InterpreteWorkersAI(
            settings.cloudflare_account_id.strip(),
            settings.cloudflare_ai_token.get_secret_value().strip(),
            settings.asistente_modelo,
        )
    )


@lru_cache
def obtener_nombres() -> NombresEnMemoria:
    return NombresEnMemoria()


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
) -> RespuestaAsistente:
    inicio = time.monotonic()
    # El contexto va primero: sin sesión de personal válida, la base responde 401/403.
    contexto = await construir_contexto(cliente, token, request_id, nombres)
    if not limite.permitir(token):
        raise ApiError(
            429, "demasiadas_preguntas", "Hiciste muchas preguntas seguidas. Espera un momento."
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
    try:
        uso = await cliente.rpc(
            "asistente_registrar",
            {
                "p_intencion": intencion,
                "p_parametros": respuesta.parametros,
                "p_entendida": entendida,
                "p_tiempo_ms": int((time.monotonic() - inicio) * 1000),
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
    registradas = await cliente.rpc("asistente_frecuentes", {"p_limite": 5}, token, request_id)
    return frecuentes(list(registradas or []))


@router.post("/usos/{uso_id}/valoracion", status_code=204)
async def valorar(
    uso_id: UUID, datos: ValoracionEntrada, cliente: Cliente, token: Token, request_id: RequestId
) -> Response:
    await cliente.rpc(
        "asistente_valorar", {"p_id": str(uso_id), "p_util": datos.util}, token, request_id
    )
    return Response(status_code=204)
