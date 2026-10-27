"""Contrato HTTP de la asistencia."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

OP = "99999999-0000-0000-0000-000000000701"
E1 = "11111111-0000-0000-0000-000000000001"
AULA = "44444444-0000-0000-0000-000000000001"

HECHO = {
    "id": "55555555-0000-0000-0000-000000000001",
    "tipo": "INGRESO",
    "origen": "QR",
    "fecha": "2026-10-20",
    "hora_observada": "07:31:12",
    "registrada_en": "2026-10-20T12:31:12+00:00",
    "clasificacion": "TARDANZA",
    "motivo_codigo": None,
    "nota": None,
    "motivo": None,
    "aula_id": AULA,
    "aula": "1.º A",
}

RESULTADO = {
    "resultado": "CONFIRMADO",
    "fecha": "2026-10-20",
    "estudiante": {"id": E1, "codigo": "EST-000001", "apellidos": "Quispe", "nombres": "Ana"},
    "hecho": HECHO,
    "estado": {"resultado_base": "TARDANZA", "origen": "QR", "clasificacion_final": "TARDANZA"},
}


def _error(respuesta: Any) -> dict[str, Any]:
    cuerpo: dict[str, Any] = respuesta.json()["error"]
    return cuerpo


def test_ingreso_qr_reenvia_token_y_devuelve_el_resultado(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["asistencia_ingreso_qr"] = RESULTADO

    respuesta = cliente.post(
        "/api/v1/asistencia/ingresos/qr",
        headers=CABECERAS,
        json={"operation_id": OP, "token": " abc123 "},
    )

    assert respuesta.status_code == 201
    assert respuesta.json()["resultado"] == "CONFIRMADO"
    assert respuesta.json()["hecho"]["clasificacion"] == "TARDANZA"
    assert supabase.llamadas[0][1] == {"p_operation_id": OP, "p_token": "abc123"}


def test_ingreso_qr_transmite_advertencia_y_presencia_sin_hecho(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["asistencia_ingreso_qr"] = {
        **RESULTADO,
        "advertencia": "REEMPLAZA_AUSENTE_MANUAL",
    }
    con_advertencia = cliente.post(
        "/api/v1/asistencia/ingresos/qr",
        headers=CABECERAS,
        json={"operation_id": OP, "token": "X" * 25},
    )
    assert con_advertencia.json()["advertencia"] == "REEMPLAZA_AUSENTE_MANUAL"

    # Presencia fijada por regularización: «ya registrado manualmente» sin hecho.
    supabase.respuestas["asistencia_ingreso_qr"] = {
        **RESULTADO,
        "resultado": "YA_REGISTRADO_MANUALMENTE",
        "hecho": None,
    }
    sin_hecho = cliente.post(
        "/api/v1/asistencia/ingresos/qr",
        headers=CABECERAS,
        json={"operation_id": OP, "token": "X" * 25},
    )
    assert sin_hecho.status_code == 201
    assert sin_hecho.json()["hecho"] is None
    assert sin_hecho.json()["advertencia"] is None


def test_rechazos_de_negocio_llegan_con_su_codigo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["asistencia_ingreso_qr"] = ApiError(
        409, "fuera_de_ventana", "El ingreso por QR solo se registra entre las 07:15 y las 07:45."
    )
    respuesta = cliente.post(
        "/api/v1/asistencia/ingresos/qr",
        headers=CABECERAS,
        json={"operation_id": OP, "token": "X" * 25},
    )
    assert respuesta.status_code == 409
    assert _error(respuesta)["codigo"] == "fuera_de_ventana"


def test_ingreso_manual_exige_clasificacion_y_reenvia_hora_y_motivo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["asistencia_ingreso_manual"] = {
        **RESULTADO,
        "hecho": {**HECHO, "origen": "MANUAL", "clasificacion": "PUNTUAL", "hora_observada": None},
    }

    sin_clasificacion = cliente.post(
        "/api/v1/asistencia/ingresos/manual",
        headers=CABECERAS,
        json={"operation_id": OP, "estudiante_id": E1},
    )
    assert sin_clasificacion.status_code == 422
    assert {d["campo"] for d in _error(sin_clasificacion)["detalles"]} == {"clasificacion"}

    con = cliente.post(
        "/api/v1/asistencia/ingresos/manual",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "estudiante_id": E1,
            "clasificacion": "PUNTUAL",
            "hora_observada": "07:20",
            "motivo_codigo": "OLVIDO_CARNET",
            "nota": " Vino sin carnet ",
        },
    )
    assert con.status_code == 201
    assert supabase.llamadas[0][1] == {
        "p_operation_id": OP,
        "p_estudiante_id": E1,
        "p_fecha": None,
        "p_clasificacion": "PUNTUAL",
        "p_hora_observada": "07:20:00",
        "p_motivo_codigo": "OLVIDO_CARNET",
        "p_nota": "Vino sin carnet",
    }


def test_salidas_qr_y_manual(cliente: TestClient, supabase: SupabaseFalso) -> None:
    salida = {
        **RESULTADO,
        "hecho": {**HECHO, "tipo": "SALIDA_MANUAL", "clasificacion": None, "motivo": "Cita"},
    }
    supabase.respuestas["asistencia_salida_qr"] = salida
    supabase.respuestas["asistencia_salida_manual"] = salida

    qr = cliente.post(
        "/api/v1/asistencia/salidas/qr",
        headers=CABECERAS,
        json={"operation_id": OP, "token": "T" * 25},
    )
    assert qr.status_code == 201

    manual = cliente.post(
        "/api/v1/asistencia/salidas/manual",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "estudiante_id": E1,
            "fecha": "2026-10-20",
            "motivo": "Cita médica",
        },
    )
    assert manual.status_code == 201
    assert supabase.llamadas[1][1]["p_fecha"] == "2026-10-20"
    assert supabase.llamadas[1][1]["p_motivo"] == "Cita médica"


def test_cierre_vista_previa_y_ejecucion(cliente: TestClient, supabase: SupabaseFalso) -> None:
    cierre = {
        "fecha": "2026-10-20",
        "alcance": "GRADO",
        "aulas": [
            {
                "aula_id": AULA,
                "aula": "1.º A",
                "estado": "LISTA",
                "con_ingreso": 20,
                "sin_ingreso": 3,
                "cierre": None,
            }
        ],
    }
    supabase.respuestas["cierre_diario_vista_previa"] = cierre
    supabase.respuestas["cierre_diario_ejecutar"] = {
        **cierre,
        "aulas": [{**cierre["aulas"][0], "estado": "CERRADA", "cierre": {"id": "x", "faltas": 3}}],
    }

    vista = cliente.get(
        "/api/v1/asistencia/cierres/vista-previa?alcance=GRADO&fecha=2026-10-20&grado=1",
        headers=CABECERAS,
    )
    assert vista.status_code == 200
    assert supabase.llamadas[0][1] == {
        "p_alcance": "GRADO",
        "p_fecha": "2026-10-20",
        "p_aula_id": None,
        "p_grado": 1,
    }

    ejecucion = cliente.post(
        "/api/v1/asistencia/cierres",
        headers=CABECERAS,
        json={"operation_id": OP, "alcance": "GRADO", "fecha": "2026-10-20", "grado": 1},
    )
    assert ejecucion.status_code == 201
    assert ejecucion.json()["aulas"][0]["estado"] == "CERRADA"

    invalido = cliente.get(
        "/api/v1/asistencia/cierres/vista-previa?alcance=TODO&fecha=2026-10-20", headers=CABECERAS
    )
    assert invalido.status_code == 422


def test_cierre_por_lista_de_aulas(cliente: TestClient, supabase: SupabaseFalso) -> None:
    """N-185: las aulas marcadas con casillas, cada una con su informe."""
    otra = "44444444-0000-0000-0000-000000000002"
    supabase.respuestas["cierre_diario_ejecutar_aulas"] = {
        "fecha": "2026-10-20",
        "aulas": [
            {
                "aula_id": AULA,
                "aula": "1.º A",
                "estado": "CERRADA",
                "con_ingreso": 20,
                "sin_ingreso": 3,
                "cierre": None,
            },
            {
                "aula_id": otra,
                "aula": "1.º B",
                "estado": "YA_CERRADA",
                "con_ingreso": 1,
                "sin_ingreso": 0,
                "cierre": None,
            },
        ],
    }
    ejecucion = cliente.post(
        "/api/v1/asistencia/cierres/aulas",
        headers=CABECERAS,
        json={"operation_id": OP, "fecha": "2026-10-20", "aula_ids": [AULA, otra]},
    )
    assert ejecucion.status_code == 201
    assert [a["estado"] for a in ejecucion.json()["aulas"]] == ["CERRADA", "YA_CERRADA"]
    assert supabase.llamadas[0][:2] == (
        "cierre_diario_ejecutar_aulas",
        {"p_operation_id": OP, "p_fecha": "2026-10-20", "p_aula_ids": [AULA, otra]},
    )

    for cuerpo in (
        {"operation_id": OP, "fecha": "2026-10-20", "aula_ids": []},
        {
            "operation_id": OP,
            "fecha": "2026-10-20",
            "aula_ids": [f"44444444-0000-0000-0000-{n:012d}" for n in range(61)],
        },
        {"operation_id": OP, "fecha": "2026-10-20", "aula_ids": ["no-es-uuid"]},
    ):
        assert (
            cliente.post(
                "/api/v1/asistencia/cierres/aulas", headers=CABECERAS, json=cuerpo
            ).status_code
            == 422
        )
    assert len(supabase.llamadas) == 1


def test_pendientes_relacion_y_motivos(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["cierres_pendientes"] = {
        "fecha": "2026-10-20",
        "aulas": [{"aula_id": AULA, "aula": "1.º A", "sin_ingreso": 3}],
    }
    supabase.respuestas["relacion_diaria"] = {
        "fecha": "2026-10-20",
        "generado_en": "2026-10-20T15:00:00+00:00",
        "aulas": [
            {
                "aula_id": AULA,
                "aula": "1.º A",
                "grado": 1,
                "seccion": "A",
                "lectivo": True,
                "cerrada": False,
            }
        ],
        "filas": [
            {
                "estudiante_id": E1,
                "codigo": "EST-000001",
                "apellidos": "Quispe",
                "nombres": "Ana",
                "documento": {"tipo": "DNI", "numero": "70000001"},
                "aula_id": AULA,
                "aula": "1.º A",
                "grado": 1,
                "seccion": "A",
                "estado": "SIN_INGRESO",
                "origen": None,
                "ingreso": None,
                "salida": None,
            }
        ],
    }
    supabase.respuestas["motivos_registro_manual"] = [{"codigo": "OTRO", "nombre": "Otro"}]

    pendientes = cliente.get("/api/v1/asistencia/cierres/pendientes", headers=CABECERAS)
    assert pendientes.status_code == 200
    assert pendientes.json()["aulas"][0]["sin_ingreso"] == 3

    relacion = cliente.get(
        f"/api/v1/asistencia/relacion?fecha=2026-10-20&aula_id={AULA}", headers=CABECERAS
    )
    assert relacion.status_code == 200
    assert relacion.json()["filas"][0]["estado"] == "SIN_INGRESO"
    assert supabase.llamadas[1][1] == {"p_fecha": "2026-10-20", "p_aula_id": AULA, "p_grado": None}

    motivos = cliente.get("/api/v1/asistencia/motivos", headers=CABECERAS)
    assert motivos.json() == [{"codigo": "OTRO", "nombre": "Otro"}]

    sin_fecha = cliente.get("/api/v1/asistencia/relacion", headers=CABECERAS)
    assert sin_fecha.status_code == 422


def test_rechazo_por_suspension_llega_como_resultado_sin_hecho(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["asistencia_ingreso_qr"] = {
        **RESULTADO,
        "resultado": "RECHAZADO",
        "hecho": None,
        "estado": None,
        "rechazo": {"codigo": "suspension_activa", "mensaje": "Estudiante con suspensión activa"},
    }
    respuesta = cliente.post(
        "/api/v1/asistencia/ingresos/qr",
        headers=CABECERAS,
        json={"operation_id": OP, "token": "X" * 25},
    )
    assert respuesta.status_code == 201
    assert respuesta.json()["resultado"] == "RECHAZADO"
    assert respuesta.json()["rechazo"]["codigo"] == "suspension_activa"


def test_deshacer_cierre_exige_motivo_y_reenvia(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["cierre_diario_deshacer"] = {
        "aula_id": AULA,
        "aula": "1.º A",
        "estado": "LISTA",
        "con_ingreso": 20,
        "sin_ingreso": 3,
        "cierre": None,
        "revertidos": 3,
    }
    sin_motivo = cliente.post(
        "/api/v1/asistencia/cierres/deshacer",
        headers=CABECERAS,
        json={"operation_id": OP, "aula_id": AULA, "fecha": "2026-10-20"},
    )
    assert sin_motivo.status_code == 422

    respuesta = cliente.post(
        "/api/v1/asistencia/cierres/deshacer",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "aula_id": AULA,
            "fecha": "2026-10-20",
            "motivo": "Se cerró antes de tiempo",
        },
    )
    assert respuesta.status_code == 200
    assert respuesta.json()["revertidos"] == 3
    assert supabase.llamadas[0][1] == {
        "p_operation_id": OP,
        "p_aula_id": AULA,
        "p_fecha": "2026-10-20",
        "p_motivo": "Se cerró antes de tiempo",
    }
