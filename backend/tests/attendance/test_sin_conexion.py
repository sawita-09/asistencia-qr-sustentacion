"""Lecturas del escáner sin conexión (RF-OFF-01, N-196, ADR-15): la API reenvía la hora del
dispositivo solo cuando viene de la cola y devuelve la marca «diferido». Las reglas de
credibilidad se prueban con pgTAP."""

from fastapi.testclient import TestClient

from tests.attendance.test_router import HECHO, OP, RESULTADO
from tests.conftest import CABECERAS, SupabaseFalso

HORA = "2026-10-30T12:41:05.120000+00:00"
DIFERIDO = {
    **RESULTADO,
    "hecho": {**HECHO, "diferido": True, "hora_dispositivo": HORA, "clasificacion": "PUNTUAL"},
}


def test_ingreso_de_la_cola_reenvia_la_hora_del_dispositivo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["asistencia_ingreso_qr"] = DIFERIDO
    respuesta = cliente.post(
        "/api/v1/asistencia/ingresos/qr",
        headers=CABECERAS,
        json={"operation_id": OP, "token": "T" * 25, "hora_dispositivo": HORA},
    )
    assert respuesta.status_code == 201
    hecho = respuesta.json()["hecho"]
    assert hecho["diferido"] is True
    assert hecho["hora_dispositivo"] == "2026-10-30T12:41:05.120000Z"
    assert supabase.llamadas[0][1] == {
        "p_operation_id": OP,
        "p_token": "T" * 25,
        "p_hora_dispositivo": HORA,
    }


def test_salida_de_la_cola_reenvia_la_hora_del_dispositivo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["asistencia_salida_qr"] = DIFERIDO
    respuesta = cliente.post(
        "/api/v1/asistencia/salidas/qr",
        headers=CABECERAS,
        json={"operation_id": OP, "token": "T" * 25, "hora_dispositivo": HORA},
    )
    assert respuesta.status_code == 201
    assert supabase.llamadas[0][1]["p_hora_dispositivo"] == HORA


def test_en_linea_no_envia_la_hora_y_el_hecho_no_es_diferido(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["asistencia_ingreso_qr"] = RESULTADO
    respuesta = cliente.post(
        "/api/v1/asistencia/ingresos/qr",
        headers=CABECERAS,
        json={"operation_id": OP, "token": "T" * 25},
    )
    assert respuesta.status_code == 201
    assert respuesta.json()["hecho"]["diferido"] is False
    assert "p_hora_dispositivo" not in supabase.llamadas[0][1]


def test_la_hora_del_dispositivo_debe_tener_zona_horaria(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = cliente.post(
        "/api/v1/asistencia/ingresos/qr",
        headers=CABECERAS,
        json={"operation_id": OP, "token": "T" * 25, "hora_dispositivo": "2026-10-30T07:41:05"},
    )
    assert respuesta.status_code == 422
    assert supabase.llamadas == []
