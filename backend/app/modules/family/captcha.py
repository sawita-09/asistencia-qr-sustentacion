"""CAPTCHA del registro de familias con Cloudflare Turnstile (N-101, N-113, N-119).

Se verifica en el servidor: el token que entrega el widget no prueba nada hasta que
Cloudflare lo confirma con la clave secreta. En pruebas (APP_ENV=test) no se
verifica; el verificador es una dependencia que las pruebas reemplazan.
"""

import hashlib
import hmac
import logging
from typing import Annotated, Protocol

import httpx
from fastapi import Depends, Request

from app.core.config import Settings, get_settings
from app.core.errors import ApiError

logger = logging.getLogger(__name__)

URL_VERIFICACION = "https://challenges.cloudflare.com/turnstile/v0/siteverify"


class VerificadorCaptcha(Protocol):
    async def verificar(self, token: str, ip: str | None, request_id: str) -> None: ...


class Turnstile:
    def __init__(self, http: httpx.AsyncClient, settings: Settings) -> None:
        self._http = http
        self._settings = settings

    async def verificar(self, token: str, ip: str | None, request_id: str) -> None:
        if not self._settings.captcha_obligatorio():
            return
        secreto = self._settings.turnstile_secret_key.get_secret_value().strip()
        if not secreto:
            logger.error("Falta TURNSTILE_SECRET_KEY (request_id=%s)", request_id)
            raise ApiError(
                503,
                "configuracion_incompleta",
                "El registro de familias no está disponible por ahora. Intenta más tarde.",
            )
        try:
            respuesta = await self._http.post(
                URL_VERIFICACION,
                data={"secret": secreto, "response": token, **({"remoteip": ip} if ip else {})},
            )
            valido = respuesta.is_success and bool(respuesta.json().get("success"))
        except (httpx.HTTPError, ValueError) as exc:
            logger.warning(
                "Turnstile no respondió (request_id=%s): %s", request_id, type(exc).__name__
            )
            raise ApiError(
                503,
                "captcha_no_disponible",
                "No se pudo comprobar que no eres un robot. Intenta nuevamente.",
            ) from exc
        if not valido:
            raise ApiError(
                422,
                "captcha_invalido",
                "No se pudo comprobar que no eres un robot. Vuelve a marcar la casilla.",
            )


def get_captcha(request: Request) -> VerificadorCaptcha:
    return Turnstile(request.app.state.http, get_settings())


Captcha = Annotated[VerificadorCaptcha, Depends(get_captcha)]


# Quien llama a la API sin pasar por el sitio comparte una sola «conexión» para los límites.
SIN_PROXY = "sin-proxy"


def ip_cliente(request: Request, settings: Settings) -> str | None:
    """IP del visitante: la pone el proxy de Pages desde CF-Connecting-IP (X-Cliente-IP).

    Con PROXY_SECRETO configurado (hallazgo P1), la cabecera solo se cree si llega también
    X-Proxy-Secreto con ese valor. Si no, la llamada no vino del sitio: devuelve SIN_PROXY, de
    modo que todas esas llamadas comparten el límite por conexión y nadie puede inventar su IP.
    """
    secreto = settings.proxy_secreto.get_secret_value().strip()
    if secreto:
        recibido = (request.headers.get("x-proxy-secreto") or "").strip()
        if not hmac.compare_digest(recibido.encode(), secreto.encode()):
            return SIN_PROXY
    cabecera = (request.headers.get("x-cliente-ip") or "").strip()
    if cabecera:
        return cabecera[:64]
    return request.client.host if request.client else None


def huella_conexion(ip: str | None, settings: Settings) -> str:
    """Huella de la conexión para los límites (N-112): la IP nunca llega a la base.

    HMAC-SHA256 con la clave secreta del servidor: sin ella no se puede volver a la IP.
    """
    clave = settings.supabase_secret_key.get_secret_value().encode()
    return hmac.new(clave, f"conexion:{ip or 'desconocida'}".encode(), hashlib.sha256).hexdigest()
