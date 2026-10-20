"""Contrato HTTP del reporte mensual."""

from io import BytesIO

from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso
from tests.reports.test_excel import DEFINITIVO, _reporte

DATOS = _reporte(DEFINITIVO).model_dump(mode="json")


def test_datos_del_reporte(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["reporte_mensual"] = DATOS
    respuesta = cliente.get(
        "/api/v1/reportes/mensual?mes=2026-09-01&alcance=GRADO&grado=1", headers=CABECERAS
    )
    assert respuesta.status_code == 200
    assert respuesta.json()["aulas"][0]["tipo"] == "DEFINITIVO"
    assert supabase.llamadas[0][1] == {
        "p_mes": "2026-09-01",
        "p_alcance": "GRADO",
        "p_aula_id": None,
        "p_grado": 1,
    }


def test_excel_se_descarga_sin_cache(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["reporte_mensual"] = DATOS
    respuesta = cliente.get(
        "/api/v1/reportes/mensual/excel?mes=2026-09-01&alcance=AULA"
        "&aula_id=44444444-0000-0000-0000-000000000001",
        headers=CABECERAS,
    )
    assert respuesta.status_code == 200
    assert respuesta.headers["content-type"].startswith(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert respuesta.headers["cache-control"] == "no-store"
    assert (
        'filename="informe-asistencia-2026-09-1A-v2.xlsx"'
        in respuesta.headers["content-disposition"]
    )
    assert load_workbook(BytesIO(respuesta.content)).sheetnames == ["1.º A"]


def test_rechazo_del_servidor_no_genera_archivo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["reporte_mensual"] = ApiError(403, "permiso_denegado", "No.")
    respuesta = cliente.get(
        "/api/v1/reportes/mensual/excel?mes=2026-09-01&alcance=SECUNDARIA", headers=CABECERAS
    )
    assert respuesta.status_code == 403
    assert respuesta.headers["content-type"].startswith("application/json")
