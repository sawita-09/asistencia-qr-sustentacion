"""Contrato HTTP de los movimientos (F10b)."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

OP = "99999999-0000-0000-0000-000000000901"
E1 = "11111111-0000-0000-0000-000000000001"
AULA = "44444444-0000-0000-0000-000000000001"
SALIDA = "55555555-0000-0000-0000-000000000002"

AUTORIZACION = {
    "id": "66666666-0000-0000-0000-000000000001",
    "tipo": "SALIDA_TEMPORAL",
    "motivo": "Cita médica",
    "autoriza": "Subdirectora",
    "hora_prevista_retorno": "11:00:00",
}

HECHO = {
    "id": SALIDA,
    "tipo": "SALIDA_TEMPORAL",
    "origen": "MANUAL",
    "fecha": "2026-10-20",
    "hora_observada": "10:00:00",
    "registrada_en": "2026-10-20T15:00:00+00:00",
    "clasificacion": None,
    "motivo_codigo": None,
    "nota": None,
    "motivo": "Cita médica",
    "aula_id": AULA,
    "aula": "1.º A",
    "relacionado_id": "55555555-0000-0000-0000-000000000001",
    "minutos_retraso": None,
    "autorizacion": AUTORIZACION,
}

RESULTADO = {
    "resultado": "CONFIRMADO",
    "fecha": "2026-10-20",
    "estudiante": {"id": E1, "codigo": "EST-000001", "apellidos": "Quispe", "nombres": "Ana"},
    "hecho": HECHO,
    "estado": {"resultado_base": "TARDANZA", "origen": "QR", "clasificacion_final": "TARDANZA"},
    "permanencia": "FUERA_TEMPORAL",
}


def _error(respuesta: Any) -> dict[str, Any]:
    cuerpo: dict[str, Any] = respuesta.json()["error"]
    return cuerpo


def test_salida_temporal_reenvia_los_datos_y_devuelve_la_permanencia(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["movimiento_salida_temporal"] = RESULTADO

    respuesta = cliente.post(
        "/api/v1/movimientos/salidas-temporales",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "estudiante_id": E1,
            "motivo": " Cita médica ",
            "autoriza": " Subdirectora ",
            "hora_prevista_retorno": "11:00",
        },
    )

    assert respuesta.status_code == 201
    cuerpo = respuesta.json()
    assert cuerpo["permanencia"] == "FUERA_TEMPORAL"
    assert cuerpo["hecho"]["autorizacion"]["autoriza"] == "Subdirectora"
    assert cuerpo["hecho"]["autorizacion"]["hora_prevista_retorno"] == "11:00:00"
    assert supabase.llamadas[0][1] == {
        "p_operation_id": OP,
        "p_estudiante_id": E1,
        "p_fecha": None,
        "p_motivo": "Cita médica",
        "p_autoriza": "Subdirectora",
        "p_hora_prevista_retorno": "11:00:00",
        "p_hora_observada": None,
    }


def test_salida_temporal_exige_la_hora_prevista(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = cliente.post(
        "/api/v1/movimientos/salidas-temporales",
        headers=CABECERAS,
        json={"operation_id": OP, "estudiante_id": E1, "motivo": "Cita", "autoriza": "Director"},
    )
    assert respuesta.status_code == 422
    assert supabase.llamadas == []


def test_salida_anticipada_exige_quien_autoriza_y_no_admite_campos_extra(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    sin_autoriza = cliente.post(
        "/api/v1/movimientos/salidas-anticipadas",
        headers=CABECERAS,
        json={"operation_id": OP, "estudiante_id": E1, "motivo": "Cita", "autoriza": " x "},
    )
    con_extra = cliente.post(
        "/api/v1/movimientos/salidas-anticipadas",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "estudiante_id": E1,
            "motivo": "Cita",
            "autoriza": "Director",
            "actor_id": E1,
        },
    )
    assert sin_autoriza.status_code == 422
    assert con_extra.status_code == 422
    assert supabase.llamadas == []


def test_salida_anticipada_con_fecha_y_hora_pasadas(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["movimiento_salida_anticipada"] = {
        **RESULTADO,
        "hecho": {**HECHO, "tipo": "SALIDA_ANTICIPADA"},
        "permanencia": "SALIDA_DEFINITIVA",
    }
    respuesta = cliente.post(
        "/api/v1/movimientos/salidas-anticipadas",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "estudiante_id": E1,
            "fecha": "2026-10-19",
            "motivo": "Malestar",
            "autoriza": "Director",
            "hora_observada": "10:15",
        },
    )
    assert respuesta.status_code == 201
    assert respuesta.json()["permanencia"] == "SALIDA_DEFINITIVA"
    assert supabase.llamadas[0][1] == {
        "p_operation_id": OP,
        "p_estudiante_id": E1,
        "p_fecha": "2026-10-19",
        "p_motivo": "Malestar",
        "p_autoriza": "Director",
        "p_hora_observada": "10:15:00",
    }


def test_retorno_devuelve_el_retraso(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["movimiento_retorno"] = {
        **RESULTADO,
        "hecho": {
            **HECHO,
            "tipo": "RETORNO",
            "relacionado_id": SALIDA,
            "minutos_retraso": 25,
            "autorizacion": None,
        },
        "permanencia": "DENTRO",
    }
    respuesta = cliente.post(
        "/api/v1/movimientos/retornos",
        headers=CABECERAS,
        json={"operation_id": OP, "estudiante_id": E1, "nota": " Volvió con su madre "},
    )
    assert respuesta.status_code == 201
    assert respuesta.json()["hecho"]["minutos_retraso"] == 25
    assert respuesta.json()["hecho"]["relacionado_id"] == SALIDA
    assert supabase.llamadas[0][1]["p_nota"] == "Volvió con su madre"


def test_conversion_y_reingreso_reenvian_a_su_rpc(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["movimiento_convertir_definitiva"] = {
        **RESULTADO,
        "permanencia": "SALIDA_DEFINITIVA",
    }
    supabase.respuestas["movimiento_reingreso"] = {**RESULTADO, "permanencia": "DENTRO"}

    conversion = cliente.post(
        "/api/v1/movimientos/conversiones",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "hecho_id": SALIDA,
            "motivo": "No regresará",
            "autoriza": "Director",
        },
    )
    reingreso = cliente.post(
        "/api/v1/movimientos/reingresos",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "estudiante_id": E1,
            "motivo": "Examen",
            "autoriza": "Coordinadora",
        },
    )

    assert conversion.status_code == 201
    assert reingreso.json()["permanencia"] == "DENTRO"
    assert supabase.nombres_llamados() == [
        "movimiento_convertir_definitiva",
        "movimiento_reingreso",
    ]
    assert supabase.llamadas[0][1] == {
        "p_operation_id": OP,
        "p_hecho_id": SALIDA,
        "p_motivo": "No regresará",
        "p_autoriza": "Director",
    }
    assert supabase.llamadas[1][1]["p_autoriza"] == "Coordinadora"


def test_un_rechazo_de_la_base_se_transmite_con_su_codigo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["movimiento_reingreso"] = ApiError(
        409, "suspension_activa", "Estudiante con suspensión activa: el reingreso no la levanta."
    )
    respuesta = cliente.post(
        "/api/v1/movimientos/reingresos",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "estudiante_id": E1,
            "motivo": "Examen",
            "autoriza": "Coordinadora",
        },
    )
    assert respuesta.status_code == 409
    assert _error(respuesta)["codigo"] == "suspension_activa"


def test_anular_devuelve_el_dia_con_la_permanencia(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["movimiento_anular"] = {
        "fecha": "2026-10-20",
        "estudiante": {"id": E1},
        "lectivo": True,
        "con_asignacion": True,
        "cerrado": False,
        "estado": None,
        "permanencia": "DENTRO",
        "hechos": [
            {**HECHO, "anulado_en": "2026-10-20T16:00:00+00:00", "motivo_anulacion": "Error"}
        ],
        "regularizaciones": [],
        "justificaciones": [],
        "anulado": HECHO,
    }
    respuesta = cliente.post(
        "/api/v1/movimientos/anulaciones",
        headers=CABECERAS,
        json={"operation_id": OP, "hecho_id": SALIDA, "motivo": "Registrada por error"},
    )
    assert respuesta.status_code == 200
    assert respuesta.json()["permanencia"] == "DENTRO"
    assert respuesta.json()["hechos"][0]["autorizacion"]["autoriza"] == "Subdirectora"


def test_fuera_ahora_filtra_por_fecha_y_aula(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["movimientos_fuera"] = {
        "fecha": "2026-10-20",
        "generado_en": "2026-10-20T16:30:00+00:00",
        "filas": [
            {
                "estudiante_id": E1,
                "codigo": "EST-000001",
                "apellidos": "Quispe",
                "nombres": "Ana",
                "aula_id": AULA,
                "aula": "1.º A",
                "salida": HECHO,
                "hora_prevista_retorno": "11:00:00",
                "minutos_retraso": 30,
            }
        ],
    }
    respuesta = cliente.get(
        f"/api/v1/movimientos/fuera?fecha=2026-10-20&aula_id={AULA}", headers=CABECERAS
    )
    assert respuesta.status_code == 200
    assert respuesta.json()["filas"][0]["minutos_retraso"] == 30
    assert supabase.llamadas[0][1] == {"p_fecha": "2026-10-20", "p_aula_id": AULA}
