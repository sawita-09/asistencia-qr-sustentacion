"""Cliente de Supabase: cabeceras correctas y traducción de errores."""

import json
from collections.abc import Callable
from uuid import UUID

import httpx
import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.core.errors import ApiError
from app.core.supabase import SupabaseClient, error_desde_postgrest

AJUSTES = Settings(
    supabase_url="http://supabase.prueba",
    supabase_publishable_key="clave-publica",
    supabase_secret_key=SecretStr("clave-secreta"),
)


def _cliente(manejador: Callable[[httpx.Request], httpx.Response]) -> SupabaseClient:
    return SupabaseClient(httpx.AsyncClient(transport=httpx.MockTransport(manejador)), AJUSTES)


def _respuesta(estado: int, cuerpo: object) -> httpx.Response:
    return httpx.Response(estado, json=cuerpo)


# --- Traducción de errores de la API de datos ----------------------------------


def test_error_de_negocio_conserva_estado_codigo_y_mensaje() -> None:
    error = error_desde_postgrest(
        _respuesta(
            409,
            {
                "code": "PT409",
                "message": "Debe quedar al menos un administrador activo.",
                "hint": "ultimo_administrador",
            },
        ),
        "req-1",
    )
    assert (error.status_code, error.codigo, error.mensaje) == (
        409,
        "ultimo_administrador",
        "Debe quedar al menos un administrador activo.",
    )


@pytest.mark.parametrize("codigo", ["PGRST301", "PGRST302", "PGRST303"])
def test_errores_de_token_son_sesion_invalida(codigo: str) -> None:
    error = error_desde_postgrest(_respuesta(401, {"code": codigo, "message": "JWT expired"}), "r")
    assert (error.status_code, error.codigo) == (401, "sesion_invalida")


def test_permiso_denegado_de_postgres_es_403() -> None:
    error = error_desde_postgrest(_respuesta(403, {"code": "42501", "message": "denied"}), "r")
    assert (error.status_code, error.codigo) == (403, "permiso_denegado")


def test_error_no_previsto_no_expone_detalles_internos() -> None:
    error = error_desde_postgrest(
        _respuesta(
            400, {"code": "23505", "message": "duplicate key value violates unique constraint"}
        ),
        "r",
    )
    assert (error.status_code, error.codigo) == (502, "error_base_datos")
    assert "duplicate" not in error.mensaje


def test_cuerpo_que_no_es_json_es_error_generico() -> None:
    error = error_desde_postgrest(httpx.Response(500, text="<html>"), "r")
    assert error.status_code == 502


# --- RPC ---------------------------------------------------------------------------


async def test_rpc_reenvia_el_token_del_usuario_y_el_request_id() -> None:
    recibido: dict[str, httpx.Request] = {}

    def manejador(peticion: httpx.Request) -> httpx.Response:
        recibido["peticion"] = peticion
        return _respuesta(200, {"ok": True})

    resultado = await _cliente(manejador).rpc("mi_cuenta", {"p_x": 1}, "token-usuario", "req-42")

    peticion = recibido["peticion"]
    assert resultado == {"ok": True}
    assert peticion.url == "http://supabase.prueba/rest/v1/rpc/mi_cuenta"
    assert peticion.headers["Authorization"] == "Bearer token-usuario"
    assert peticion.headers["apikey"] == "clave-publica"
    assert peticion.headers["Content-Profile"] == "api"
    assert peticion.headers["X-Request-ID"] == "req-42"
    assert json.loads(peticion.content) == {"p_x": 1}


async def test_rpc_sin_contenido_devuelve_none() -> None:
    resultado = await _cliente(lambda _: httpx.Response(204)).rpc("sesion_cerrar", {}, "t", "r")
    assert resultado is None


async def test_rpc_con_error_lanza_api_error() -> None:
    cliente = _cliente(
        lambda _: _respuesta(403, {"code": "PT403", "message": "No.", "hint": "permiso_denegado"})
    )
    with pytest.raises(ApiError) as exc:
        await cliente.rpc("personal_listar", {}, "t", "r")
    assert exc.value.status_code == 403


