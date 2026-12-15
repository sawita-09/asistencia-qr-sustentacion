"""Contrato HTTP de la organización escolar: cada ruta reenvía los parámetros
correctos a su RPC y valida la entrada. Las reglas se prueban con pgTAP."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

ANIO = {
    "id": "aaaaaaaa-0000-0000-0000-000000000026",
    "anio": 2026,
    "inicio": "2026-03-16",
    "fin": "2026-12-18",
    "estado": "PREPARACION",
    "aulas": 0,
    "creado_en": "2026-10-19T20:00:00+00:00",
}

AULA = {
    "id": "bbbbbbbb-0000-0000-0000-000000000001",
    "anio_id": ANIO["id"],
    "anio": 2026,
    "grado": 1,
    "grado_nombre": "PRIMERO",
    "seccion": "A",
    "nombre": "1.º A",
    "estado": "ACTIVA",
    "creada_en": "2026-10-19T20:00:00+00:00",
}

EXCEPCION = {
    "id": "cccccccc-0000-0000-0000-000000000001",
    "anio_id": ANIO["id"],
    "fecha": "2026-04-06",
    "alcance": "GRADO",
    "grado": 1,
    "aula_id": None,
    "aula": None,
    "tipo": "INTERRUPCION",
    "hora_interrupcion": "10:30:00",
    "motivo": "Corte de agua",
    "creada_en": "2026-10-19T20:00:00+00:00",
}

VERSION = {
    "id": "eeeeeeee-0000-0000-0000-000000000001",
    "numero": 1,
    "apertura": "07:15:00",
    "entrada": "07:30:00",
    "tolerancia_minutos": 10,
    "limite_qr": "07:45:00",
    "salida_regular": "14:45:00",
    "fin_salida": "15:30:00",
    "vigente_desde": "2026-10-19T20:00:00+00:00",
    "motivo": "Instalación inicial",
    "creada_en": "2026-10-19T20:00:00+00:00",
}

INSTITUCION = {
    "numero_ie": "88021",
    "nombre_ie": "ALFONSO UGARTE",
    "codigo_modular": "1002096-0",
    "dre_codigo": "0200",
    "dre_nombre": "DRE Ancash",
    "ugel_codigo": "020018",
    "ugel_nombre": "UGEL Santa",
    "gestion": "Pública - Sector Educación",
    "nivel": "Secundaria",
    "turno": "Mañana",
    "departamento": "Áncash",
    "provincia": "Santa",
    "distrito": "Nuevo Chimbote",
    "zona_horaria": "America/Lima",
    "actualizado_en": "2026-10-19T20:00:00+00:00",
}

ASIGNACION = {
    "id": "dddddddd-0000-0000-0000-000000000001",
    "cuenta": {
        "id": "11111111-1111-1111-1111-111111111111",
        "nombres": "Ana",
        "apellidos": "Ruiz",
        "correo": "ana@prueba.pe",
    },
    "aula": {
        "id": AULA["id"],
        "anio_id": ANIO["id"],
        "anio": 2026,
        "nombre": "1.º A",
        "estado": "ACTIVA",
    },
    "tipo": "TUTORIA",
    "inicio": "2026-03-16",
    "fin": "2026-12-18",
    "vigente": True,
    "motivo_termino": None,
    "creada_en": "2026-10-19T20:00:00+00:00",
}

OP = "99999999-0000-0000-0000-000000000001"


def _error(respuesta: Any) -> dict[str, Any]:
    cuerpo: dict[str, Any] = respuesta.json()["error"]
    return cuerpo


# --- Años y aulas ----------------------------------------------------------------------


def test_crear_anio_reenvia_fechas_iso(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["anio_crear"] = ANIO

    respuesta = cliente.post(
        "/api/v1/anios",
        headers=CABECERAS,
        json={"operation_id": OP, "anio": 2026, "inicio": "2026-03-16", "fin": "2026-12-18"},
    )

    assert respuesta.status_code == 201
    assert respuesta.json()["estado"] == "PREPARACION"
    assert supabase.llamadas[0][:2] == (
        "anio_crear",
        {"p_operation_id": OP, "p_anio": 2026, "p_inicio": "2026-03-16", "p_fin": "2026-12-18"},
    )


def test_crear_anio_rechaza_fechas_mal_formadas_sin_llamar(cliente: TestClient) -> None:
    respuesta = cliente.post(
        "/api/v1/anios",
        headers=CABECERAS,
        json={"operation_id": OP, "anio": 2026, "inicio": "16/03/2026", "fin": "2026-12-18"},
    )
    assert respuesta.status_code == 422
    assert {d["campo"] for d in _error(respuesta)["detalles"]} == {"inicio"}


def test_activar_anio_y_errores_de_negocio(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["anio_activar"] = ApiError(
        409, "anio_no_activable", "Solo se puede activar un año en preparación."
    )

    respuesta = cliente.post(
        f"/api/v1/anios/{ANIO['id']}/activar", headers=CABECERAS, json={"operation_id": OP}
    )

    assert respuesta.status_code == 409
    assert _error(respuesta)["codigo"] == "anio_no_activable"
    assert supabase.llamadas[0][1] == {"p_operation_id": OP, "p_anio_id": ANIO["id"]}


def test_cerrar_y_reabrir_anio(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["anio_cerrar"] = ApiError(
        409, "meses_abiertos", "Para cerrar el año, todos sus meses deben estar cerrados."
    )
    supabase.respuestas["anio_reabrir"] = {**ANIO, "estado": "REABIERTO"}
    supabase.respuestas["anio_meses_abiertos"] = [{"mes": "2026-12-01", "aulas": ["1.º A"]}]

    cerrar = cliente.post(
        f"/api/v1/anios/{ANIO['id']}/cerrar", headers=CABECERAS, json={"operation_id": OP}
    )
    assert cerrar.status_code == 409
    assert _error(cerrar)["codigo"] == "meses_abiertos"

    sin_motivo = cliente.post(
        f"/api/v1/anios/{ANIO['id']}/reabrir", headers=CABECERAS, json={"operation_id": OP}
    )
    assert sin_motivo.status_code == 422
    reabierto = cliente.post(
        f"/api/v1/anios/{ANIO['id']}/reabrir",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "Pedido de la UGEL"},
    )
    assert reabierto.json()["estado"] == "REABIERTO"
    assert supabase.llamadas[-1][1] == {
        "p_operation_id": OP,
        "p_anio_id": ANIO["id"],
        "p_motivo": "Pedido de la UGEL",
    }

    meses = cliente.get(f"/api/v1/anios/{ANIO['id']}/meses-abiertos", headers=CABECERAS)
    assert meses.json() == [{"mes": "2026-12-01", "aulas": ["1.º A"]}]


def test_corregir_fechas_exige_motivo(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["anio_actualizar_fechas"] = ANIO
    cuerpo = {"operation_id": OP, "inicio": "2026-03-01", "fin": "2026-12-18"}

    sin_motivo = cliente.patch(f"/api/v1/anios/{ANIO['id']}/fechas", headers=CABECERAS, json=cuerpo)
    assert sin_motivo.status_code == 422

    con_motivo = cliente.patch(
        f"/api/v1/anios/{ANIO['id']}/fechas",
        headers=CABECERAS,
        json={**cuerpo, "motivo": "Resolución de la UGEL"},
    )
    assert con_motivo.status_code == 200
    assert supabase.llamadas[0][1]["p_motivo"] == "Resolución de la UGEL"


def test_listar_y_crear_aulas(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["aulas_listar"] = [AULA]
    supabase.respuestas["aula_crear"] = AULA

    listado = cliente.get(f"/api/v1/anios/{ANIO['id']}/aulas", headers=CABECERAS)
    assert listado.status_code == 200
    assert listado.json()[0]["nombre"] == "1.º A"

    creada = cliente.post(
        "/api/v1/aulas",
        headers=CABECERAS,
        json={"operation_id": OP, "anio_id": ANIO["id"], "grado": 1, "seccion": " a "},
    )
    assert creada.status_code == 201
    assert supabase.llamadas[1][1] == {
        "p_operation_id": OP,
        "p_anio_id": ANIO["id"],
        "p_grado": 1,
        "p_seccion": "a",
    }


def test_grado_fuera_de_rango_se_rechaza_en_la_api(cliente: TestClient) -> None:
    respuesta = cliente.post(
        "/api/v1/aulas",
        headers=CABECERAS,
        json={"operation_id": OP, "anio_id": ANIO["id"], "grado": 6, "seccion": "A"},
    )
    assert respuesta.status_code == 422


# --- Calendario ------------------------------------------------------------------------


def test_crear_excepcion_de_calendario_con_hora(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["calendario_excepcion_crear"] = EXCEPCION

    respuesta = cliente.post(
        "/api/v1/calendario/excepciones",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "anio_id": ANIO["id"],
            "fecha": "2026-04-06",
            "alcance": "GRADO",
            "grado": 1,
            "tipo": "INTERRUPCION",
            "hora_interrupcion": "10:30",
            "motivo": "Corte de agua",
        },
    )

    assert respuesta.status_code == 201
    parametros = supabase.llamadas[0][1]
    assert parametros["p_hora_interrupcion"] == "10:30:00"
    assert parametros["p_aula_id"] is None
    assert parametros["p_grado"] == 1
    assert parametros["p_categoria"] is None


def test_feriado_lleva_categoria_y_se_valida_la_forma(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["calendario_excepcion_crear"] = {
        **EXCEPCION,
        "tipo": "NO_LECTIVO",
        "categoria": "FERIADO",
        "hora_interrupcion": None,
    }
    cuerpo = {
        "operation_id": OP,
        "anio_id": ANIO["id"],
        "fecha": "2026-07-28",
        "alcance": "INSTITUCION",
        "tipo": "NO_LECTIVO",
        "motivo": "Fiestas Patrias",
    }
    invalida = cliente.post(
        "/api/v1/calendario/excepciones", headers=CABECERAS, json={**cuerpo, "categoria": "PUENTE"}
    )
    assert invalida.status_code == 422

    creada = cliente.post(
        "/api/v1/calendario/excepciones",
        headers=CABECERAS,
        json={**cuerpo, "categoria": "FERIADO"},
    )
    assert creada.status_code == 201
    assert creada.json()["categoria"] == "FERIADO"
    assert supabase.llamadas[0][1]["p_categoria"] == "FERIADO"


def test_varios_dias_sin_clases_de_una_vez(cliente: TestClient, supabase: SupabaseFalso) -> None:
    dia = {**EXCEPCION, "tipo": "NO_LECTIVO", "categoria": "VACACIONES", "hora_interrupcion": None}
    supabase.respuestas["calendario_excepcion_crear_rango"] = {
        "excepciones": [dia, {**dia, "fecha": "2026-04-07"}],
        "dias": 2,
        "casos_revision": 0,
    }
    cuerpo = {
        "operation_id": OP,
        "anio_id": ANIO["id"],
        "desde": "2026-04-06",
        "hasta": "2026-04-07",
        "alcance": "INSTITUCION",
        "categoria": "VACACIONES",
        "motivo": "Semana sin clases",
    }

    respuesta = cliente.post("/api/v1/calendario/excepciones/rango", headers=CABECERAS, json=cuerpo)

    assert respuesta.status_code == 201
    assert respuesta.json()["dias"] == 2
    assert len(respuesta.json()["excepciones"]) == 2
    nombre, parametros, _ = supabase.llamadas[0]
    assert nombre == "calendario_excepcion_crear_rango"
    assert parametros["p_desde"] == "2026-04-06"
    assert parametros["p_hasta"] == "2026-04-07"
    assert parametros["p_categoria"] == "VACACIONES"
    assert "p_tipo" not in parametros
    invalida = cliente.post(
        "/api/v1/calendario/excepciones/rango",
        headers=CABECERAS,
        json={**cuerpo, "categoria": "PUENTE"},
    )
    assert invalida.status_code == 422


def test_eliminar_excepcion_y_consultar_dia(cliente: TestClient, supabase: SupabaseFalso) -> None:
    caso = "cccccccc-0000-0000-0000-000000000c02"
    supabase.respuestas["calendario_excepcion_eliminar"] = {**EXCEPCION, "caso_revision_id": caso}
    supabase.respuestas["calendario_dia"] = {
        "aula_id": AULA["id"],
        "fecha": "2026-04-06",
        "lectivo": True,
        "origen": "EXCEPCION_GRADO",
        "tipo": "INTERRUPCION",
        "excepcion_id": EXCEPCION["id"],
        "hora_interrupcion": "10:30:00",
    }

    eliminada = cliente.post(
        f"/api/v1/calendario/excepciones/{EXCEPCION['id']}/eliminar",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "Registrada por error"},
    )
    assert eliminada.status_code == 200
    # §7.2: si la fecha tenía registros, la respuesta trae el caso en revisión abierto.
    assert eliminada.json()["caso_revision_id"] == caso

    dia = cliente.get(f"/api/v1/aulas/{AULA['id']}/dia?fecha=2026-04-06", headers=CABECERAS)
    assert dia.status_code == 200
    assert dia.json()["origen"] == "EXCEPCION_GRADO"
    assert supabase.llamadas[1][1] == {"p_aula_id": AULA["id"], "p_fecha": "2026-04-06"}

    sin_fecha = cliente.get(f"/api/v1/aulas/{AULA['id']}/dia", headers=CABECERAS)
    assert sin_fecha.status_code == 422


# --- Horarios ----------------------------------------------------------------------------


def test_crear_version_de_horario(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["horario_version_crear"] = VERSION

    respuesta = cliente.post(
        "/api/v1/horarios/versiones",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "apertura": "07:15",
            "entrada": "07:30",
            "tolerancia_minutos": 10,
            "limite_qr": "07:45",
            "salida_regular": "14:45",
            "fin_salida": "15:30",
            "motivo": "Instalación inicial",
        },
    )

    assert respuesta.status_code == 201
    assert respuesta.json()["numero"] == 1
    parametros = supabase.llamadas[0][1]
    assert parametros["p_entrada"] == "07:30:00"
    assert parametros["p_tolerancia_minutos"] == 10


def test_tolerancia_negativa_se_rechaza_en_la_api(cliente: TestClient) -> None:
    respuesta = cliente.post(
        "/api/v1/horarios/versiones",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "apertura": "07:15",
            "entrada": "07:30",
            "tolerancia_minutos": -1,
            "limite_qr": "07:45",
            "salida_regular": "14:45",
            "fin_salida": "15:30",
            "motivo": "x",
        },
    )
    assert respuesta.status_code == 422
    assert {d["campo"] for d in _error(respuesta)["detalles"]} == {"tolerancia_minutos", "motivo"}


def test_horario_efectivo_sin_horario_admite_nulos(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["horario_efectivo_consultar"] = {
        "aula_id": AULA["id"],
        "fecha": "2026-04-06",
        "origen": "SIN_HORARIO",
        "version_id": None,
        "version_numero": None,
        "excepcion_id": None,
        "apertura": None,
        "entrada": None,
        "tolerancia_minutos": None,
        "limite_qr": None,
        "salida_regular": None,
        "fin_salida": None,
    }

    respuesta = cliente.get(
        f"/api/v1/aulas/{AULA['id']}/horario?fecha=2026-04-06", headers=CABECERAS
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["origen"] == "SIN_HORARIO"


# --- Institución ------------------------------------------------------------------------------


def test_actualizar_institucion_envia_solo_los_campos_indicados(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["institucion_actualizar"] = {**INSTITUCION, "turno": "Tarde"}

    respuesta = cliente.patch(
        "/api/v1/institucion",
        headers=CABECERAS,
        json={"operation_id": OP, "datos": {"turno": " Tarde "}, "motivo": "Cambio de turno"},
    )

    assert respuesta.status_code == 200
    assert supabase.llamadas[0][1] == {
        "p_operation_id": OP,
        "p_datos": {"turno": "Tarde"},
        "p_motivo": "Cambio de turno",
    }


def test_actualizar_institucion_rechaza_campos_no_editables(cliente: TestClient) -> None:
    respuesta = cliente.patch(
        "/api/v1/institucion",
        headers=CABECERAS,
        json={"operation_id": OP, "datos": {"zona_horaria": "UTC"}, "motivo": "Intento"},
    )
    assert respuesta.status_code == 422


# --- Asignaciones docentes -----------------------------------------------------------------------


def test_crear_asignaciones_con_varias_aulas(cliente: TestClient, supabase: SupabaseFalso) -> None:
    """N-177: varias aulas en una sola operación (todas o ninguna lo decide SQL)."""
    otra = {**ASIGNACION, "id": "dddddddd-0000-0000-0000-000000000002"}
    supabase.respuestas["asignaciones_docentes_crear"] = {"asignaciones": [ASIGNACION, otra]}
    segunda_aula = "22222222-0000-0000-0000-000000000002"

    respuesta = cliente.post(
        "/api/v1/asignaciones-docentes",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "cuenta_id": ASIGNACION["cuenta"]["id"],
            "aula_ids": [AULA["id"], segunda_aula],
            "tipo": "TUTORIA",
        },
    )

    assert respuesta.status_code == 201
    assert [a["id"] for a in respuesta.json()["asignaciones"]] == [ASIGNACION["id"], otra["id"]]
    nombre, parametros = supabase.llamadas[0][0], supabase.llamadas[0][1]
    assert nombre == "asignaciones_docentes_crear"
    assert parametros["p_aula_ids"] == [AULA["id"], segunda_aula]
    assert parametros["p_inicio"] is None
    assert parametros["p_fin"] is None
    assert parametros["p_tipo"] == "TUTORIA"


def test_asignaciones_sin_aulas_o_con_demasiadas_no_llegan_a_la_base(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    for aulas in ([], [f"22222222-0000-0000-0000-{n:012d}" for n in range(41)]):
        respuesta = cliente.post(
            "/api/v1/asignaciones-docentes",
            headers=CABECERAS,
            json={
                "operation_id": OP,
                "cuenta_id": ASIGNACION["cuenta"]["id"],
                "aula_ids": aulas,
                "tipo": "CURSO",
            },
        )
        assert respuesta.status_code == 422, len(aulas)
    assert supabase.llamadas == []


def test_terminar_asignacion_y_listados(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["asignacion_docente_terminar"] = {
        **ASIGNACION,
        "fin": "2026-04-30",
        "vigente": False,
        "motivo_termino": "Cambio de carga",
    }
    supabase.respuestas["asignaciones_docentes_listar"] = [ASIGNACION]
    supabase.respuestas["mis_asignaciones_docentes"] = []

    terminada = cliente.post(
        f"/api/v1/asignaciones-docentes/{ASIGNACION['id']}/terminar",
        headers=CABECERAS,
        json={"operation_id": OP, "fin": "2026-04-30", "motivo": "Cambio de carga"},
    )
    assert terminada.status_code == 200
    assert terminada.json()["vigente"] is False

    listado = cliente.get(
        f"/api/v1/anios/{ANIO['id']}/asignaciones-docentes?aula_id={AULA['id']}",
        headers=CABECERAS,
    )
    assert listado.status_code == 200
    assert supabase.llamadas[1][1] == {
        "p_anio_id": ANIO["id"],
        "p_aula_id": AULA["id"],
        "p_cuenta_id": None,
    }

    mias = cliente.get("/api/v1/asignaciones-docentes/mias", headers=CABECERAS)
    assert mias.status_code == 200
    assert mias.json() == []


def test_anular_asignacion_docente(cliente: TestClient, supabase: SupabaseFalso) -> None:
    # Hallazgo 9: se elimina y se devuelve cómo era; el motivo es obligatorio.
    supabase.respuestas["asignacion_docente_anular"] = ASIGNACION

    anulada = cliente.post(
        f"/api/v1/asignaciones-docentes/{ASIGNACION['id']}/anular",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "Era para otro docente"},
    )
    assert anulada.status_code == 200
    assert anulada.json()["id"] == ASIGNACION["id"]
    assert supabase.llamadas[0][:2] == (
        "asignacion_docente_anular",
        {
            "p_operation_id": OP,
            "p_asignacion_id": ASIGNACION["id"],
            "p_motivo": "Era para otro docente",
        },
    )

    sin_motivo = cliente.post(
        f"/api/v1/asignaciones-docentes/{ASIGNACION['id']}/anular",
        headers=CABECERAS,
        json={"operation_id": OP},
    )
    assert sin_motivo.status_code == 422
    assert len(supabase.llamadas) == 1


def test_mis_asignaciones_dicen_si_rigen_al_empezar(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    # N-215: antes del primer día la tutoría no está vigente, pero ya rige para las solicitudes.
    supabase.respuestas["mis_asignaciones_docentes"] = [
        {**ASIGNACION, "vigente": False, "vigente_al_empezar": True},
        {**ASIGNACION, "vigente": False},
    ]

    mias = cliente.get("/api/v1/asignaciones-docentes/mias", headers=CABECERAS)

    assert mias.status_code == 200
    assert [a["vigente_al_empezar"] for a in mias.json()] == [True, False]
