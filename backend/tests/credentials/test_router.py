"""Contrato HTTP de los carnets."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from app.modules.credentials.service import huella_lote
from tests.conftest import CABECERAS, SupabaseFalso

E1 = "11111111-0000-0000-0000-000000000001"
E2 = "11111111-0000-0000-0000-000000000002"
OP = "99999999-0000-0000-0000-000000000009"


def _lote(parametros: dict[str, Any]) -> dict[str, Any]:
    """Imita la RPC: devuelve el lote con la huella que llegó y una fila por estudiante."""
    return {
        "lote_id": "22222222-0000-0000-0000-000000000001",
        "tipo": "REPOSICION" if parametros["p_reposicion"] else "EMISION",
        "huella_lote": parametros["p_huella_lote"],
        "emitido_en": "2026-10-20T15:00:00+00:00",
        "institucion": {"numero_ie": "88021", "nombre_ie": "ALFONSO UGARTE"},
        "emitidas": [
            {
                "estudiante_id": item["estudiante_id"],
                "codigo": f"EST-00000{i}",
                "apellidos": "Quispe",
                "nombres": "Ana",
                "aula_id": None,
                "credencial_id": f"33333333-0000-0000-0000-00000000000{i}",
            }
            for i, item in enumerate(parametros["p_items"], start=1)
        ],
    }


def test_emitir_devuelve_pdf_y_envia_solo_huellas(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["credenciales_emitir"] = _lote

    respuesta = cliente.post(
        "/api/v1/credenciales",
        headers=CABECERAS,
        json={"operation_id": OP, "estudiantes": [E1, E2]},
    )

    assert respuesta.status_code == 200
    assert respuesta.headers["content-type"] == "application/pdf"
    assert respuesta.headers["cache-control"] == "no-store"
    assert respuesta.headers["x-carnets"] == "2"
    assert respuesta.content.startswith(b"%PDF")
    _, parametros, _ = supabase.llamadas[0]
    assert parametros["p_operation_id"] == OP
    assert parametros["p_reposicion"] is False
    assert parametros["p_motivo"] is None
    hashes = [item["token_hash"] for item in parametros["p_items"]]
    assert len(set(hashes)) == 2
    assert all(len(h) == 64 and set(h) <= set("0123456789abcdef") for h in hashes)
    assert parametros["p_huella_lote"] == huella_lote(hashes)
    # Ningún token en claro viaja a la base.
    assert "token" not in str(parametros["p_items"]).replace("token_hash", "")


def test_reintento_de_un_lote_anterior_no_puede_regenerar_el_pdf(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    def lote_anterior(parametros: dict[str, Any]) -> dict[str, Any]:
        return {**_lote(parametros), "huella_lote": "f" * 64}

    supabase.respuestas["credenciales_emitir"] = lote_anterior

    respuesta = cliente.post(
        "/api/v1/credenciales", headers=CABECERAS, json={"operation_id": OP, "estudiantes": [E1]}
    )

    assert respuesta.status_code == 409
    assert respuesta.json()["error"]["codigo"] == "emision_sin_pdf"


def test_reposicion_envia_motivo_y_errores_de_negocio_pasan_tal_cual(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["credenciales_emitir"] = ApiError(
        409, "credencial_ya_activa", "Uno de los estudiantes ya tiene un carnet activo."
    )

    respuesta = cliente.post(
        "/api/v1/credenciales",
        headers=CABECERAS,
        json={"operation_id": OP, "estudiantes": [E1], "reposicion": True, "motivo": "Extravío"},
    )

    assert respuesta.status_code == 409
    assert respuesta.json()["error"]["codigo"] == "credencial_ya_activa"
    assert supabase.llamadas[0][1]["p_motivo"] == "Extravío"


def test_emision_valida_la_entrada(cliente: TestClient) -> None:
    sin_estudiantes = cliente.post(
        "/api/v1/credenciales", headers=CABECERAS, json={"operation_id": OP, "estudiantes": []}
    )
    assert sin_estudiantes.status_code == 422
    campo_extra = cliente.post(
        "/api/v1/credenciales",
        headers=CABECERAS,
        json={"operation_id": OP, "estudiantes": [E1], "token": "X"},
    )
    assert campo_extra.status_code == 422


def test_listar_historial_y_resolver(cliente: TestClient, supabase: SupabaseFalso) -> None:
    credencial = {
        "id": "33333333-0000-0000-0000-000000000001",
        "estudiante_id": E1,
        "estado": "ACTIVA",
        "lote_id": "22222222-0000-0000-0000-000000000001",
        "emitida_en": "2026-10-20T15:00:00+00:00",
        "revocada_en": None,
        "motivo_revocacion": None,
        "credencial_anterior_id": None,
    }
    supabase.respuestas["credenciales_listar"] = {
        "aula_id": "44444444-0000-0000-0000-000000000001",
        "fecha": "2026-10-20",
        "filas": [
            {
                "estudiante_id": E1,
                "codigo": "EST-000001",
                "apellidos": "Quispe",
                "nombres": "Ana",
                "credencial": credencial,
                "total_emitidas": 1,
            }
        ],
    }
    supabase.respuestas["credencial_historial"] = [credencial]
    supabase.respuestas["credencial_resolver"] = {
        "credencial_id": credencial["id"],
        "emitida_en": credencial["emitida_en"],
        "estudiante": {
            "id": E1,
            "codigo": "EST-000001",
            "apellidos": "Quispe",
            "nombres": "Ana",
            "aula": {"id": "x", "nombre": "1.º A", "anio": 2026, "asignacion_id": "y"},
            "proxima_aula": None,
        },
    }

    listado = cliente.get(
        "/api/v1/aulas/44444444-0000-0000-0000-000000000001/credenciales", headers=CABECERAS
    )
    assert listado.status_code == 200
    assert listado.json()["filas"][0]["credencial"]["estado"] == "ACTIVA"

    historial = cliente.get(f"/api/v1/estudiantes/{E1}/credenciales", headers=CABECERAS)
    assert historial.status_code == 200
    assert len(historial.json()) == 1

    resuelto = cliente.post(
        "/api/v1/credenciales/resolver", headers=CABECERAS, json={"token": " abc123 "}
    )
    assert resuelto.status_code == 200
    assert resuelto.json()["estudiante"]["codigo"] == "EST-000001"
    assert supabase.llamadas[-1][1] == {"p_token": "abc123"}
