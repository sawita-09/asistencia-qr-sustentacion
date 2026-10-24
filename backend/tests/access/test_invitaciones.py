"""Contrato HTTP de cancelar y reenviar invitaciones y del filtro por rol (F13a).

Las reglas (solo el administrador, cuenta pendiente, un minuto entre reenvíos) se prueban
con pgTAP; aquí, el orden de las llamadas y los errores que ve la interfaz.
"""

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

CUENTA = "aaaaaaaa-1111-2222-3333-444444444444"
OP = "eeeeeeee-0000-0000-0000-000000000001"


def test_lista_filtra_por_rol(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["personal_listar"] = {
        "total": 0,
        "limite": 50,
        "desplazamiento": 0,
        "por_rol": {"ADMIN": 1, "AUXILIAR": 2, "DOCENTE": 5},
        "filas": [],
    }
    respuesta = cliente.get("/api/v1/personal?rol=DOCENTE", headers=CABECERAS)
    assert respuesta.status_code == 200
    assert respuesta.json()["por_rol"] == {"ADMIN": 1, "AUXILIAR": 2, "DOCENTE": 5}
    assert supabase.llamadas[0][1]["p_rol"] == "DOCENTE"


def test_un_rol_desconocido_no_llega_a_la_base(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = cliente.get("/api/v1/personal?rol=DIRECTOR", headers=CABECERAS)
    assert respuesta.status_code == 422
    assert supabase.llamadas == []


def test_reenviar_registra_y_luego_envia_el_correo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["personal_invitacion_reenviar"] = {
        "cuenta_id": CUENTA,
        "correo": "ana@prueba.pe",
    }
    respuesta = cliente.post(
        f"/api/v1/personal/{CUENTA}/invitacion/reenviar",
        json={"operation_id": OP},
        headers=CABECERAS,
    )
    assert respuesta.status_code == 200
    assert respuesta.json() == {"cuenta_id": CUENTA, "estado": "REENVIADA"}
    assert supabase.nombres_llamados() == ["personal_invitacion_reenviar", "auth.invitar"]
    assert supabase.llamadas[0][1] == {"p_operation_id": OP, "p_cuenta_id": CUENTA}
    assert supabase.llamadas[1][1]["correo"] == "ana@prueba.pe"
    assert supabase.llamadas[1][1]["redirigir_a"].endswith("/activar")


def test_si_la_base_rechaza_el_reenvio_no_se_envia_nada(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["personal_invitacion_reenviar"] = ApiError(
        409, "reenvio_reciente", "La invitación se reenvió hace menos de un minuto."
    )
    respuesta = cliente.post(
        f"/api/v1/personal/{CUENTA}/invitacion/reenviar",
        json={"operation_id": OP},
        headers=CABECERAS,
    )
    assert respuesta.status_code == 409
    assert "auth.invitar" not in supabase.nombres_llamados()


def test_si_la_persona_activo_entretanto_se_explica(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["personal_invitacion_reenviar"] = {"cuenta_id": CUENTA, "correo": "a@b.pe"}
    supabase.error_invitar = ApiError(409, "correo_en_uso", "Ya existe una cuenta con ese correo.")
    respuesta = cliente.post(
        f"/api/v1/personal/{CUENTA}/invitacion/reenviar",
        json={"operation_id": OP},
        headers=CABECERAS,
    )
    assert respuesta.status_code == 409
    assert respuesta.json()["error"]["codigo"] == "invitacion_ya_activada"


def test_limite_de_correos_al_reenviar(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["personal_invitacion_reenviar"] = {"cuenta_id": CUENTA, "correo": "a@b.pe"}
    supabase.error_invitar = ApiError(429, "limite_de_correos", "Se alcanzó el límite…")
    respuesta = cliente.post(
        f"/api/v1/personal/{CUENTA}/invitacion/reenviar",
        json={"operation_id": OP},
        headers=CABECERAS,
    )
    assert respuesta.status_code == 429
    # El mensaje habla del reenvío, no de «crear una cuenta».
    assert "reenviar" in respuesta.json()["error"]["mensaje"]


def test_cancelar_exige_motivo_y_reenvia_el_jwt(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["personal_invitacion_cancelar"] = {
        "cuenta_id": CUENTA,
        "estado": "CANCELADA",
    }
    sin_motivo = cliente.post(
        f"/api/v1/personal/{CUENTA}/invitacion/cancelar",
        json={"operation_id": OP},
        headers=CABECERAS,
    )
    assert sin_motivo.status_code == 422
    respuesta = cliente.post(
        f"/api/v1/personal/{CUENTA}/invitacion/cancelar",
        json={"operation_id": OP, "motivo": "Correo mal escrito"},
        headers=CABECERAS,
    )
    assert respuesta.json() == {"cuenta_id": CUENTA, "estado": "CANCELADA"}
    nombre, parametros, _ = supabase.llamadas[0]
    assert nombre == "personal_invitacion_cancelar"
    assert parametros == {
        "p_operation_id": OP,
        "p_cuenta_id": CUENTA,
        "p_motivo": "Correo mal escrito",
    }
    assert supabase.llamadas[0][2] != "service_role"
    assert "auth.eliminar" not in supabase.nombres_llamados()
