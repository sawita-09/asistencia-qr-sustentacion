"""Contrato HTTP de estadísticas, actividad y auditoría."""

from fastapi.testclient import TestClient

from tests.conftest import CABECERAS, SupabaseFalso

CONTEO = {
    "puntuales": 8,
    "tardanzas": 1,
    "tardanzas_justificadas": 1,
    "faltas": 2,
    "justificadas": 3,
    "pendientes": 0,
    "porcentaje": 83.3,
}
AULA = "44444444-0000-0000-0000-000000000001"


def test_estadisticas_con_porcentaje_o_sin_dias_evaluables(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["estadisticas"] = {
        "desde": "2026-09-01",
        "hasta": "2026-09-30",
        "alcance": "AULA",
        "total": CONTEO,
        "grados": [{**CONTEO, "grado": 1}],
        "aulas": [{**CONTEO, "aula_id": AULA, "aula": "1.º A"}],
        "estudiantes": [
            {
                **CONTEO,
                "porcentaje": None,
                "estudiante_id": "11111111-0000-0000-0000-000000000001",
                "codigo": "EST-000001",
                "apellidos": "Quispe",
                "nombres": "Ana",
            }
        ],
    }
    respuesta = cliente.get(
        f"/api/v1/reportes/estadisticas?desde=2026-09-01&hasta=2026-09-30&alcance=AULA&aula_id={AULA}",
        headers=CABECERAS,
    )
    assert respuesta.status_code == 200
    assert respuesta.json()["total"]["porcentaje"] == 83.3
    assert respuesta.json()["estudiantes"][0]["porcentaje"] is None
    assert supabase.llamadas[0][1]["p_aula_id"] == AULA


def test_actividad_y_auditoria(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["actividad_resumen"] = {
        "desde": "2026-10-20",
        "hasta": "2026-10-20",
        "personas": [
            {
                "cuenta_id": AULA,
                "nombre": "Auxiliar Uno",
                "ingresos_qr": 120,
                "ingresos_manuales": 4,
                "salidas": 100,
                "correcciones": 2,
                "cierres_diarios": 5,
                "cierres_mensuales": 0,
            }
        ],
        "automaticos": None,
    }
    supabase.respuestas["auditoria_consultar"] = {
        "total": 1,
        "limite": 20,
        "desplazamiento": 0,
        "filas": [
            {
                "id": 7,
                "ocurrido_en": "2026-10-20T15:00:00+00:00",
                "tipo_actor": "USUARIO",
                "actor": "Auxiliar Uno",
                "actor_id": AULA,
                "accion": "asistencia.regularizar",
                "entidad": "regularizacion",
                "entidad_id": "x",
                "objeto": "Aguilar, Ana",
                "motivo": "No vino",
                "antes": None,
                "despues": {"clasificacion_final": "FALTA"},
                "request_id": "abc",
            }
        ],
    }
    actividad = cliente.get(
        "/api/v1/reportes/actividad?desde=2026-10-20&hasta=2026-10-20", headers=CABECERAS
    )
    assert actividad.json()["personas"][0]["ingresos_qr"] == 120
    auditoria = cliente.get(
        "/api/v1/reportes/auditoria?desde=2026-10-20&hasta=2026-10-20"
        f"&tema=asistencia&tema=movimiento&actor_id={AULA}&limite=20",
        headers=CABECERAS,
    )
    fila = auditoria.json()["filas"][0]
    assert fila["request_id"] == "abc"
    assert fila["actor_id"] == AULA
    assert fila["objeto"] == "Aguilar, Ana"
    argumentos = supabase.llamadas[1][1]
    assert argumentos["p_temas"] == ["asistencia", "movimiento"]
    assert argumentos["p_actor_id"] == AULA
    assert argumentos["p_solo_sistema"] is False
    assert argumentos["p_limite"] == 20
    assert "p_accion" not in argumentos

    sistema = cliente.get(
        "/api/v1/reportes/auditoria?desde=2026-10-20&hasta=2026-10-20&sistema=true",
        headers=CABECERAS,
    )
    assert sistema.status_code == 200
    assert supabase.llamadas[2][1]["p_solo_sistema"] is True
    assert supabase.llamadas[2][1]["p_temas"] is None
    assert supabase.llamadas[2][1]["p_actor_id"] is None

    for consulta in ("tema=Asistencia;drop", "actor_id=no-es-uuid"):
        invalida = cliente.get(
            f"/api/v1/reportes/auditoria?desde=2026-10-20&hasta=2026-10-20&{consulta}",
            headers=CABECERAS,
        )
        assert invalida.status_code == 422, consulta

    excesivo = cliente.get(
        "/api/v1/reportes/auditoria?desde=2026-10-20&hasta=2026-10-20&limite=500",
        headers=CABECERAS,
    )
    assert excesivo.status_code == 422
