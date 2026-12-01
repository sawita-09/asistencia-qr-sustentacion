"""Cliente de Workers AI con respuestas simuladas: nunca llama a Cloudflare en las pruebas."""

import json
from collections.abc import Callable
from typing import Any

import httpx
import pytest

from app.modules.assistant.intenciones import Intencion
from app.modules.assistant.modelo import InterpreteWorkersAI, ModeloNoDisponibleError


def _interprete(responder: Callable[[httpx.Request], httpx.Response]) -> InterpreteWorkersAI:
    return InterpreteWorkersAI(
        "cuenta-ficticia", "token-ficticio", transporte=httpx.MockTransport(responder)
    )


def _ok(contenido: str, modelo: str = "@cf/mistralai/mistral-small-3.1-24b-v2") -> httpx.Response:
    resultado: dict[str, Any] = {
        "model": modelo,
        "choices": [{"message": {"content": contenido}}],
        "usage": {"neurons": 27.5},
    }
    return httpx.Response(200, json={"success": True, "result": resultado})


async def test_envia_solo_la_frase_y_las_instrucciones() -> None:
    enviado: dict[str, Any] = {}

    def responder(peticion: httpx.Request) -> httpx.Response:
        enviado["url"] = str(peticion.url)
        enviado["autorizacion"] = peticion.headers["authorization"]
        enviado["cuerpo"] = json.loads(peticion.content)
        return _ok('```json\n{"intencion": "faltas_cuantas", "cuando": "hoy"}\n```')

    resultado = await _interprete(responder).interpretar("cuantos faltaron hoy [ESTUDIANTE]")

    assert resultado is not None
    assert resultado.intencion is Intencion.FALTAS_CUANTAS
    assert enviado["url"].endswith(
        "/accounts/cuenta-ficticia/ai/run/@cf/mistralai/mistral-small-3.1-24b-instruct"
    )
    assert enviado["autorizacion"] == "Bearer token-ficticio"
    mensajes = enviado["cuerpo"]["messages"]
    assert [m["role"] for m in mensajes] == ["system", "user"]
    assert mensajes[1]["content"] == "cuantos faltaron hoy [ESTUDIANTE]"


@pytest.mark.parametrize(
    "contenido",
    [
        "No sé qué responder",
        '{"intencion": "borrar_alumnos"}',
        '{"intencion": "faltas_cuantas", "estudiante_id": "x"}',
        "[1, 2, 3]",
    ],
)
async def test_lo_que_no_valida_es_no_entendido(contenido: str) -> None:
    assert await _interprete(lambda _: _ok(contenido)).interpretar("hola") is None


@pytest.mark.parametrize("estado", [401, 429, 500, 503])
async def test_sin_servicio_o_sin_cupo_avisa(estado: int) -> None:
    with pytest.raises(ModeloNoDisponibleError, match=f"HTTP {estado}"):
        await _interprete(lambda _: httpx.Response(estado, text="frase repetida")).interpretar(
            "hola"
        )


async def test_sin_red_avisa() -> None:
    def caido(peticion: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("sin red", request=peticion)

    with pytest.raises(ModeloNoDisponibleError):
        await _interprete(caido).interpretar("hola")


async def test_rechaza_modelos_atendidos_como_external() -> None:
    respuesta = _ok('{"intencion": "ayuda"}', modelo="@cf/google/gemma-4-26b-a4b-it-external")
    with pytest.raises(ModeloNoDisponibleError, match="external"):
        await _interprete(lambda _: respuesta).interpretar("hola")


async def test_el_429_es_cupo_agotado() -> None:
    try:
        await _interprete(lambda _: httpx.Response(429, text="neurons")).interpretar("hola")
    except ModeloNoDisponibleError as error:
        assert error.cupo_agotado
    else:
        raise AssertionError("debía lanzar ModeloNoDisponibleError")
