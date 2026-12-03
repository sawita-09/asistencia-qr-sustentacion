"""Contrato HTTP de la predicción del riesgo (F19, Base §6.19). Las reglas (modelo, puntuación,
quién ve) se prueban con pgTAP; aquí, el reenvío a las RPC."""

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

EST = "33333333-0000-0000-0000-000000000001"
AULA = "44444444-0000-0000-0000-000000000001"
MODELO = {
    "id": "77777777-0000-0000-0000-000000000001",
    "version": "1",
    "origen_datos": "SIMULADOS",
    "descripcion": "Regresión logística entrenada con asistencia SIMULADA.",
    "entrenado_en": "2026-12-03T05:00:00",
    "caracteristicas": ["f10", "f20"],
    "umbral_alto": 0.4,
    "umbral_medio": 0.2,
    "metricas": {"auc": 0.799},
}
PREDICCION = {
    "estudiante": {"id": EST, "codigo": "EST-000007", "apellidos": "Aguilar", "nombres": "Ana"},
    "aula": {"id": AULA, "nombre": "3.º A"},
    "probabilidad": 0.4681,
    "nivel": "ALTO",
    "fecha": "2026-12-02",
    "dias": 120,
    "factores": [
        {"nombre": "f40", "valor": 6, "peso": 0.901, "efecto": "SUBE"},
        {"nombre": "f20", "valor": 4, "peso": 0.753, "efecto": "SUBE"},
        {"nombre": "dias_ultima", "valor": 0, "peso": 0.283, "efecto": "SUBE"},
    ],
    "caracteristicas": {"f10": 3, "f20": 4},
    "calculada_en": "2026-12-03T01:30:00+00:00",
}


def test_lista_reenvia_los_filtros(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["riesgo_listar"] = {
        "activa": True,
        "modelo": MODELO,
        "calculada_en": "2026-12-03T01:30:00+00:00",
        "evaluados": 130,
        "altos": 3,
        "medios": 9,
        "total": 12,
        "filas": [PREDICCION],
    }
    respuesta = cliente.get(
        f"/api/v1/asistencia/riesgo?incluir_bajo=true&aula_id={AULA}", headers=CABECERAS
    )
    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["modelo"]["origen_datos"] == "SIMULADOS"
    assert cuerpo["filas"][0]["nivel"] == "ALTO"
    assert cuerpo["filas"][0]["factores"][0]["efecto"] == "SUBE"
    assert supabase.llamadas[0][0] == "riesgo_listar"
    assert supabase.llamadas[0][1] == {"p_incluir_bajo": True, "p_aula_id": AULA}


def test_lista_apagada_sin_modelo(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["riesgo_listar"] = {
        "activa": False,
        "modelo": None,
        "calculada_en": None,
        "evaluados": 0,
        "altos": 0,
        "medios": 0,
        "total": 0,
        "filas": [],
    }
    respuesta = cliente.get("/api/v1/asistencia/riesgo", headers=CABECERAS)
    assert respuesta.status_code == 200
    assert respuesta.json()["modelo"] is None
    assert supabase.llamadas[0][1] == {"p_incluir_bajo": False, "p_aula_id": None}


def test_riesgo_de_un_estudiante(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["riesgo_estudiante"] = {
        "activa": True,
        "modelo": MODELO,
        "prediccion": None,
    }
    respuesta = cliente.get(f"/api/v1/asistencia/riesgo/{EST}", headers=CABECERAS)
    assert respuesta.status_code == 200
    assert respuesta.json()["prediccion"] is None
    assert supabase.llamadas[0][:2] == ("riesgo_estudiante", {"p_estudiante_id": EST})


def test_errores_de_la_rpc_se_propagan(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["riesgo_listar"] = ApiError(
        403, "permiso_denegado", "Solo los tutores consultan las alertas de sus aulas de tutoría."
    )
    respuesta = cliente.get("/api/v1/asistencia/riesgo", headers=CABECERAS)
    assert respuesta.status_code == 403
    assert respuesta.json()["error"]["codigo"] == "permiso_denegado"


def test_sin_sesion_no_llama(cliente: TestClient, supabase: SupabaseFalso) -> None:
    assert cliente.get("/api/v1/asistencia/riesgo").status_code == 401
    assert supabase.llamadas == []
