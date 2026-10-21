"""Registro sin datos sensibles (RNF-16, D04)."""

import json
import logging

import pytest
from fastapi.testclient import TestClient

from app.core.registro import FormatoJson, request_id_actual


def test_formato_json_lleva_request_id_y_los_campos_de_la_peticion() -> None:
    registro = logging.LogRecord("app.peticion", logging.INFO, __file__, 1, "GET %s", ("/x",), None)
    registro.ruta = "/x"
    registro.estado = 200
    marca = request_id_actual.set("abcdefgh-1234")
    try:
        linea = json.loads(FormatoJson().format(registro))
    finally:
        request_id_actual.reset(marca)

    assert linea["mensaje"] == "GET /x"
    assert linea["request_id"] == "abcdefgh-1234"
    assert linea["ruta"] == "/x"
    assert linea["estado"] == 200
    assert linea["nivel"] == "INFO"


def test_la_peticion_se_registra_sin_la_consulta(
    cliente: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.INFO, logger="app.peticion"):
        respuesta = cliente.get(
            "/api/v1/health",
            params={"buscar": "01234567"},
            headers={"X-Request-ID": "prueba-12345678"},
        )

    assert respuesta.status_code == 200
    registros = [r for r in caplog.records if r.name == "app.peticion"]
    assert len(registros) == 1
    assert registros[0].getMessage() == "GET /api/v1/health 200"
    assert all("01234567" not in r.getMessage() for r in registros)
    assert json.loads(FormatoJson().format(registros[0]))["request_id"] == "prueba-12345678"


def test_en_json_httpx_solo_registra_advertencias() -> None:
    from app.core.registro import configurar_registro

    raiz = logging.getLogger()
    acceso = logging.getLogger("uvicorn.access")
    antes = (raiz.handlers[:], raiz.level, logging.getLogger("httpx").level)
    acceso_antes = acceso.disabled
    try:
        configurar_registro("INFO", "json")
        assert logging.getLogger("httpx").level == logging.WARNING
        assert logging.getLogger("uvicorn.access").disabled
        assert isinstance(raiz.handlers[0].formatter, FormatoJson)
    finally:
        raiz.handlers[:], nivel, nivel_httpx = antes
        raiz.setLevel(nivel)
        logging.getLogger("httpx").setLevel(nivel_httpx)
        acceso.disabled = acceso_antes