async def test_rpc_sin_red_es_servicio_no_disponible() -> None:
    def sin_red(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("sin conexión")

    with pytest.raises(ApiError) as exc:
        await _cliente(sin_red).rpc("mi_cuenta", {}, "t", "r")
    assert (exc.value.status_code, exc.value.codigo) == (503, "servicio_no_disponible")


# --- Administración de Auth ----------------------------------------------------------


async def test_invitar_usa_la_clave_secreta_y_devuelve_el_id() -> None:
    recibido: dict[str, httpx.Request] = {}

    def manejador(peticion: httpx.Request) -> httpx.Response:
        recibido["peticion"] = peticion
        return _respuesta(200, {"id": "aaaaaaaa-1111-2222-3333-444444444444"})

    usuario = await _cliente(manejador).invitar("ana@prueba.pe", "http://front/activar", "r")

    peticion = recibido["peticion"]
    assert usuario == UUID("aaaaaaaa-1111-2222-3333-444444444444")
    assert peticion.headers["apikey"] == "clave-secreta"
    assert "Authorization" not in peticion.headers
    assert peticion.url.params["redirect_to"] == "http://front/activar"


async def test_invitar_correo_existente_es_409() -> None:
    cliente = _cliente(lambda _: _respuesta(422, {"error_code": "email_exists"}))
    with pytest.raises(ApiError) as exc:
        await cliente.invitar("ana@prueba.pe", "http://front/activar", "r")
    assert (exc.value.status_code, exc.value.codigo) == (409, "correo_en_uso")


@pytest.mark.parametrize(
    ("estado", "cuerpo"),
    [
        (429, {"error_code": "over_email_send_rate_limit", "msg": "rate limit exceeded"}),
        (400, {"error_code": "over_email_send_rate_limit"}),
        (429, {}),
    ],
)
async def test_invitar_con_limite_de_correos_es_429_cierto(estado: int, cuerpo: object) -> None:
    cliente = _cliente(lambda _: _respuesta(estado, cuerpo))
    with pytest.raises(ApiError) as exc:
        await cliente.invitar("ana@prueba.pe", "http://front/activar", "r")
    assert (exc.value.status_code, exc.value.codigo) == (429, "limite_de_correos")


async def test_invitar_rechazo_4xx_de_auth_es_rechazo_definitivo() -> None:
    cliente = _cliente(
        lambda _: _respuesta(
            400, {"error_code": "email_address_not_authorized", "msg": "not authorized"}
        )
    )
    with pytest.raises(ApiError) as exc:
        await cliente.invitar("ana@prueba.pe", "http://front/activar", "r")
    assert (exc.value.status_code, exc.value.codigo) == (502, "invitacion_rechazada")


async def test_invitar_5xx_de_auth_es_incierto_y_se_registra_sin_el_correo(
    caplog: pytest.LogCaptureFixture,
) -> None:
    cliente = _cliente(
        lambda _: _respuesta(
            500, {"error_code": "unexpected_failure", "msg": "Error sending invite email"}
        )
    )
    with pytest.raises(ApiError) as exc:
        await cliente.invitar("ana@prueba.pe", "http://front/activar", "req-7")
    assert (exc.value.status_code, exc.value.codigo) == (502, "error_invitacion")
    assert "req-7" in caplog.text
    assert "unexpected_failure" in caplog.text
    assert "Error sending invite email" in caplog.text
    assert "ana@prueba.pe" not in caplog.text


async def test_invitar_sin_respuesta_de_auth_es_servicio_no_disponible() -> None:
    def sin_red(_: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("plazo")

    with pytest.raises(ApiError) as exc:
        await _cliente(sin_red).invitar("ana@prueba.pe", "http://front/activar", "r")
    assert (exc.value.status_code, exc.value.codigo) == (503, "servicio_no_disponible")


async def test_eliminar_usuario_no_lanza_si_falla() -> None:
    cliente = _cliente(lambda _: _respuesta(400, {"msg": "foreign key"}))
    assert await cliente.eliminar_usuario(UUID(int=1), "r") is False


async def test_sin_clave_publica_no_se_llama_a_supabase() -> None:
    llamado = False

    def manejador(_: httpx.Request) -> httpx.Response:
        nonlocal llamado
        llamado = True
        return _respuesta(200, {})

    cliente = SupabaseClient(
        httpx.AsyncClient(transport=httpx.MockTransport(manejador)),
        Settings(supabase_publishable_key=""),
    )
    with pytest.raises(ApiError):
        await cliente.rpc("mi_cuenta", {}, "t", "r")
    assert llamado is False
