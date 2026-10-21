"""Formato único de errores de la API (Base Maestra §9.7).

Toda respuesta de error tiene la forma:

    {"error": {"codigo": "...", "mensaje": "...", "request_id": "...", "detalles": [...]}}

`codigo` es estable (lo usa el frontend); `mensaje` está en español y nunca
incluye datos internos ni personales.
"""

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.request_id import REQUEST_ID_HEADER

logger = logging.getLogger(__name__)


class ApiError(Exception):
    def __init__(
        self,
        status_code: int,
        codigo: str,
        mensaje: str,
        detalles: list[dict[str, str]] | None = None,
    ) -> None:
        super().__init__(f"{codigo}: {mensaje}")
        self.status_code = status_code
        self.codigo = codigo
        self.mensaje = mensaje
        self.detalles = detalles


def _request_id(request: Request) -> str:
    return str(getattr(request.state, "request_id", ""))


def respuesta_error(
    request: Request,
    status_code: int,
    codigo: str,
    mensaje: str,
    detalles: list[dict[str, str]] | None = None,
) -> JSONResponse:
    request_id = _request_id(request)
    cuerpo: dict[str, Any] = {
        "codigo": codigo,
        "mensaje": mensaje,
        "request_id": request_id,
    }
    if detalles:
        cuerpo["detalles"] = detalles
    headers = {REQUEST_ID_HEADER: request_id} if request_id else None
    return JSONResponse(status_code=status_code, content={"error": cuerpo}, headers=headers)


_MENSAJES_HTTP = {
    401: ("sesion_requerida", "Inicia sesión para continuar."),
    403: ("permiso_denegado", "No tienes permiso para realizar esta operación."),
    404: ("no_encontrado", "El recurso solicitado no existe."),
    405: ("metodo_no_permitido", "La operación no está permitida."),
}


def registrar_manejadores(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(request: Request, exc: ApiError) -> JSONResponse:
        return respuesta_error(request, exc.status_code, exc.codigo, exc.mensaje, exc.detalles)

    @app.exception_handler(RequestValidationError)
    async def _validacion(request: Request, exc: RequestValidationError) -> JSONResponse:
        # No se devuelve el valor recibido: solo el campo y el motivo.
        detalles = [
            {
                "campo": ".".join(str(parte) for parte in error["loc"][1:]) or "cuerpo",
                "mensaje": str(error["msg"]),
            }
            for error in exc.errors()
        ]
        return respuesta_error(
            request, 422, "datos_invalidos", "Revisa los datos enviados.", detalles
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        codigo, mensaje = _MENSAJES_HTTP.get(
            exc.status_code, ("error_solicitud", "La solicitud no se pudo procesar.")
        )
        return respuesta_error(request, exc.status_code, codigo, mensaje)

    @app.exception_handler(Exception)
    async def _inesperado(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Error inesperado (request_id=%s)", _request_id(request))
        return respuesta_error(
            request, 500, "error_interno", "Ocurrió un error inesperado. Intenta nuevamente."
        )
