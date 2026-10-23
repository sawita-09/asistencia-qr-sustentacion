"""Contrato HTTP de las tareas automáticas (F10d)."""

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

OP = "99999999-0000-0000-0000-000000000e01"
AULA = "44444444-0000-0000-0000-000000000001"

CONFIG = {
    "tarea": "CIERRE_DIARIO",
    "activa": True,
    "minutos": 20,
    "actualizada_en": "2026-10-22T15:00:00+00:00",
    "actualizada_por": "Auxiliar Uno",
}


def test_estado_con_horario_de_hoy_y_ejecuciones(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["tareas_automaticas_estado"] = {
        "fecha": "2026-10-22",
        "generado_en": "2026-10-22T20:00:00+00:00",
        "tareas": [
            {
                **CONFIG,
                "ultima": {
                    "fecha": "2026-10-22",
                    "hora_efectiva": "2026-10-22T13:20:00+00:00",
                    "estado": "HECHA",
                },
                "fallos": 0,
            }
        ],
        "hoy": [
            {
                "aula_id": AULA,
                "aula": "1.º A",
                "lectivo": True,
                "limite_qr": "08:00:00",
                "fin_salida": "14:30:00",
                "cierre_previsto": "08:20:00",
                "salida_prevista": "15:00:00",
            }
        ],
        "ejecuciones": [
            {
                "tarea": "CIERRE_DIARIO",
                "fecha": "2026-10-22",
                "aula_id": AULA,
                "aula": "1.º A",
                "hora_prevista": "2026-10-22T13:20:00+00:00",
                "hora_efectiva": "2026-10-22T13:22:00+00:00",
                "retraso_minutos": 2,
                "intentos": 1,
                "estado": "HECHA",
                "origen": "PG_CRON",
                "detalle": {"faltas": 3, "presentes": 28},
                "error": None,
            }
        ],
    }
    respuesta = cliente.get("/api/v1/tareas-automaticas", headers=CABECERAS)
    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["hoy"][0]["cierre_previsto"] == "08:20:00"
    assert cuerpo["ejecuciones"][0]["retraso_minutos"] == 2
    assert cuerpo["tareas"][0]["ultima"]["estado"] == "HECHA"


def test_configurar_reenvia_la_tarea_y_valida_los_minutos(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["tarea_configurar"] = {**CONFIG, "tarea": "SALIDA_AUTOMATICA"}
    respuesta = cliente.post(
        "/api/v1/tareas-automaticas/SALIDA_AUTOMATICA/configuracion",
        headers=CABECERAS,
        json={"operation_id": OP, "activa": True, "minutos": 20, "motivo": "Piloto"},
    )
    fuera_de_rango = cliente.post(
        "/api/v1/tareas-automaticas/CIERRE_DIARIO/configuracion",
        headers=CABECERAS,
        json={"operation_id": OP, "activa": True, "minutos": 300, "motivo": "Piloto"},
    )
    tarea_inexistente = cliente.post(
        "/api/v1/tareas-automaticas/OTRA/configuracion",
        headers=CABECERAS,
        json={"operation_id": OP, "activa": True, "minutos": 20, "motivo": "Piloto"},
    )
    assert respuesta.status_code == 200
    assert fuera_de_rango.status_code == 422
    assert tarea_inexistente.status_code == 422
    assert supabase.llamadas == [
        (
            "tarea_configurar",
            {
                "p_operation_id": OP,
                "p_tarea": "SALIDA_AUTOMATICA",
                "p_activa": True,
                "p_minutos": 20,
                "p_motivo": "Piloto",
            },
            supabase.llamadas[0][2],
        )
    ]


def test_ejecutar_ahora_y_rechazo_para_el_auxiliar(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["tareas_automaticas_ejecutar"] = {
        "instante": "2026-10-22T20:00:00+00:00",
        "hechas": 2,
        "omitidas": 1,
        "fallos": 0,
    }
    respuesta = cliente.post(
        "/api/v1/tareas-automaticas/ejecutar", headers=CABECERAS, json={"operation_id": OP}
    )
    assert respuesta.json()["hechas"] == 2
    assert supabase.llamadas[0][1] == {"p_operation_id": OP}

    supabase.respuestas["tareas_automaticas_ejecutar"] = ApiError(
        403, "permiso_denegado", "No tienes permiso para esta operación."
    )
    rechazo = cliente.post(
        "/api/v1/tareas-automaticas/ejecutar", headers=CABECERAS, json={"operation_id": OP}
    )
    assert rechazo.status_code == 403
