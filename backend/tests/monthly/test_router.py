"""Contrato HTTP del cierre mensual y los avisos."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

OP = "99999999-0000-0000-0000-000000000d01"
AULA = "44444444-0000-0000-0000-000000000001"
AVISO = "aaaaaaaa-0000-0000-0000-000000000d01"

EVAL = {
    "aula_id": AULA,
    "aula": "1.º A",
    "mes": "2026-09-01",
    "estado": "DIAS_SIN_CERRAR",
    "dias_sin_cerrar": ["2026-09-14"],
    "pendientes": 0,
    "salidas_sin_registrar": 4,
    "estudiantes": 32,
    "cierre": None,
    "version_anterior": None,
}


def _error(respuesta: Any) -> dict[str, Any]:
    cuerpo: dict[str, Any] = respuesta.json()["error"]
    return cuerpo


def test_vista_previa_y_cierre_por_grado(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["cierre_mensual_vista_previa"] = {
        "mes": "2026-09-01",
        "alcance": "GRADO",
        "aulas": [EVAL],
    }
    supabase.respuestas["cierre_mensual_ejecutar"] = {
        "mes": "2026-09-01",
        "alcance": "GRADO",
        "aulas": [{**EVAL, "estado": "CERRADO", "dias_sin_cerrar": [], "cierre": {"version": 1}}],
    }

    vista = cliente.get(
        "/api/v1/cierres-mensuales/vista-previa?mes=2026-09-15&alcance=GRADO&grado=1",
        headers=CABECERAS,
    )
    assert vista.status_code == 200
    assert vista.json()["aulas"][0]["dias_sin_cerrar"] == ["2026-09-14"]
    assert supabase.llamadas[0][1] == {
        "p_mes": "2026-09-15",
        "p_alcance": "GRADO",
        "p_aula_id": None,
        "p_grado": 1,
    }

    cierre = cliente.post(
        "/api/v1/cierres-mensuales",
        headers=CABECERAS,
        json={"operation_id": OP, "mes": "2026-09-01", "alcance": "GRADO", "grado": 1},
    )
    assert cierre.status_code == 201
    assert cierre.json()["aulas"][0]["estado"] == "CERRADO"


def test_aula_con_estudiantes_sin_clasificar(cliente: TestClient, supabase: SupabaseFalso) -> None:
    """N-61: el estado y la lista llegan al cliente; una base anterior no trae la lista."""
    zapata = {
        "estudiante_id": "11111111-0000-0000-0000-000000000007",
        "codigo": "EST-000007",
        "apellidos": "Zapata Prueba",
        "nombres": "Nuevo",
        "fecha": "2026-09-14",
    }
    supabase.respuestas["cierre_mensual_vista_previa"] = {
        "mes": "2026-09-01",
        "alcance": "AULA",
        "aulas": [
            {**EVAL, "estado": "SIN_CLASIFICAR", "dias_sin_cerrar": [], "sin_clasificar": [zapata]},
            {**EVAL, "aula_id": "44444444-0000-0000-0000-000000000002", "estado": "LISTO"},
        ],
    }
    vista = cliente.get(
        f"/api/v1/cierres-mensuales/vista-previa?mes=2026-09-01&alcance=AULA&aula_id={AULA}",
        headers=CABECERAS,
    )
    assert vista.status_code == 200
    aulas = vista.json()["aulas"]
    assert aulas[0]["estado"] == "SIN_CLASIFICAR"
    assert aulas[0]["sin_clasificar"] == [zapata]
    assert aulas[1]["sin_clasificar"] == []


def test_reabrir_exige_motivo_y_transmite_el_rechazo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    sin_motivo = cliente.post(
        "/api/v1/cierres-mensuales/reabrir",
        headers=CABECERAS,
        json={"operation_id": OP, "aula_id": AULA, "mes": "2026-09-01"},
    )
    assert sin_motivo.status_code == 422
    assert {d["campo"] for d in _error(sin_motivo)["detalles"]} == {"motivo"}

    supabase.respuestas["cierre_mensual_reabrir"] = ApiError(403, "permiso_denegado", "No.")
    denegado = cliente.post(
        "/api/v1/cierres-mensuales/reabrir",
        headers=CABECERAS,
        json={"operation_id": OP, "aula_id": AULA, "mes": "2026-09-01", "motivo": "Corrección"},
    )
    assert denegado.status_code == 403

    supabase.respuestas["cierre_mensual_reabrir"] = {
        **EVAL,
        "estado": "LISTO",
        "version_anterior": 1,
    }
    ok = cliente.post(
        "/api/v1/cierres-mensuales/reabrir",
        headers=CABECERAS,
        json={"operation_id": OP, "aula_id": AULA, "mes": "2026-09-01", "motivo": "Corrección"},
    )
    assert ok.status_code == 200
    assert ok.json()["version_anterior"] == 1


def test_historial_pendientes_y_avisos(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["cierres_mensuales_listar"] = [
        {
            "id": "cccccccc-0000-0000-0000-000000000d01",
            "aula_id": AULA,
            "aula": "1.º A",
            "mes": "2026-09-01",
            "version": 1,
            "estado": "SUSTITUIDA",
            "cerrado_en": "2026-10-01T15:00:00+00:00",
            "cerrado_por": "Directora",
            "sustituido_en": "2026-10-02T15:00:00+00:00",
            "sustituido_por": "Directora",
            "motivo_reapertura": "Contingencia",
            "resumen": {"estudiantes": 32},
        }
    ]
    supabase.respuestas["meses_pendientes_cierre"] = [{"mes": "2026-09-01", "aulas": ["1.º B"]}]
    supabase.respuestas["avisos_listar"] = {
        "no_leidos": 1,
        "avisos": [
            {
                "id": AVISO,
                "tipo": "CIERRE_MENSUAL",
                "titulo": "Se cerró 1.º A · 09/2026 (versión 1)",
                "referencia": {"aula_id": AULA},
                "creado_en": "2026-10-01T15:00:00+00:00",
                "leido_en": None,
            }
        ],
    }
    supabase.respuestas["aviso_marcar_leido"] = {"no_leidos": 0}
    supabase.respuestas["avisos_marcar_leidos"] = {"marcados": 1, "no_leidos": 0}

    historial = cliente.get(
        f"/api/v1/cierres-mensuales?anio_id={AULA}&mes=2026-09-01", headers=CABECERAS
    )
    assert historial.json()[0]["estado"] == "SUSTITUIDA"
    assert cliente.get("/api/v1/cierres-mensuales/pendientes", headers=CABECERAS).json()[0][
        "aulas"
    ] == ["1.º B"]
    avisos = cliente.get("/api/v1/avisos?solo_no_leidos=true", headers=CABECERAS)
    assert avisos.json()["no_leidos"] == 1
    assert supabase.llamadas[2][1] == {"p_solo_no_leidos": True}
    leido = cliente.post(f"/api/v1/avisos/{AVISO}/leido", headers=CABECERAS)
    assert leido.json()["no_leidos"] == 0
    assert supabase.llamadas[3][1] == {"p_aviso_id": AVISO}
    # N-222: al abrir la campana, lo mostrado queda leído en una sola llamada.
    leidos = cliente.post("/api/v1/avisos/leidos", json={"aviso_ids": [AVISO]}, headers=CABECERAS)
    assert leidos.json() == {"marcados": 1, "no_leidos": 0}
    assert supabase.llamadas[4][:2] == ("avisos_marcar_leidos", {"p_aviso_ids": [AVISO]})


def test_marcar_avisos_leidos_valida_la_lista(cliente: TestClient, supabase: SupabaseFalso) -> None:
    """La forma se valida antes de llamar a la base: ids con formato y hasta cien."""
    mal_formado = cliente.post(
        "/api/v1/avisos/leidos", json={"aviso_ids": ["no-es-uuid"]}, headers=CABECERAS
    )
    assert mal_formado.status_code == 422
    demasiados = cliente.post(
        "/api/v1/avisos/leidos", json={"aviso_ids": [AVISO] * 101}, headers=CABECERAS
    )
    assert demasiados.status_code == 422
    assert supabase.llamadas == []
