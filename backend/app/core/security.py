"""Credenciales de la petición.

La API no decide permisos: solo exige que llegue un token con forma de JWT y lo
reenvía a la base de datos, que verifica su firma, la sesión, la cuenta y el rol
(ADR-03, ADR-04).
"""

import re
from typing import Annotated

from fastapi import Depends, Header, Request

from app.core.errors import ApiError

_PORTADOR = re.compile(
    r"^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$", re.IGNORECASE
)


def token_portador(authorization: Annotated[str | None, Header()] = None) -> str:
    coincidencia = _PORTADOR.match((authorization or "").strip())
    if not coincidencia:
        raise ApiError(401, "sesion_requerida", "Inicia sesión para continuar.")
    return coincidencia.group(1)


def request_id_actual(request: Request) -> str:
    return str(getattr(request.state, "request_id", ""))


Token = Annotated[str, Depends(token_portador)]
RequestId = Annotated[str, Depends(request_id_actual)]
