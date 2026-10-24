"""Contrato HTTP de la ficha del personal (F13b, N-175).

Quién ve qué ficha (el administrador todas; el auxiliar, solo la suya) lo decide la base y se
prueba con pgTAP; aquí, la forma de la respuesta y que el error de la base llegue tal cual.
"""

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

CUENTA = "aaaaaaaa-1111-2222-3333-444444444444"
FICHA = {
    "id": CUENTA,
    "nombres": "Luis",
    "apellidos": "Benites Soto",
    "correo": "luis@prueba.pe",
    "roles": ["AUXILIAR"],
    "estado": "ACTIVA",
    "activacion_pendiente": False,
    "ultimo_ingreso": "2026-10-24T13:00:00+00:00",
    "creada_en": "2026-03-01T12:00:00+00:00",
    "ultima_actividad": "2026-10-24T14:30:00+00:00",
}


def test_ficha_con_ultima_actividad(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["personal_obtener"] = FICHA
    respuesta = cliente.get(f"/api/v1/personal/{CUENTA}", headers=CABECERAS)
    assert respuesta.status_code == 200
    assert respuesta.json()["ultima_actividad"] == "2026-10-24T14:30:00Z"
    assert supabase.llamadas[0][:2] == ("personal_obtener", {"p_cuenta_id": CUENTA})


def test_ficha_ajena_responde_el_403_de_la_base(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["personal_obtener"] = ApiError(
        403, "permiso_denegado", "Solo puedes ver tu propia ficha."
    )
    respuesta = cliente.get(f"/api/v1/personal/{CUENTA}", headers=CABECERAS)
    assert respuesta.status_code == 403
    assert respuesta.json()["error"]["mensaje"] == "Solo puedes ver tu propia ficha."


def test_ficha_con_id_invalido(cliente: TestClient, supabase: SupabaseFalso) -> None:
    assert cliente.get("/api/v1/personal/no-es-uuid", headers=CABECERAS).status_code == 422
    assert supabase.llamadas == []
