"""Contrato HTTP de los bloqueos y las habilitaciones."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

OP = "99999999-0000-0000-0000-000000000a01"
AULA = "44444444-0000-0000-0000-000000000001"
REGLA_ID = "aaaaaaaa-0000-0000-0000-000000000a01"

REGLA = {
    "id": REGLA_ID,
    "operacion": "INGRESO",
    "medio": "AMBOS",
    "alcance": "GRADO",
    "grado": 1,
    "aula_id": None,
    "aula": None,
    "desde": "2026-10-20T13:00:00+00:00",
    "hasta": None,
    "motivo": "Simulacro de sismo",
    "creado_en": "2026-10-20T13:00:00+00:00",
    "creado_por": "Directora",
    "terminado_en": None,
    "motivo_termino": None,
}


def _error(respuesta: Any) -> dict[str, Any]:
    cuerpo: dict[str, Any] = respuesta.json()["error"]
    return cuerpo


def test_crear_bloqueo_reenvia_todos_los_campos(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["bloqueo_crear"] = REGLA
    respuesta = cliente.post(
        "/api/v1/bloqueos",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "operacion": "INGRESO",
            "medio": "AMBOS",
            "alcance": "GRADO",
            "grado": 1,
            "motivo": "Simulacro de sismo",
        },
    )
    assert respuesta.status_code == 201
    assert supabase.llamadas[0][1] == {
        "p_operation_id": OP,
        "p_operacion": "INGRESO",
        "p_medio": "AMBOS",
        "p_alcance": "GRADO",
        "p_grado": 1,
        "p_aula_id": None,
        "p_desde": None,
        "p_hasta": None,
        "p_motivo": "Simulacro de sismo",
    }


def test_habilitacion_exige_fin_y_no_admite_retorno(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = cliente.post(
        "/api/v1/habilitaciones",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "operacion": "RETORNO",
            "medio": "QR",
            "alcance": "AULA",
            "aula_id": AULA,
            "motivo": "Bus averiado",
        },
    )
    assert respuesta.status_code == 422
    assert {d["campo"] for d in _error(respuesta)["detalles"]} == {"operacion", "hasta"}
    assert supabase.llamadas == []

    supabase.respuestas["habilitacion_crear"] = {**REGLA, "hasta": "2026-10-20T14:00:00+00:00"}
    creada = cliente.post(
        "/api/v1/habilitaciones",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "operacion": "INGRESO",
            "medio": "QR",
            "alcance": "AULA",
            "aula_id": AULA,
            "hasta": "2026-10-20T09:00:00-05:00",
            "motivo": "Bus averiado",
        },
    )
    assert creada.status_code == 201
    assert supabase.llamadas[0][1]["p_hasta"] == "2026-10-20T09:00:00-05:00"
    assert supabase.llamadas[0][1]["p_aula_id"] == AULA


def test_listar_terminar_y_anular(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["reglas_operativas_listar"] = {
        "generado_en": "2026-10-20T15:00:00+00:00",
        "bloqueos": [REGLA],
        "habilitaciones": [],
    }
    terminado = {**REGLA, "terminado_en": "2026-10-20T15:00:00+00:00", "motivo_termino": "Fin"}
    supabase.respuestas["bloqueo_terminar"] = terminado
    supabase.respuestas["habilitacion_anular"] = terminado

    lista = cliente.get("/api/v1/bloqueos-y-habilitaciones", headers=CABECERAS)
    assert lista.status_code == 200
    assert lista.json()["bloqueos"][0]["grado"] == 1

    fin = cliente.post(
        f"/api/v1/bloqueos/{REGLA_ID}/terminar",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "Fin del simulacro"},
    )
    assert fin.status_code == 200
    assert supabase.llamadas[1][1] == {
        "p_operation_id": OP,
        "p_bloqueo_id": REGLA_ID,
        "p_motivo": "Fin del simulacro",
    }

    anulada = cliente.post(
        f"/api/v1/habilitaciones/{REGLA_ID}/anular",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "Llegó el bus"},
    )
    assert anulada.status_code == 200
    assert supabase.llamadas[2][0] == "habilitacion_anular"


def test_auxiliar_rechazado_por_el_servidor(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["bloqueo_crear"] = ApiError(403, "permiso_denegado", "No tienes permiso.")
    respuesta = cliente.post(
        "/api/v1/bloqueos",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "operacion": "SALIDA",
            "medio": "QR",
            "alcance": "INSTITUCION",
            "motivo": "Simulacro",
        },
    )
    assert respuesta.status_code == 403
