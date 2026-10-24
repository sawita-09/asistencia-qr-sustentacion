"""Contrato HTTP del módulo de acceso."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, TOKEN, SupabaseFalso

CUENTA = {
    "id": "11111111-1111-1111-1111-111111111111",
    "tipo": "PERSONAL",
    "nombres": "María",
    "apellidos": "Gómez",
    "correo": "maria@prueba.pe",
    "roles": ["ADMIN"],
    "sesion_vence_en": "2026-10-19T21:00:00+00:00",
}

PERSONAL = {
    "id": "aaaaaaaa-1111-2222-3333-444444444444",
    "nombres": "Ana",
    "apellidos": "Ruiz",
    "correo": "ana@prueba.pe",
    "roles": ["DOCENTE"],
    "estado": "ACTIVA",
    "activacion_pendiente": True,
    "ultimo_ingreso": None,
    "creada_en": "2026-10-19T20:00:00+00:00",
}

INVITACION = {
    "operation_id": "bbbbbbbb-0000-0000-0000-000000000001",
    "correo": "ana@prueba.pe",
    "nombres": "Ana",
    "apellidos": "Ruiz",
    "roles": ["DOCENTE"],
}


def _error(respuesta: Any) -> dict[str, Any]:
    cuerpo: dict[str, Any] = respuesta.json()["error"]
    return cuerpo


# --- Autenticación y formato de errores -------------------------------------------


def test_sin_token_responde_401_con_formato_de_error(cliente: TestClient) -> None:
    respuesta = cliente.get("/api/v1/sesion/yo")

    assert respuesta.status_code == 401
    error = _error(respuesta)
    assert error["codigo"] == "sesion_requerida"
    assert error["request_id"] == respuesta.headers["X-Request-ID"]


def test_token_mal_formado_responde_401(cliente: TestClient) -> None:
    respuesta = cliente.get("/api/v1/sesion/yo", headers={"Authorization": "Bearer abc"})
    assert respuesta.status_code == 401


def test_mi_cuenta_reenvia_el_token(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["mi_cuenta"] = CUENTA

    respuesta = cliente.get("/api/v1/sesion/yo", headers=CABECERAS)

    assert respuesta.status_code == 200
    assert respuesta.json()["roles"] == ["ADMIN"]
    assert supabase.llamadas == [("mi_cuenta", {}, TOKEN)]


def test_mi_cuenta_informa_el_plazo_de_inactividad(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    """N-167: el navegador cierra la sesión con el plazo del servidor (7 días para la familia)."""
    supabase.respuestas["mi_cuenta"] = {
        **CUENTA,
        "tipo": "FAMILIA",
        "roles": [],
        "apoderado": True,
        "inactividad_segundos": 604800,
    }
    respuesta = cliente.get("/api/v1/sesion/yo", headers=CABECERAS)
    assert respuesta.json()["inactividad_segundos"] == 604800
    assert respuesta.json()["apoderado"] is True


def test_error_de_la_base_se_devuelve_tal_cual(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["mi_cuenta"] = ApiError(
        401, "sesion_inactiva", "La sesión venció por inactividad. Inicia sesión nuevamente."
    )

    respuesta = cliente.get("/api/v1/sesion/yo", headers=CABECERAS)

    assert respuesta.status_code == 401
    assert _error(respuesta)["codigo"] == "sesion_inactiva"


def test_cerrar_sesion_responde_204(cliente: TestClient, supabase: SupabaseFalso) -> None:
    respuesta = cliente.post("/api/v1/sesion/cerrar", headers=CABECERAS)
    assert respuesta.status_code == 204
    assert supabase.nombres_llamados() == ["sesion_cerrar"]


# --- Validación de entrada ------------------------------------------------------------


def test_datos_invalidos_no_devuelven_los_valores_recibidos(cliente: TestClient) -> None:
    respuesta = cliente.post(
        "/api/v1/personal",
        headers=CABECERAS,
        json={**INVITACION, "roles": [], "nombres": "<script>"},
    )

    assert respuesta.status_code == 422
    error = _error(respuesta)
    assert error["codigo"] == "datos_invalidos"
    assert {detalle["campo"] for detalle in error["detalles"]} == {"roles"}
    assert "<script>" not in respuesta.text


def test_campos_no_previstos_se_rechazan(cliente: TestClient) -> None:
    respuesta = cliente.post(
        "/api/v1/personal", headers=CABECERAS, json={**INVITACION, "es_admin": True}
    )
    assert respuesta.status_code == 422


def test_listado_limita_el_tamano_de_pagina(cliente: TestClient) -> None:
    respuesta = cliente.get("/api/v1/personal?limite=500", headers=CABECERAS)
    assert respuesta.status_code == 422


# --- Invitación --------------------------------------------------------------------------


RESERVA = {"estado": "RESERVADA", "correo": "ana@prueba.pe", "usuario_id": None}


def test_invitacion_reserva_invita_y_registra_en_orden(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["personal_invitacion_reservar"] = RESERVA
    supabase.respuestas["personal_registrar"] = PERSONAL

    respuesta = cliente.post("/api/v1/personal", headers=CABECERAS, json=INVITACION)

    assert respuesta.status_code == 201
    assert respuesta.json()["correo"] == "ana@prueba.pe"
    assert supabase.nombres_llamados() == [
        "personal_invitacion_reservar",
        "auth.invitar",
        "personal_registrar",
    ]
    reservar = supabase.llamadas[0][1]
    assert reservar["p_operation_id"] == INVITACION["operation_id"]
    assert reservar["p_correo"] == "ana@prueba.pe"
    assert supabase.llamadas[1][1] == {
        "correo": "ana@prueba.pe",
        "redirigir_a": "http://127.0.0.1:5173/activar",
    }
    # El registro solo lleva la clave y el usuario: los datos salen de la reserva.
    assert supabase.llamadas[2][1] == {
        "p_operation_id": INVITACION["operation_id"],
        "p_usuario_id": str(supabase.usuario_invitado),
    }


def test_reintento_de_invitacion_confirmada_no_toca_auth(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["personal_invitacion_reservar"] = {
        "estado": "CONFIRMADA",
        "personal": PERSONAL,
    }

    respuesta = cliente.post("/api/v1/personal", headers=CABECERAS, json=INVITACION)

    assert respuesta.status_code == 201
    assert respuesta.json()["id"] == PERSONAL["id"]
    assert supabase.nombres_llamados() == ["personal_invitacion_reservar"]


def test_reintento_con_usuario_conciliado_no_vuelve_a_invitar(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["personal_invitacion_reservar"] = {
        **RESERVA,
        "usuario_id": "eeeeeeee-0000-0000-0000-000000000001",
    }
    supabase.respuestas["personal_registrar"] = PERSONAL

    respuesta = cliente.post("/api/v1/personal", headers=CABECERAS, json=INVITACION)

    assert respuesta.status_code == 201
    assert supabase.nombres_llamados() == ["personal_invitacion_reservar", "personal_registrar"]
    assert supabase.llamadas[1][1]["p_usuario_id"] == "eeeeeeee-0000-0000-0000-000000000001"


def test_reintento_con_otros_datos_es_conflicto_antes_de_auth(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["personal_invitacion_reservar"] = ApiError(
        409, "operacion_en_conflicto", "El identificador de la operación ya se usó con otros datos."
    )

    respuesta = cliente.post(
        "/api/v1/personal", headers=CABECERAS, json={**INVITACION, "correo": "otra@prueba.pe"}
    )

    assert respuesta.status_code == 409
    assert _error(respuesta)["codigo"] == "operacion_en_conflicto"
    assert supabase.nombres_llamados() == ["personal_invitacion_reservar"]


def test_si_el_registro_falla_se_elimina_solo_el_usuario_recien_creado(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["personal_invitacion_reservar"] = RESERVA
    supabase.respuestas["personal_registrar"] = ApiError(
        409, "cuenta_ya_registrada", "Ese usuario ya tiene una cuenta."
    )

    respuesta = cliente.post("/api/v1/personal", headers=CABECERAS, json=INVITACION)

    assert respuesta.status_code == 409
    assert supabase.eliminados == [supabase.usuario_invitado]


def test_si_el_registro_falla_un_usuario_conciliado_no_se_borra(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["personal_invitacion_reservar"] = {
        **RESERVA,
        "usuario_id": "eeeeeeee-0000-0000-0000-000000000001",
    }
    supabase.respuestas["personal_registrar"] = ApiError(
        503, "servicio_no_disponible", "El servicio de datos no responde."
    )

    respuesta = cliente.post("/api/v1/personal", headers=CABECERAS, json=INVITACION)

    assert respuesta.status_code == 503
    assert supabase.eliminados == []


def test_si_la_reserva_falla_no_se_invita(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["personal_invitacion_reservar"] = ApiError(
        403, "permiso_denegado", "No tienes permiso para realizar esta operación."
    )

    respuesta = cliente.post("/api/v1/personal", headers=CABECERAS, json=INVITACION)

    assert respuesta.status_code == 403
    assert "auth.invitar" not in supabase.nombres_llamados()


def test_sin_clave_secreta_valida_no_se_reserva_ni_se_invita(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.error_configuracion = ApiError(
        503, "configuracion_incompleta", "El servidor no está configurado para crear cuentas."
    )

    respuesta = cliente.post("/api/v1/personal", headers=CABECERAS, json=INVITACION)

    assert respuesta.status_code == 503
    assert respuesta.json()["error"]["codigo"] == "configuracion_incompleta"
    assert supabase.nombres_llamados() == []


# --- Cambios sobre el personal y operaciones -----------------------------------------------


def test_cambio_de_estado_envia_motivo_y_operacion(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["personal_cambiar_estado"] = {**PERSONAL, "estado": "INACTIVA"}

    respuesta = cliente.patch(
        f"/api/v1/personal/{PERSONAL['id']}/estado",
        headers=CABECERAS,
        json={
            "operation_id": "cccccccc-0000-0000-0000-000000000001",
            "estado": "INACTIVA",
            "motivo": "  Dejó la institución  ",
        },
    )

    assert respuesta.status_code == 200
    _, parametros, _ = supabase.llamadas[0]
    assert parametros["p_motivo"] == "Dejó la institución"
    assert parametros["p_cuenta_id"] == PERSONAL["id"]


def test_corregir_datos_exige_motivo(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["personal_actualizar_datos"] = PERSONAL
    cuerpo = {
        "operation_id": "cccccccc-0000-0000-0000-000000000002",
        "nombres": "Ana",
        "apellidos": "Ruiz Díaz",
    }

    sin_motivo = cliente.patch(f"/api/v1/personal/{PERSONAL['id']}", headers=CABECERAS, json=cuerpo)
    assert sin_motivo.status_code == 422
    assert {d["campo"] for d in _error(sin_motivo)["detalles"]} == {"motivo"}

    con_motivo = cliente.patch(
        f"/api/v1/personal/{PERSONAL['id']}",
        headers=CABECERAS,
        json={**cuerpo, "motivo": "Apellido mal escrito en la invitación"},
    )
    assert con_motivo.status_code == 200
    _, parametros, _ = supabase.llamadas[0]
    assert parametros["p_motivo"] == "Apellido mal escrito en la invitación"


def test_operacion_no_confirmada(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["operacion_resultado"] = None

    respuesta = cliente.get(
        "/api/v1/operaciones/dddddddd-0000-0000-0000-000000000001", headers=CABECERAS
    )

    assert respuesta.json() == {"confirmada": False, "resultado": None}
