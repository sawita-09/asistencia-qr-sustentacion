"""Contrato HTTP de la consulta de la familia (F11c). Las reglas se prueban con pgTAP."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

EST = "33333333-0000-0000-0000-000000000001"
CONTEO = {
    "puntuales": 10,
    "tardanzas": 1,
    "tardanzas_justificadas": 0,
    "faltas": 1,
    "justificadas": 1,
    "pendientes": 0,
    "porcentaje": 91.7,
}
DIA: dict[str, Any] = {
    "fecha": "2026-10-22",
    "estado": "PUNTUAL",
    "cierre_pendiente": False,
    "hora_ingreso": "07:42",
    "hora_salida": "13:30",
    "justificacion": None,
    "movimientos": [
        {"tipo": "SALIDA_TEMPORAL", "hora": "10:00"},
        {"tipo": "RETORNO", "hora": "10:40"},
    ],
}


def test_hijos_con_el_estado_de_hoy(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["familia_estudiantes"] = [
        {
            "id": EST,
            "codigo": "EST-000001",
            "apellidos": "Quispe",
            "nombres": "Ana",
            "parentesco": "MADRE",
            "parentesco_otro": None,
            "aula": "1.º A",
            "hoy": {
                "fecha": "2026-10-23",
                "estado": "SIN_REGISTRO",
                "cierre_pendiente": True,
                "hora_ingreso": None,
                "hora_salida": None,
                "justificacion": None,
                "movimientos": [],
            },
        }
    ]
    respuesta = cliente.get("/api/v1/familia/estudiantes", headers=CABECERAS)
    assert respuesta.json()[0]["hoy"]["cierre_pendiente"] is True
    assert supabase.llamadas[0][2] != "service_role"


def test_mes_y_dia(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["familia_mes"] = {
        "estudiante": {"id": EST, "codigo": "EST-000001", "apellidos": "Quispe", "nombres": "Ana"},
        "aula": "1.º A",
        "anio": {"anio": 2026, "inicio": "2026-01-02", "fin": "2026-12-30"},
        "mes": "2026-10-01",
        "dias": [DIA, {"fecha": "2026-10-24", "estado": "SIN_CLASES"}],
        "resumen_mes": CONTEO,
        "resumen_anio": CONTEO,
    }
    supabase.respuestas["familia_dia"] = DIA
    mes = cliente.get(f"/api/v1/familia/estudiantes/{EST}/mes?mes=2026-10-01", headers=CABECERAS)
    sin_mes = cliente.get(f"/api/v1/familia/estudiantes/{EST}/mes", headers=CABECERAS)
    dia = cliente.get(f"/api/v1/familia/estudiantes/{EST}/dia?fecha=2026-10-22", headers=CABECERAS)
    sin_fecha = cliente.get(f"/api/v1/familia/estudiantes/{EST}/dia", headers=CABECERAS)
    assert mes.json()["dias"][1]["movimientos"] == []
    assert sin_mes.status_code == 200
    assert mes.json()["resumen_anio"]["porcentaje"] == 91.7
    assert supabase.llamadas[0][1] == {"p_estudiante_id": EST, "p_mes": "2026-10-01"}
    assert supabase.llamadas[1][1] == {"p_estudiante_id": EST, "p_mes": None}
    assert dia.json()["movimientos"][0] == {"tipo": "SALIDA_TEMPORAL", "hora": "10:00"}
    assert supabase.llamadas[2][1] == {"p_estudiante_id": EST, "p_fecha": "2026-10-22"}
    assert sin_fecha.status_code == 422


def test_estudiante_ajeno_o_revocado_no_existe(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["familia_dia"] = ApiError(
        404, "estudiante_no_encontrado", "El estudiante no existe."
    )
    respuesta = cliente.get(
        f"/api/v1/familia/estudiantes/{EST}/dia?fecha=2026-10-22", headers=CABECERAS
    )
    sin_sesion = cliente.get("/api/v1/familia/estudiantes")
    assert (respuesta.status_code, respuesta.json()["error"]["codigo"]) == (
        404,
        "estudiante_no_encontrado",
    )
    assert sin_sesion.status_code == 401
