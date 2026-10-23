"""Contrato HTTP de las incidencias docentes (F10e). Las reglas se prueban con pgTAP."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

OP = "99999999-0000-0000-0000-000000000f01"
INC = "55555555-0000-0000-0000-000000000001"
AULA = "44444444-0000-0000-0000-000000000001"
EST = "33333333-0000-0000-0000-000000000001"
AUX = "22222222-0000-0000-0000-000000000001"
DOC = "11111111-0000-0000-0000-000000000001"

INCIDENCIA: dict[str, Any] = {
    "id": INC,
    "aula": {"id": AULA, "nombre": "1.º A"},
    "autor": {"id": DOC, "nombre": "Docente Uno"},
    "curso": "Matemática",
    "fecha": "2026-10-21",
    "hora": "09:15",
    "observacion": "Se retiró del aula sin permiso",
    "para_todos": False,
    "estado": "PENDIENTE",
    "responsable": None,
    "resultado": None,
    "resuelta_en": None,
    "motivo_cancelacion": None,
    "cancelada_en": None,
    "creada_en": "2026-10-22T15:00:00+00:00",
    "actualizada_en": "2026-10-22T15:00:00+00:00",
    "estudiantes": [
        {"estudiante_id": EST, "codigo": "EST-000001", "apellidos": "Quispe", "nombres": "Ana"}
    ],
    "destinatarios": [{"id": AUX, "nombre": "Auxiliar Uno", "por_reasignacion": False}],
}
ACCIONES = {
    "editar": False,
    "cancelar": False,
    "anadir_nota": False,
    "asumir": True,
    "resolver": False,
    "reasignar": False,
}
CASO = {
    "operation_id": OP,
    "estudiantes": [EST],
    "curso": "  Matemática ",
    "fecha": "2026-10-21",
    "hora": "09:15",
    "observacion": "Se retiró del aula sin permiso",
    "para_todos": False,
    "destinatarios": [AUX],
}


def test_crear_reenvia_el_caso_y_devuelve_las_advertencias(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["incidencia_crear"] = {
        "incidencia": INCIDENCIA,
        "advertencias": [
            {
                "codigo": "posible_duplicado",
                "estudiante_id": EST,
                "estudiante_codigo": "EST-000001",
                "mensaje": "Ya hay un caso abierto de Quispe, Ana en esta fecha.",
            }
        ],
    }
    respuesta = cliente.post(
        "/api/v1/incidencias", headers=CABECERAS, json={**CASO, "aula_id": AULA}
    )
    assert respuesta.status_code == 201
    cuerpo = respuesta.json()
    assert cuerpo["incidencia"]["hora"] == "09:15:00"
    assert cuerpo["advertencias"][0]["codigo"] == "posible_duplicado"
    nombre, parametros, _ = supabase.llamadas[0]
    assert nombre == "incidencia_crear"
    assert parametros == {
        "p_operation_id": OP,
        "p_estudiantes": [EST],
        "p_curso": "Matemática",
        "p_fecha": "2026-10-21",
        "p_hora": "09:15:00",
        "p_observacion": "Se retiró del aula sin permiso",
        "p_para_todos": False,
        "p_destinatarios": [AUX],
        "p_aula_id": AULA,
    }


def test_crear_valida_la_forma_antes_de_llamar(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    sin_estudiantes = cliente.post(
        "/api/v1/incidencias", headers=CABECERAS, json={**CASO, "aula_id": AULA, "estudiantes": []}
    )
    curso_largo = cliente.post(
        "/api/v1/incidencias", headers=CABECERAS, json={**CASO, "aula_id": AULA, "curso": "x" * 81}
    )
    observacion_larga = cliente.post(
        "/api/v1/incidencias",
        headers=CABECERAS,
        json={**CASO, "aula_id": AULA, "observacion": "x" * 1001},
    )
    campo_extra = cliente.post(
        "/api/v1/incidencias",
        headers=CABECERAS,
        json={**CASO, "aula_id": AULA, "estado": "RESUELTA"},
    )
    assert [
        r.status_code for r in (sin_estudiantes, curso_largo, observacion_larga, campo_extra)
    ] == [422] * 4
    assert supabase.llamadas == []


def test_editar_no_acepta_cambiar_el_aula(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["incidencia_editar"] = {"incidencia": INCIDENCIA, "advertencias": []}
    con_aula = cliente.post(
        f"/api/v1/incidencias/{INC}/editar", headers=CABECERAS, json={**CASO, "aula_id": AULA}
    )
    respuesta = cliente.post(f"/api/v1/incidencias/{INC}/editar", headers=CABECERAS, json=CASO)
    assert con_aula.status_code == 422
    assert respuesta.status_code == 200
    assert supabase.llamadas[0][1]["p_incidencia_id"] == INC
    assert "p_aula_id" not in supabase.llamadas[0][1]


def test_listar_con_vista_estado_y_acciones(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["incidencias_listar"] = {
        "vista": "RECIBIDAS",
        "incidencias": [{**INCIDENCIA, "acciones": ACCIONES}],
    }
    respuesta = cliente.get(
        "/api/v1/incidencias?vista=RECIBIDAS&estado=PENDIENTE", headers=CABECERAS
    )
    vista_invalida = cliente.get("/api/v1/incidencias?vista=OTRAS", headers=CABECERAS)
    assert respuesta.status_code == 200
    assert respuesta.json()["incidencias"][0]["acciones"]["asumir"] is True
    assert supabase.llamadas[0][1] == {"p_vista": "RECIBIDAS", "p_estado": "PENDIENTE"}
    assert vista_invalida.status_code == 422


def test_detalle_con_historial_y_rechazo_de_un_caso_ajeno(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["incidencia_detalle"] = {
        **INCIDENCIA,
        "acciones": ACCIONES,
        "historial": [
            {
                "tipo": "CREADA",
                "actor": "Docente Uno",
                "texto": None,
                "datos": {},
                "creado_en": "2026-10-22T15:00:00+00:00",
            }
        ],
        "auxiliares": None,
    }
    respuesta = cliente.get(f"/api/v1/incidencias/{INC}", headers=CABECERAS)
    assert respuesta.json()["historial"][0]["tipo"] == "CREADA"

    supabase.respuestas["incidencia_detalle"] = ApiError(
        404, "incidencia_no_encontrada", "La incidencia no existe."
    )
    ajeno = cliente.get(f"/api/v1/incidencias/{INC}", headers=CABECERAS)
    assert ajeno.status_code == 404


def test_contador_opciones_y_duplicados(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["incidencias_contador"] = {"por_asumir": 2}
    supabase.respuestas["incidencia_opciones"] = {
        "fecha": "2026-10-21",
        "aulas": [{"id": AULA, "nombre": "1.º A", "estudiantes": INCIDENCIA["estudiantes"]}],
        "auxiliares": [{"id": AUX, "nombre": "Auxiliar Uno"}],
    }
    supabase.respuestas["incidencia_duplicados"] = {"advertencias": []}
    assert cliente.get("/api/v1/incidencias/contador", headers=CABECERAS).json() == {
        "por_asumir": 2
    }
    opciones = cliente.get("/api/v1/incidencias/opciones?fecha=2026-10-21", headers=CABECERAS)
    assert opciones.json()["aulas"][0]["estudiantes"][0]["codigo"] == "EST-000001"
    duplicados = cliente.post(
        "/api/v1/incidencias/duplicados",
        headers=CABECERAS,
        json={"aula_id": AULA, "fecha": "2026-10-21", "estudiantes": [EST]},
    )
    assert duplicados.json() == {"advertencias": []}
    assert supabase.llamadas[1][1] == {"p_fecha": "2026-10-21"}
    assert supabase.llamadas[2][1] == {
        "p_aula_id": AULA,
        "p_fecha": "2026-10-21",
        "p_estudiantes": [EST],
        "p_incidencia_id": None,
    }


def test_acciones_de_estado_reenvian_su_rpc(cliente: TestClient, supabase: SupabaseFalso) -> None:
    for nombre in (
        "incidencia_asumir",
        "incidencia_reasignar",
        "incidencia_resolver",
        "incidencia_cancelar",
        "incidencia_anadir_nota",
    ):
        supabase.respuestas[nombre] = INCIDENCIA
    base = f"/api/v1/incidencias/{INC}"
    assert cliente.post(f"{base}/asumir", headers=CABECERAS, json={"operation_id": OP}).is_success
    assert cliente.post(
        f"{base}/reasignar",
        headers=CABECERAS,
        json={"operation_id": OP, "cuenta_id": AUX, "motivo": "Cambio de turno"},
    ).is_success
    assert cliente.post(
        f"{base}/resolver", headers=CABECERAS, json={"operation_id": OP, "resultado": "Atendido"}
    ).is_success
    assert cliente.post(
        f"{base}/cancelar", headers=CABECERAS, json={"operation_id": OP, "motivo": "Error"}
    ).is_success
    assert cliente.post(
        f"{base}/nota", headers=CABECERAS, json={"operation_id": OP, "texto": "Un dato más"}
    ).is_success
    assert supabase.nombres_llamados() == [
        "incidencia_asumir",
        "incidencia_reasignar",
        "incidencia_resolver",
        "incidencia_cancelar",
        "incidencia_anadir_nota",
    ]
    assert supabase.llamadas[1][1] == {
        "p_operation_id": OP,
        "p_incidencia_id": INC,
        "p_cuenta_id": AUX,
        "p_motivo": "Cambio de turno",
    }
    assert supabase.llamadas[2][1]["p_resultado"] == "Atendido"


def test_ya_asumida_se_propaga_como_conflicto(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["incidencia_asumir"] = ApiError(
        409, "incidencia_ya_asumida", "La incidencia ya fue asumida por Auxiliar Dos."
    )
    respuesta = cliente.post(
        f"/api/v1/incidencias/{INC}/asumir", headers=CABECERAS, json={"operation_id": OP}
    )
    assert respuesta.status_code == 409
    assert respuesta.json()["error"]["codigo"] == "incidencia_ya_asumida"
