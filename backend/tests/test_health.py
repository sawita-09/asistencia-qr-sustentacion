from fastapi.testclient import TestClient

from app.main import create_app

client = TestClient(create_app())


def test_health_responde_ok_con_version() -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": "0.1.0"}


def test_toda_respuesta_lleva_request_id_generado() -> None:
    response = client.get("/api/v1/health")

    assert len(response.headers["X-Request-ID"]) == 36


def test_request_id_entrante_valido_se_conserva() -> None:
    response = client.get("/api/v1/health", headers={"X-Request-ID": "abc12345-prueba"})

    assert response.headers["X-Request-ID"] == "abc12345-prueba"


def test_request_id_entrante_invalido_se_reemplaza() -> None:
    response = client.get("/api/v1/health", headers={"X-Request-ID": "<script>"})

    assert response.headers["X-Request-ID"] != "<script>"
