"""Contrato HTTP de las correcciones de asistencia."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

OP = "99999999-0000-0000-0000-000000000801"
E1 = "11111111-0000-0000-0000-000000000001"
AULA = "44444444-0000-0000-0000-000000000001"
HECHO_ID = "55555555-0000-0000-0000-000000000001"
JUST_ID = "66666666-0000-0000-0000-000000000001"

JUSTIFICACION = {
    "id": JUST_ID,
    "estudiante_id": E1,
    "alcance": "FALTA",
    "referencia": "Descanso médico 123",
    "estado": "ACTIVA",
    "creada_en": "2026-10-20T15:00:00+00:00",
    "creada_por": "Nombre Apellido",
    "anulada_en": None,
    "motivo_anulacion": None,
    "fechas": ["2026-10-20", "2026-10-22"],
}

DIA = {
    "fecha": "2026-10-20",
    "estudiante": {"id": E1, "codigo": "EST-000001"},
    "lectivo": True,
    "con_asignacion": True,
    "cerrado": True,
    "estado": {
        "resultado_base": "FALTA",
        "origen": "CIERRE",
        "clasificacion_final": "JUSTIFICADA",
        "hecho_id": None,
        "cierre_id": "77777777-0000-0000-0000-000000000001",
        "regularizacion_id": None,
        "justificacion_id": JUST_ID,
    },
    "hechos": [
        {
            "id": HECHO_ID,
            "tipo": "INGRESO",
            "origen": "MANUAL",
            "fecha": "2026-10-20",
            "hora_observada": None,
            "registrada_en": "2026-10-20T12:31:12+00:00",
            "clasificacion": "PUNTUAL",
            "motivo_codigo": None,
            "nota": None,
            "motivo": None,
            "aula_id": AULA,
            "aula": "1.º A",
            "anulado_en": "2026-10-20T16:00:00+00:00",
            "motivo_anulacion": "Se registró al hermano",
            "relacionado_id": None,
        }
    ],
    "regularizaciones": [],
    "justificaciones": [JUSTIFICACION],
}


def _error(respuesta: Any) -> dict[str, Any]:
    cuerpo: dict[str, Any] = respuesta.json()["error"]
    return cuerpo


def test_registrar_justificacion_envia_fechas_como_texto_e_informa_omitidas(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["justificacion_registrar"] = {
        "justificacion": JUSTIFICACION,
        "omitidas": [{"fecha": "2026-10-24", "razon": "NO_LECTIVO"}],
    }

    respuesta = cliente.post(
        "/api/v1/asistencia/justificaciones",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "estudiante_id": E1,
            "fechas": ["2026-10-20", "2026-10-22", "2026-10-24"],
            "alcance": "FALTA",
            "referencia": "  Descanso médico 123 ",
        },
    )

    assert respuesta.status_code == 201
    assert respuesta.json()["omitidas"][0]["razon"] == "NO_LECTIVO"
    assert supabase.llamadas[0][1] == {
        "p_operation_id": OP,
        "p_estudiante_id": E1,
        "p_fechas": ["2026-10-20", "2026-10-22", "2026-10-24"],
        "p_alcance": "FALTA",
        "p_referencia": "Descanso médico 123",
    }


def test_justificacion_valida_forma_antes_de_llamar(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = cliente.post(
        "/api/v1/asistencia/justificaciones",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "estudiante_id": E1,
            "fechas": [],
            "alcance": "TODO",
            "referencia": "x",
        },
    )
    assert respuesta.status_code == 422
    assert {d["campo"] for d in _error(respuesta)["detalles"]} == {
        "fechas",
        "alcance",
        "referencia",
    }
    assert supabase.llamadas == []


def test_listar_y_anular_justificaciones(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["justificaciones_del_estudiante"] = [JUSTIFICACION]
    supabase.respuestas["justificacion_anular"] = {
        "justificacion": {
            **JUSTIFICACION,
            "estado": "ANULADA",
            "anulada_en": "2026-10-20T16:00:00+00:00",
            "motivo_anulacion": "Registrada por error",
        }
    }

    lista = cliente.get(f"/api/v1/asistencia/justificaciones?estudiante_id={E1}", headers=CABECERAS)
    assert lista.status_code == 200
    assert lista.json()[0]["fechas"] == ["2026-10-20", "2026-10-22"]

    sin_motivo = cliente.post(
        f"/api/v1/asistencia/justificaciones/{JUST_ID}/anular",
        headers=CABECERAS,
        json={"operation_id": OP},
    )
    assert sin_motivo.status_code == 422

    anulada = cliente.post(
        f"/api/v1/asistencia/justificaciones/{JUST_ID}/anular",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "Registrada por error"},
    )
    assert anulada.status_code == 200
    assert anulada.json()["justificacion"]["estado"] == "ANULADA"
    assert supabase.llamadas[-1][1] == {
        "p_operation_id": OP,
        "p_justificacion_id": JUST_ID,
        "p_motivo": "Registrada por error",
    }


def test_regularizar_exige_motivo_y_fundamento(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["asistencia_regularizar"] = DIA

    incompleta = cliente.post(
        "/api/v1/asistencia/regularizaciones",
        headers=CABECERAS,
        json={"operation_id": OP, "estudiante_id": E1, "fecha": "2026-10-20", "clasificacion": "J"},
    )
    assert incompleta.status_code == 422
    assert {d["campo"] for d in _error(incompleta)["detalles"]} == {
        "clasificacion",
        "motivo",
        "fundamento",
    }

    respuesta = cliente.post(
        "/api/v1/asistencia/regularizaciones",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "estudiante_id": E1,
            "fecha": "2026-10-20",
            "clasificacion": "JUSTIFICADA",
            "motivo": "Certificado",
            "fundamento": "Oficio de dirección",
        },
    )
    assert respuesta.status_code == 201
    assert respuesta.json()["estado"]["clasificacion_final"] == "JUSTIFICADA"
    assert supabase.llamadas[0][1]["p_clasificacion"] == "JUSTIFICADA"
    assert supabase.llamadas[0][1]["p_fundamento"] == "Oficio de dirección"


def test_rechazo_de_regularizacion_llega_con_su_codigo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["asistencia_regularizar"] = ApiError(
        409, "ingreso_registrado", "El estudiante tiene un ingreso registrado ese día."
    )
    respuesta = cliente.post(
        "/api/v1/asistencia/regularizaciones",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "estudiante_id": E1,
            "fecha": "2026-10-20",
            "clasificacion": "FALTA",
            "motivo": "No vino",
            "fundamento": "Lista de clase",
        },
    )
    assert respuesta.status_code == 409
    assert _error(respuesta)["codigo"] == "ingreso_registrado"


def test_presencia_y_anulacion_de_ingreso(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["asistencia_confirmar_presencia"] = DIA
    supabase.respuestas["asistencia_anular_ingreso"] = {
        **DIA,
        "anulado": {"id": HECHO_ID, "dependientes": []},
    }

    presencia = cliente.post(
        "/api/v1/asistencia/presencias",
        headers=CABECERAS,
        json={"operation_id": OP, "estudiante_id": E1, "nota": " Lo vi en el patio "},
    )
    assert presencia.status_code == 201
    assert supabase.llamadas[0][1] == {
        "p_operation_id": OP,
        "p_estudiante_id": E1,
        "p_fecha": None,
        "p_nota": "Lo vi en el patio",
    }

    anulacion = cliente.post(
        f"/api/v1/asistencia/ingresos/{HECHO_ID}/anular",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "Se registró al hermano"},
    )
    assert anulacion.status_code == 200
    assert anulacion.json()["anulado"]["id"] == HECHO_ID
    assert anulacion.json()["hechos"][0]["anulado_en"] is not None
    assert supabase.llamadas[1][1]["p_hecho_id"] == HECHO_ID


def test_detalle_del_dia(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["asistencia_dia_estudiante"] = {**DIA, "estado": None}

    respuesta = cliente.get(
        f"/api/v1/asistencia/dia?estudiante_id={E1}&fecha=2026-10-20", headers=CABECERAS
    )
    assert respuesta.status_code == 200
    assert respuesta.json()["estado"] is None
    assert supabase.llamadas[0][1] == {"p_estudiante_id": E1, "p_fecha": "2026-10-20"}

    sin_fecha = cliente.get(f"/api/v1/asistencia/dia?estudiante_id={E1}", headers=CABECERAS)
    assert sin_fecha.status_code == 422


SUS_ID = "88888888-0000-0000-0000-000000000001"
SUSPENSION = {
    "id": SUS_ID,
    "estudiante_id": E1,
    "desde": "2026-10-20",
    "hasta": "2026-10-24",
    "hasta_efectivo": "2026-10-24",
    "referencia": "Resolución 12-2026",
    "motivo": "Falta grave",
    "creada_en": "2026-10-20T15:00:00+00:00",
    "creada_por": "Nombre Apellido",
    "levantada_desde": None,
    "levantada_en": None,
    "motivo_levantamiento": None,
    "excepciones": [],
}


def test_registrar_y_listar_suspensiones(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["suspension_registrar"] = {
        "suspension": SUSPENSION,
        "caso_revision_id": "99999999-0000-0000-0000-000000000009",
    }
    supabase.respuestas["suspensiones_del_estudiante"] = [SUSPENSION]

    incompleta = cliente.post(
        "/api/v1/asistencia/suspensiones",
        headers=CABECERAS,
        json={"operation_id": OP, "estudiante_id": E1, "desde": "2026-10-20"},
    )
    assert incompleta.status_code == 422
    assert {d["campo"] for d in _error(incompleta)["detalles"]} == {
        "hasta",
        "referencia",
        "motivo",
    }

    respuesta = cliente.post(
        "/api/v1/asistencia/suspensiones",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "estudiante_id": E1,
            "desde": "2026-10-20",
            "hasta": "2026-10-24",
            "referencia": "Resolución 12-2026",
            "motivo": "Falta grave",
        },
    )
    assert respuesta.status_code == 201
    assert respuesta.json()["caso_revision_id"] is not None
    assert supabase.llamadas[0][1]["p_hasta"] == "2026-10-24"

    lista = cliente.get(f"/api/v1/asistencia/suspensiones?estudiante_id={E1}", headers=CABECERAS)
    assert lista.status_code == 200
    assert lista.json()[0]["hasta_efectivo"] == "2026-10-24"


def test_levantar_y_autorizar_excepcion(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["suspension_levantar"] = {
        "suspension": {
            **SUSPENSION,
            "levantada_desde": "2026-10-22",
            "hasta_efectivo": "2026-10-21",
            "levantada_en": "2026-10-21T15:00:00+00:00",
            "motivo_levantamiento": "Apelación",
        }
    }
    supabase.respuestas["suspension_autorizar_excepcion"] = {
        "suspension": {
            **SUSPENSION,
            "excepciones": [
                {"fecha": "2026-10-21", "motivo": "Examen", "autorizada_por": "Directora"}
            ],
        }
    }

    levantada = cliente.post(
        f"/api/v1/asistencia/suspensiones/{SUS_ID}/levantar",
        headers=CABECERAS,
        json={"operation_id": OP, "desde": "2026-10-22", "motivo": "Apelación"},
    )
    assert levantada.status_code == 200
    assert levantada.json()["suspension"]["hasta_efectivo"] == "2026-10-21"

    excepcion = cliente.post(
        f"/api/v1/asistencia/suspensiones/{SUS_ID}/excepciones",
        headers=CABECERAS,
        json={"operation_id": OP, "fecha": "2026-10-21", "motivo": "Examen"},
    )
    assert excepcion.status_code == 201
    assert supabase.llamadas[-1][1] == {
        "p_operation_id": OP,
        "p_suspension_id": SUS_ID,
        "p_fecha": "2026-10-21",
        "p_motivo": "Examen",
    }

    supabase.respuestas["suspension_levantar"] = ApiError(
        403, "permiso_denegado", "No tienes permiso."
    )
    denegada = cliente.post(
        f"/api/v1/asistencia/suspensiones/{SUS_ID}/levantar",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "Apelación"},
    )
    assert denegada.status_code == 403


CASO = {
    "id": "cccccccc-0000-0000-0000-000000000c01",
    "tipo": "CAMBIO_CALENDARIO",
    "estado": "ABIERTO",
    "estudiante": None,
    "aula_id": AULA,
    "aula": "1.º A",
    "desde": "2026-10-20",
    "hasta": "2026-10-20",
    "referencias": {"accion": "CREAR", "aulas": [{"aula_id": AULA, "aula": "1.º A"}]},
    "creado_en": "2026-10-20T15:00:00+00:00",
    "creado_por": "Nombre Apellido",
    "resuelto_en": None,
    "resuelto_por": None,
    "resolucion": None,
}


def test_bandeja_de_casos_filtra_y_pagina(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["casos_revision_listar"] = {
        "total": 1,
        "abiertos": 1,
        "limite": 20,
        "desplazamiento": 0,
        "filas": [CASO],
    }
    por_defecto = cliente.get("/api/v1/asistencia/casos-revision", headers=CABECERAS)
    assert por_defecto.status_code == 200
    assert supabase.llamadas[0][1] == {
        "p_estado": "ABIERTO",
        "p_tipo": None,
        "p_limite": 50,
        "p_desplazamiento": 0,
        "p_estudiante_id": None,
    }

    del_estudiante = cliente.get(
        f"/api/v1/asistencia/casos-revision?estudiante_id={E1}", headers=CABECERAS
    )
    assert del_estudiante.status_code == 200
    assert supabase.llamadas[-1][1]["p_estudiante_id"] == E1
    assert (
        cliente.get(
            "/api/v1/asistencia/casos-revision?estudiante_id=no-es-uuid", headers=CABECERAS
        ).status_code
        == 422
    )

    todos = cliente.get(
        "/api/v1/asistencia/casos-revision?estado=TODOS&tipo=CAMBIO_CALENDARIO&limite=20",
        headers=CABECERAS,
    )
    assert todos.status_code == 200
    assert supabase.llamadas[-1][1]["p_estado"] is None
    assert supabase.llamadas[-1][1]["p_tipo"] == "CAMBIO_CALENDARIO"

    invalido = cliente.get("/api/v1/asistencia/casos-revision?estado=CERRADO", headers=CABECERAS)
    assert invalido.status_code == 422


def test_resolver_caso_exige_estado_y_resolucion(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["caso_revision_resolver"] = {
        **CASO,
        "estado": "RESUELTO",
        "resuelto_en": "2026-10-20T16:00:00+00:00",
        "resuelto_por": "Nombre Apellido",
        "resolucion": "Se eliminó la excepción.",
    }
    incompleto = cliente.post(
        f"/api/v1/asistencia/casos-revision/{CASO['id']}/resolver",
        headers=CABECERAS,
        json={"operation_id": OP, "estado": "ABIERTO"},
    )
    assert incompleto.status_code == 422
    assert {d["campo"] for d in _error(incompleto)["detalles"]} == {"estado", "resolucion"}

    resuelto = cliente.post(
        f"/api/v1/asistencia/casos-revision/{CASO['id']}/resolver",
        headers=CABECERAS,
        json={"operation_id": OP, "estado": "RESUELTO", "resolucion": "Se eliminó la excepción."},
    )
    assert resuelto.status_code == 200
    assert resuelto.json()["estado"] == "RESUELTO"
    assert supabase.llamadas[0][1]["p_caso_id"] == CASO["id"]


ESTUDIANTE_CON_AULA = {
    "id": E1,
    "codigo": "EST-000001",
    "apellidos": "Quispe",
    "nombres": "Ana",
    "aula": "1.º A",
}


def test_suspendidos_hoy(cliente: TestClient, supabase: SupabaseFalso) -> None:
    """N-180: las suspensiones que rigen un día, con el estudiante y su aula."""
    supabase.respuestas["suspensiones_vigentes"] = {
        "fecha": "2026-10-20",
        "total": 1,
        "filas": [{**SUSPENSION, "estudiante": ESTUDIANTE_CON_AULA}],
    }
    hoy = cliente.get("/api/v1/asistencia/suspensiones/vigentes", headers=CABECERAS)
    assert hoy.status_code == 200
    assert hoy.json()["filas"][0]["estudiante"]["aula"] == "1.º A"
    assert supabase.llamadas[0][:2] == ("suspensiones_vigentes", {"p_fecha": None})

    otra = cliente.get(
        "/api/v1/asistencia/suspensiones/vigentes?fecha=2026-10-21", headers=CABECERAS
    )
    assert otra.status_code == 200
    assert supabase.llamadas[1][1] == {"p_fecha": "2026-10-21"}


def test_justificaciones_recientes_con_filtros(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    """N-180: lista de la institución con filtros por estado, fechas y aula, paginada."""
    supabase.respuestas["justificaciones_listar"] = {
        "total": 1,
        "limite": 5,
        "desplazamiento": 0,
        "filas": [{**JUSTIFICACION, "estudiante": ESTUDIANTE_CON_AULA}],
    }
    por_defecto = cliente.get("/api/v1/asistencia/justificaciones/lista", headers=CABECERAS)
    assert por_defecto.status_code == 200
    assert por_defecto.json()["filas"][0]["estudiante"]["codigo"] == "EST-000001"
    assert supabase.llamadas[0][1] == {
        "p_estado": "ACTIVA",
        "p_desde": None,
        "p_hasta": None,
        "p_aula_id": None,
        "p_limite": 20,
        "p_desplazamiento": 0,
    }

    filtrada = cliente.get(
        "/api/v1/asistencia/justificaciones/lista"
        f"?estado=TODAS&desde=2026-10-01&hasta=2026-10-20&aula_id={AULA}&limite=5",
        headers=CABECERAS,
    )
    assert filtrada.status_code == 200
    assert supabase.llamadas[1][1] == {
        "p_estado": "TODAS",
        "p_desde": "2026-10-01",
        "p_hasta": "2026-10-20",
        "p_aula_id": AULA,
        "p_limite": 5,
        "p_desplazamiento": 0,
    }

    for consulta in ("estado=VIGENTE", "limite=500", "aula_id=no-es-uuid"):
        invalida = cliente.get(
            f"/api/v1/asistencia/justificaciones/lista?{consulta}", headers=CABECERAS
        )
        assert invalida.status_code == 422, consulta
    assert len(supabase.llamadas) == 2
