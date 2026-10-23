"""Contrato HTTP de los avisos al celular (F11e). Las reglas se prueban con pgTAP."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

ENDPOINT = "https://fcm.googleapis.com/fcm/send/dispositivo-1"
P256DH = "B" + "x" * 86
AUTH = "a" * 22
OP = "cccccccc-0000-0000-0000-000000000001"


@pytest.fixture
def vapid(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("VAPID_PUBLIC_KEY", "BClavePublicaDePrueba")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_configuracion_sin_clave_vapid_no_disponible(cliente: TestClient) -> None:
    respuesta = cliente.get("/api/v1/familia/avisos/configuracion", headers=CABECERAS)
    assert respuesta.json() == {"disponible": False, "clave_publica": None}


def test_configuracion_con_clave_vapid(cliente: TestClient, vapid: None) -> None:
    respuesta = cliente.get("/api/v1/familia/avisos/configuracion", headers=CABECERAS)
    assert respuesta.json() == {"disponible": True, "clave_publica": "BClavePublicaDePrueba"}


def test_sin_sesion_no_hay_avisos(cliente: TestClient) -> None:
    assert cliente.get("/api/v1/familia/avisos/configuracion").status_code == 401
    assert cliente.post("/api/v1/familia/avisos/estado", json={}).status_code == 401


def test_activar_con_el_jwt_del_usuario(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["familia_avisos_activar"] = {
        "suscripcion_id": "dddddddd-0000-0000-0000-000000000001",
        "activa": True,
        "dispositivos": 2,
    }
    respuesta = cliente.post(
        "/api/v1/familia/avisos/activar",
        json={"operation_id": OP, "endpoint": ENDPOINT, "p256dh": P256DH, "auth": AUTH},
        headers=CABECERAS,
    )
    assert respuesta.status_code == 200
    # El identificador interno de la suscripción no sale de la API.
    assert respuesta.json() == {"activa": True, "dispositivos": 2}
    nombre, parametros, _ = supabase.llamadas[0]
    assert nombre == "familia_avisos_activar"
    assert parametros == {
        "p_operation_id": OP,
        "p_endpoint": ENDPOINT,
        "p_p256dh": P256DH,
        "p_auth": AUTH,
    }
    assert supabase.llamadas[0][2] != "service_role"


def test_claves_del_navegador_invalidas_no_llegan_a_la_base(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    for cuerpo in (
        {"operation_id": OP, "endpoint": ENDPOINT, "p256dh": "con espacios", "auth": AUTH},
        {"operation_id": OP, "endpoint": ENDPOINT, "p256dh": P256DH},
        {"operation_id": OP, "endpoint": ENDPOINT, "p256dh": P256DH, "auth": AUTH, "otro": 1},
        {"operation_id": OP, "endpoint": "x" * 3000, "p256dh": P256DH, "auth": AUTH},
    ):
        respuesta = cliente.post("/api/v1/familia/avisos/activar", json=cuerpo, headers=CABECERAS)
        assert respuesta.status_code == 422
    assert supabase.llamadas == []


def test_errores_de_la_rpc(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["familia_avisos_activar"] = ApiError(
        403, "no_apoderado", "Los avisos son para los apoderados."
    )
    respuesta = cliente.post(
        "/api/v1/familia/avisos/activar",
        json={"operation_id": OP, "endpoint": ENDPOINT, "p256dh": P256DH, "auth": AUTH},
        headers=CABECERAS,
    )
    assert respuesta.status_code == 403
    assert respuesta.json()["error"]["codigo"] == "no_apoderado"


def test_estado_y_desactivar(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["familia_avisos_estado"] = {"activa": True, "dispositivos": 1}
    supabase.respuestas["familia_avisos_desactivar"] = {"activa": False, "dispositivos": 0}
    estado = cliente.post(
        "/api/v1/familia/avisos/estado", json={"endpoint": ENDPOINT}, headers=CABECERAS
    )
    sin_endpoint = cliente.post("/api/v1/familia/avisos/estado", json={}, headers=CABECERAS)
    baja = cliente.post(
        "/api/v1/familia/avisos/desactivar",
        json={"operation_id": OP, "endpoint": ENDPOINT},
        headers=CABECERAS,
    )
    assert estado.json() == {"activa": True, "dispositivos": 1}
    assert sin_endpoint.status_code == 200
    assert baja.json() == {"activa": False, "dispositivos": 0}
    assert supabase.llamadas[0][1] == {"p_endpoint": ENDPOINT}
    assert supabase.llamadas[1][1] == {"p_endpoint": None}
    assert supabase.llamadas[2][1] == {"p_operation_id": OP, "p_endpoint": ENDPOINT}


def test_el_endpoint_nunca_viaja_en_la_url(cliente: TestClient) -> None:
    """Es una dirección de capacidad: no debe quedar en registros (§11.2)."""
    for ruta in ("/api/v1/familia/avisos/estado", "/api/v1/familia/avisos/desactivar"):
        assert cliente.get(f"{ruta}?endpoint={ENDPOINT}", headers=CABECERAS).status_code == 405
