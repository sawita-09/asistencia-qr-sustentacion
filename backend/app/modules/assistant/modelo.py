"""Cliente del modelo de lenguaje: Cloudflare Workers AI (ADR-18).

Envía solo la frase ya filtrada y las instrucciones fijas; recibe una intención. Si el servicio
no responde, se agota el cupo o falta la configuración, se lanza ModeloNoDisponibleError y el
asistente ofrece los botones de preguntas frecuentes (RF-ASE-08). Lo que el modelo devuelva y no
valide se trata como «no entendí»: nunca se ejecuta nada que no esté en la lista.
"""

import json
import re
from typing import Any, Protocol

import httpx
from pydantic import ValidationError

from app.modules.assistant.intenciones import Interpretacion, instrucciones

MODELO_POR_DEFECTO = "@cf/mistralai/mistral-small-3.1-24b-instruct"


class ModeloNoDisponibleError(Exception):
    """El servicio no respondió, se agotó el cupo diario o falta la configuración."""

    def __init__(self, motivo: str, cupo_agotado: bool = False) -> None:
        super().__init__(motivo)
        self.cupo_agotado = cupo_agotado


class Interprete(Protocol):
    async def interpretar(
        self, frase: str, anterior: Interpretacion | None = None, con_estudiante: bool = False
    ) -> Interpretacion | None: ...


def extraer_json(texto: str) -> dict[str, Any] | None:
    """El objeto JSON de la respuesta, aunque venga envuelto en ```json … ``` o con texto."""
    coincide = re.search(r"\{.*\}", texto, re.DOTALL)
    if not coincide:
        return None
    try:
        valor = json.loads(coincide.group(0))
    except json.JSONDecodeError:
        return None
    return valor if isinstance(valor, dict) else None


def texto_de(resultado: dict[str, Any]) -> tuple[str, str]:
    """(texto de la respuesta, modelo que la atendió): Workers AI usa dos formatos."""
    if "choices" in resultado:
        mensaje = resultado["choices"][0]["message"]
        return mensaje.get("content") or "", str(resultado.get("model", ""))
    respuesta = resultado.get("response")
    if isinstance(respuesta, dict):
        return json.dumps(respuesta), ""
    return str(respuesta or ""), ""


class InterpreteWorkersAI:
    def __init__(
        self,
        cuenta: str,
        token: str,
        modelo: str = MODELO_POR_DEFECTO,
        timeout_segundos: float = 15.0,
        transporte: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._url = f"https://api.cloudflare.com/client/v4/accounts/{cuenta}/ai/run/{modelo}"
        self._token = token
        self._timeout = timeout_segundos
        self._transporte = transporte

    async def interpretar(
        self, frase: str, anterior: Interpretacion | None = None, con_estudiante: bool = False
    ) -> Interpretacion | None:
        cuerpo = {
            "messages": [
                {"role": "system", "content": instrucciones(anterior, con_estudiante)},
                {"role": "user", "content": frase},
            ],
            "max_tokens": 200,
            "temperature": 0,
        }
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout,
                transport=self._transporte,
                headers={"Authorization": f"Bearer {self._token}"},
            ) as cliente:
                respuesta = await cliente.post(self._url, json=cuerpo)
        except httpx.HTTPError as error:
            raise ModeloNoDisponibleError("sin respuesta del servicio") from error
        if respuesta.status_code != 200:
            # 429: cupo agotado; 401/403: clave mal; 5xx: servicio caído. Nunca se muestra el
            # cuerpo (podría repetir la frase).
            raise ModeloNoDisponibleError(
                f"HTTP {respuesta.status_code}", cupo_agotado=respuesta.status_code == 429
            )
        try:
            texto, servido = texto_de(respuesta.json()["result"])
        except (ValueError, KeyError, IndexError, TypeError) as error:
            raise ModeloNoDisponibleError("respuesta con otro formato") from error
        if servido.endswith("-external"):
            # ADR-18: solo modelos que Cloudflare atiende con su propio nombre.
            raise ModeloNoDisponibleError("modelo atendido como -external")
        bruto = extraer_json(texto)
        if bruto is None:
            return None
        try:
            return Interpretacion.model_validate(bruto)
        except ValidationError:
            return None
