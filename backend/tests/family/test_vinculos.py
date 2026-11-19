"""Contrato HTTP de la bandeja de vínculos (F11b). Las reglas se prueban con pgTAP."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

OP = "99999999-0000-0000-0000-000000000b01"
AULA_ID = "44444444-0000-0000-0000-000000000001"
VIN = "77777777-0000-0000-0000-000000000001"
EST = "33333333-0000-0000-0000-000000000001"
APO = "aaaaaaaa-0000-0000-0000-000000000001"

VINCULO: dict[str, Any] = {
    "id": VIN,
    "estado": "APROBADO",
    "parentesco": "MADRE",
    "parentesco_otro": None,
    "grado": 1,
    "seccion": "A",
    "identificado_con": "DNI",
    "solicitado_en": "2026-10-20T15:00:00+00:00",
    "resuelto_en": "2026-10-23T15:00:00+00:00",
    "resuelto_por": "Auxiliar Uno",
    "motivo": None,
    "aprobado_en": "2026-10-23T15:00:00+00:00",
    "aprobado_por": "Auxiliar Uno",
    "verificacion": "LLAMADA",
    "verificacion_otro": None,
    "apoderado": {"id": APO, "nombre": "Rosa Prueba"},
    "estudiante": {"id": EST, "codigo": "EST-000001", "apellidos": "Quispe", "nombres": "Ana"},
}


def test_bandeja_por_estado_y_busqueda(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["vinculos_listar"] = {
        "total": 1,
        "pendientes": 3,
        "conteos": {
            "pendientes": 3,
            "aprobados": 10,
            "rechazados": 1,
            "revocados": 0,
            "retirados": 2,
        },
        "filas": [
            {
                "id": VIN,
                "estado": "PENDIENTE",
                "parentesco": "MADRE",
                "parentesco_otro": None,
                "grado": 1,
                "seccion": "A",
                "solicitado_en": "2026-10-13T15:00:00+00:00",
                "resuelto_en": None,
                "dias_habiles_espera": 8,
                "solicitante": "Rosa Prueba",
                "estudiante": {"codigo": "EST-000001", "apellidos": "Quispe", "nombres": "Ana"},
                "propia": False,
                "posible_duplicado": True,
            }
        ],
    }
    respuesta = cliente.get("/api/v1/vinculos?buscar=quispe", headers=CABECERAS)
    todos = cliente.get("/api/v1/vinculos?estado=TODOS", headers=CABECERAS)
    invalido = cliente.get("/api/v1/vinculos?estado=OTRO", headers=CABECERAS)
    assert respuesta.json()["filas"][0]["dias_habiles_espera"] == 8
    # N-220: la marca de posible duplicado llega a la bandeja.
    assert respuesta.json()["filas"][0]["posible_duplicado"] is True
    assert respuesta.json()["conteos"]["aprobados"] == 10
    assert supabase.llamadas[0][1] == {
        "p_estado": "PENDIENTE",
        "p_busqueda": "quispe",
        "p_limite": 50,
        "p_desplazamiento": 0,
        "p_aula_id": None,
    }
    assert todos.status_code == 200
    assert supabase.llamadas[1][1]["p_estado"] is None
    assert invalido.status_code == 422

    # N-182: por el aula con la que coincidió la solicitud.
    por_aula = cliente.get(f"/api/v1/vinculos?aula_id={AULA_ID}", headers=CABECERAS)
    assert por_aula.status_code == 200
    assert supabase.llamadas[-1][1]["p_aula_id"] == AULA_ID
    assert cliente.get("/api/v1/vinculos?aula_id=no-es-uuid", headers=CABECERAS).status_code == 422


def test_aprobar_exige_la_verificacion(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["vinculo_aprobar"] = VINCULO
    sin_verificar = cliente.post(
        f"/api/v1/vinculos/{VIN}/aprobar", headers=CABECERAS, json={"operation_id": OP}
    )
    otra = cliente.post(
        f"/api/v1/vinculos/{VIN}/aprobar",
        headers=CABECERAS,
        json={"operation_id": OP, "verificacion": "CORAZONADA"},
    )
    respuesta = cliente.post(
        f"/api/v1/vinculos/{VIN}/aprobar",
        headers=CABECERAS,
        json={"operation_id": OP, "verificacion": "LLAMADA"},
    )
    assert [sin_verificar.status_code, otra.status_code, respuesta.status_code] == [422, 422, 200]
    assert supabase.llamadas == [
        (
            "vinculo_aprobar",
            {
                "p_operation_id": OP,
                "p_vinculo_id": VIN,
                "p_verificacion": "LLAMADA",
                "p_verificacion_otro": None,
                "p_autorizacion_escrita": False,
            },
            supabase.llamadas[0][2],
        )
    ]


def test_aprobar_reenvia_la_autorizacion_escrita(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    """N-223: la constancia de la autorización llega a la RPC y vuelve en la respuesta."""
    supabase.respuestas["vinculo_aprobar"] = {
        **VINCULO,
        "parentesco": "TIO",
        "autorizacion_escrita": True,
        "requiere_autorizacion": True,
    }
    respuesta = cliente.post(
        f"/api/v1/vinculos/{VIN}/aprobar",
        headers=CABECERAS,
        json={"operation_id": OP, "verificacion": "PRESENCIAL", "autorizacion_escrita": True},
    )
    assert respuesta.status_code == 200
    assert supabase.llamadas[0][1]["p_autorizacion_escrita"] is True
    assert respuesta.json()["autorizacion_escrita"] is True
    assert respuesta.json()["requiere_autorizacion"] is True


def test_rechazar_y_revocar_con_motivo(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["vinculo_rechazar"] = {
        **VINCULO,
        "estado": "RECHAZADO",
        "motivo": "No coincide",
    }
    supabase.respuestas["vinculo_revocar"] = {**VINCULO, "estado": "REVOCADO", "motivo": "Ya no es"}
    sin_motivo = cliente.post(
        f"/api/v1/vinculos/{VIN}/rechazar",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": " "},
    )
    rechazo = cliente.post(
        f"/api/v1/vinculos/{VIN}/rechazar",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "No coincide"},
    )
    revocacion = cliente.post(
        f"/api/v1/vinculos/{VIN}/revocar",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "Ya no es"},
    )
    assert sin_motivo.status_code == 422
    assert rechazo.json()["estado"] == "RECHAZADO"
    assert revocacion.json()["estado"] == "REVOCADO"
    assert supabase.nombres_llamados() == ["vinculo_rechazar", "vinculo_revocar"]


def test_ya_resuelta_y_autoaprobacion_se_propagan(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    datos = {"operation_id": OP, "verificacion": "PRESENCIAL"}
    supabase.respuestas["vinculo_aprobar"] = ApiError(
        409, "vinculo_ya_resuelto", "Esta solicitud ya fue resuelta."
    )
    resuelta = cliente.post(f"/api/v1/vinculos/{VIN}/aprobar", headers=CABECERAS, json=datos)
    supabase.respuestas["vinculo_aprobar"] = ApiError(
        403, "autoaprobacion", "Es tu propia solicitud: debe resolverla otra persona."
    )
    propia = cliente.post(f"/api/v1/vinculos/{VIN}/aprobar", headers=CABECERAS, json=datos)
    assert (resuelta.status_code, resuelta.json()["error"]["codigo"]) == (
        409,
        "vinculo_ya_resuelto",
    )
    assert (propia.status_code, propia.json()["error"]["codigo"]) == (403, "autoaprobacion")


def test_detalle_contador_ficha_y_retiro(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["vinculo_detalle"] = {
        **VINCULO,
        "estado": "PENDIENTE",
        "propia": False,
        "acciones": {"aprobar": True, "rechazar": True, "revocar": False},
        "solicitante": {
            "nombres": "Rosa",
            "apellidos": "Prueba",
            "correo": "rosa@familia.pe",
            "correo_confirmado": True,
            "tipo_documento": "DNI",
            "numero_documento": "41234567",
            "telefono": "987654321",
            "es_personal": False,
        },
        "estudiante_detalle": {
            "fecha_nacimiento": "2012-05-01",
            "documento": {"tipo": "DNI", "numero": "70000001"},
            "aula_actual": "1.º A",
            "cambio_de_aula": False,
        },
        "otros_apoderados": [],
        "otras_solicitudes": [],
        "antecedentes": [{"estado": "RECHAZADO", "resuelto_en": None, "motivo": "No coincide"}],
        "posible_duplicado": {
            "id": "77777777-0000-0000-0000-000000000002",
            "estado": "APROBADO",
            "solicitado_en": "2026-10-12T15:00:00+00:00",
        },
    }
    supabase.respuestas["vinculos_contador"] = {"pendientes": 2}
    supabase.respuestas["estudiante_apoderados"] = [
        {
            "id": VIN,
            "estado": "APROBADO",
            "parentesco": "MADRE",
            "parentesco_otro": None,
            "nombre": "Rosa Prueba",
            "telefono": "987654321",
            "solicitado_en": "2026-10-20T15:00:00+00:00",
            "aprobado_en": "2026-10-23T15:00:00+00:00",
            "puede_revocar": True,
        }
    ]
    supabase.respuestas["familia_retirar_vinculo"] = {"id": VIN, "estado": "RETIRADO"}
    detalle = cliente.get(f"/api/v1/vinculos/{VIN}", headers=CABECERAS)
    assert detalle.json()["solicitante"]["telefono"] == "987654321"
    # N-220: el detalle dice cuál es la otra solicitud y en qué estado está.
    assert detalle.json()["posible_duplicado"] == {
        "id": "77777777-0000-0000-0000-000000000002",
        "estado": "APROBADO",
        "solicitado_en": "2026-10-12T15:00:00Z",
    }
    assert cliente.get("/api/v1/vinculos/contador", headers=CABECERAS).json() == {"pendientes": 2}
    ficha = cliente.get(f"/api/v1/vinculos/estudiante/{EST}", headers=CABECERAS)
    assert ficha.json()[0]["puede_revocar"] is True
    retiro = cliente.post(
        f"/api/v1/familia/vinculos/{VIN}/retirar", headers=CABECERAS, json={"operation_id": OP}
    )
    assert retiro.json() == {"id": VIN, "estado": "RETIRADO"}
    assert supabase.llamadas[-1][1] == {"p_operation_id": OP, "p_vinculo_id": VIN}


MIS_DATOS: dict[str, Any] = {
    "nombres": "Rosa",
    "apellidos": "Prueba",
    "correo": "rosa@familia.pe",
    "correo_pendiente": None,
    "correo_editable": True,
    "tipo_documento": "DNI",
    "numero_documento": "41234567",
    "telefono": "923456789",
    "actualizado_en": "2026-11-11T21:00:00+00:00",
}


def test_el_apoderado_ve_sus_datos_y_cambia_su_celular(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["familia_mis_datos"] = MIS_DATOS
    supabase.respuestas["familia_telefono_cambiar"] = MIS_DATOS

    datos = cliente.get("/api/v1/familia/mis-datos", headers=CABECERAS)
    assert datos.status_code == 200
    assert datos.json()["correo_editable"] is True

    cambio = cliente.post(
        "/api/v1/familia/mis-datos/telefono",
        headers=CABECERAS,
        json={"operation_id": OP, "telefono": "923 456 789"},
    )
    assert cambio.status_code == 200
    assert supabase.llamadas[-1][1] == {"p_operation_id": OP, "p_telefono": "923 456 789"}
    # El nombre y el documento no se cambian por aquí (N-213).
    extra = cliente.post(
        "/api/v1/familia/mis-datos/telefono",
        headers=CABECERAS,
        json={"operation_id": OP, "telefono": "923456789", "numero_documento": "1"},
    )
    assert extra.status_code == 422


def test_la_institucion_corrige_nombre_y_documento_con_motivo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["apoderado_datos_corregir"] = {**MIS_DATOS, "vinculo_id": VIN}
    cuerpo = {
        "operation_id": OP,
        "nombres": "Rosa María",
        "apellidos": "Prueba Díaz",
        "tipo_documento": "DNI",
        "numero_documento": "41234568",
        "motivo": "A pedido de la madre",
    }

    respuesta = cliente.post(
        f"/api/v1/vinculos/{VIN}/corregir-apoderado", headers=CABECERAS, json=cuerpo
    )

    assert respuesta.status_code == 200
    nombre, parametros, _ = supabase.llamadas[0]
    assert nombre == "apoderado_datos_corregir"
    assert parametros["p_vinculo_id"] == VIN
    assert parametros["p_motivo"] == "A pedido de la madre"
    sin_motivo = cliente.post(
        f"/api/v1/vinculos/{VIN}/corregir-apoderado",
        headers=CABECERAS,
        json={**cuerpo, "motivo": ""},
    )
    assert sin_motivo.status_code == 422
