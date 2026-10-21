"""Identificador de petición (`X-Request-ID`) para relacionar logs, errores y auditoría."""

import logging
import re
import time
import uuid

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

from app.core.registro import request_id_actual

REQUEST_ID_HEADER = "X-Request-ID"
_registro = logging.getLogger("app.peticion")

# Solo se acepta un identificador entrante con forma segura; si no, se genera uno nuevo.
_VALID_REQUEST_ID = re.compile(r"^[A-Za-z0-9-]{8,64}$")


class RequestIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        incoming = request.headers.get(REQUEST_ID_HEADER, "")
        request_id = incoming if _VALID_REQUEST_ID.match(incoming) else str(uuid.uuid4())
        request.state.request_id = request_id
        marca = request_id_actual.set(request_id)
        inicio = time.perf_counter()
        try:
            response = await call_next(request)
            response.headers[REQUEST_ID_HEADER] = request_id
            # Ruta sin la consulta: una búsqueda puede llevar un documento (RNF-16).
            _registro.info(
                "%s %s %s",
                request.method,
                request.url.path,
                response.status_code,
                extra={
                    "request_id": request_id,
                    "metodo": request.method,
                    "ruta": request.url.path,
                    "estado": response.status_code,
                    "duracion_ms": round((time.perf_counter() - inicio) * 1000),
                },
            )
            return response
        finally:
            request_id_actual.reset(marca)
