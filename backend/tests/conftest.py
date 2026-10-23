"""Dobles de prueba compartidos.

`SupabaseFalso` reemplaza al cliente real en las pruebas de rutas: registra cada
llamada y devuelve respuestas programadas. Las reglas de negocio NO se prueban
aquí (viven en SQL y se prueban con pgTAP); aquí se prueba el contrato HTTP.
"""

from collections.abc import Callable, Iterator
from typing import Any
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from app.core.supabase import get_supabase
from app.main import create_app
from app.modules.family.captcha import get_captcha

Respuesta = Any | Exception | Callable[[dict[str, Any]], Any]


class SupabaseFalso:
    def __init__(self) -> None:
        self.respuestas: dict[str, Respuesta] = {}
        self.llamadas: list[tuple[str, dict[str, Any], str]] = []
        self.usuario_invitado = UUID("aaaaaaaa-1111-2222-3333-444444444444")
        self.error_invitar: Exception | None = None
        self.error_configuracion: Exception | None = None
        self.eliminados: list[UUID] = []

    def exigir_administracion_auth(self) -> None:
        if self.error_configuracion:
            raise self.error_configuracion

    async def rpc(
        self, nombre: str, parametros: dict[str, Any], token: str, request_id: str
    ) -> Any:
        self.llamadas.append((nombre, parametros, token))
        respuesta = self.respuestas.get(nombre)
        if isinstance(respuesta, Exception):
            raise respuesta
        if callable(respuesta):
            return respuesta(parametros)
        return respuesta

    async def rpc_servicio(self, nombre: str, parametros: dict[str, Any], request_id: str) -> Any:
        return await self.rpc(nombre, parametros, "service_role", request_id)

    async def invitar(
        self,
        correo: str,
        redirigir_a: str,
        request_id: str,
        datos: dict[str, str] | None = None,
    ) -> UUID:
        llamada: dict[str, Any] = {"correo": correo, "redirigir_a": redirigir_a}
        if datos:
            llamada["datos"] = datos
        self.llamadas.append(("auth.invitar", llamada, ""))
        if self.error_invitar:
            raise self.error_invitar
        return self.usuario_invitado

    async def eliminar_usuario(self, usuario_id: UUID, request_id: str) -> bool:
        self.llamadas.append(("auth.eliminar", {"usuario_id": str(usuario_id)}, ""))
        self.eliminados.append(usuario_id)
        return True

    def nombres_llamados(self) -> list[str]:
        return [nombre for nombre, _, _ in self.llamadas]


# Token con forma de JWT (la firma la verifica la base de datos, no la API).
TOKEN = "cabecera-ficticia.cuerpo-ficticio.firma-ficticia"  # noqa: S105
CABECERAS = {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture
def supabase() -> SupabaseFalso:
    return SupabaseFalso()


class CaptchaFalso:
    """Turnstile de prueba: aprueba salvo que se programe un error."""

    def __init__(self) -> None:
        self.error: Exception | None = None
        self.verificados: list[tuple[str, str | None]] = []

    async def verificar(self, token: str, ip: str | None, request_id: str) -> None:
        self.verificados.append((token, ip))
        if self.error:
            raise self.error


@pytest.fixture
def captcha() -> CaptchaFalso:
    return CaptchaFalso()


@pytest.fixture
def cliente(supabase: SupabaseFalso, captcha: CaptchaFalso) -> Iterator[TestClient]:
    app = create_app()
    app.dependency_overrides[get_supabase] = lambda: supabase
    app.dependency_overrides[get_captcha] = lambda: captcha
    with TestClient(app) as test_client:
        yield test_client
