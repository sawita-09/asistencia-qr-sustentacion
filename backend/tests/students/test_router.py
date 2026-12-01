"""Contrato HTTP de estudiantes: cada ruta reenvía los parámetros correctos a su
RPC y valida la entrada. Las reglas y permisos se prueban con pgTAP."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

OP = "11111111-2222-3333-4444-555555555555"
AULA_ID = "bbbbbbbb-0000-0000-0000-000000000001"
ESTUDIANTE_ID = "aaaaaaaa-0000-0000-0000-000000000001"

RESUMEN: dict[str, Any] = {
    "id": ESTUDIANTE_ID,
    "codigo": "EST-000001",
    "apellidos": "Quispe Rojas",
    "nombres": "Ana",
    "aula": {
        "id": AULA_ID,
        "nombre": "1.º A",
        "anio": 2026,
        "asignacion_id": "cccccccc-0000-0000-0000-000000000001",
    },
}
SENSIBLE = {
    **RESUMEN,
    "fecha_nacimiento": "2012-05-01",
    "documento": {"tipo": "DNI", "numero": "01234567"},
}
DETALLE = {
    **SENSIBLE,
    "creado_en": "2026-10-19T20:00:00+00:00",
    "documentos": [
        {
            "id": "dddddddd-0000-0000-0000-000000000001",
            "tipo": "DNI",
            "numero": "01234567",
            "estado": "VIGENTE",
            "registrado_en": "2026-10-19T20:00:00+00:00",
            "anulado_en": None,
            "motivo_anulacion": None,
            "reemplaza_a": None,
        }
    ],
    "asignaciones": [
        {
            "id": "cccccccc-0000-0000-0000-000000000001",
            "aula": {
                "id": AULA_ID,
                "nombre": "1.º A",
                "grado": 1,
                "seccion": "A",
                "anio_id": "eeeeeeee-0000-0000-0000-000000000001",
                "anio": 2026,
            },
            "inicio": "2026-03-16",
            "fin": "2026-12-18",
            "origen": "REGISTRO",
            "causa_termino": None,
            "causa_descripcion": None,
            "motivo_termino": None,
            "vigente": True,
        }
    ],
    "casos_abiertos": 0,
}
RESULTADO = {"estudiante": DETALLE, "advertencias": []}


def test_buscar_reenvia_filtros_y_conserva_el_documento_con_cero(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["estudiantes_buscar"] = {
        "total": 1,
        "limite": 20,
        "desplazamiento": 0,
        "fecha": "2026-10-19",
        "filas": [SENSIBLE],
    }

    respuesta = cliente.get(
        "/api/v1/estudiantes",
        headers=CABECERAS,
        params={
            "buscar": "quispe",
            "aula_id": AULA_ID,
            "fecha": "2026-10-19",
            "limite": 20,
            "grado": 1,
        },
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["filas"][0]["documento"]["numero"] == "01234567"
    assert supabase.llamadas[0][:2] == (
        "estudiantes_buscar",
        {
            "p_buscar": "quispe",
            "p_aula_id": AULA_ID,
            "p_anio_id": None,
            "p_fecha": "2026-10-19",
            "p_limite": 20,
            "p_desplazamiento": 0,
            "p_grado": 1,
        },
    )


def test_buscar_con_el_filtro_de_apoderado_y_su_resumen(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    """N-218: el filtro se reenvía a la RPC y el conteo por fila y el resumen llegan tal cual."""
    supabase.respuestas["estudiantes_buscar"] = {
        "total": 1,
        "limite": 50,
        "desplazamiento": 0,
        "fecha": "2026-11-14",
        "filas": [{**SENSIBLE, "apoderados": {"aprobados": 0, "pendientes": 1}}],
        "resumen_apoderados": {"con": 20, "sin": 8, "pendientes": 3},
    }

    respuesta = cliente.get(
        "/api/v1/estudiantes", headers=CABECERAS, params={"aula_id": AULA_ID, "apoderado": "SIN"}
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["filas"][0]["apoderados"] == {"aprobados": 0, "pendientes": 1}
    assert respuesta.json()["resumen_apoderados"] == {"con": 20, "sin": 8, "pendientes": 3}
    assert supabase.llamadas[0][1]["p_apoderado"] == "SIN"


def test_buscar_sin_filtro_de_apoderado_no_lo_envia_y_admite_respuestas_sin_el_dato(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    """Sin el filtro la llamada es la de siempre (sirve aunque la migración aún no esté), y a
    quien no puede ver los apoderados el dato le llega nulo."""
    supabase.respuestas["estudiantes_buscar"] = {
        "total": 1,
        "limite": 50,
        "desplazamiento": 0,
        "fecha": "2026-11-14",
        "filas": [{**SENSIBLE, "apoderados": None}],
        "resumen_apoderados": None,
    }

    cuerpo = cliente.get("/api/v1/estudiantes", headers=CABECERAS).json()

    assert "p_apoderado" not in supabase.llamadas[0][1]
    assert cuerpo["filas"][0]["apoderados"] is None
    assert cuerpo["resumen_apoderados"] is None


def test_buscar_rechaza_un_filtro_de_apoderado_desconocido(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = cliente.get("/api/v1/estudiantes", headers=CABECERAS, params={"apoderado": "OTRO"})

    assert respuesta.status_code == 422
    assert supabase.llamadas == []


def test_el_docente_recibe_el_resumen_sin_datos_sensibles(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["estudiantes_buscar"] = {
        "total": 1,
        "limite": 50,
        "desplazamiento": 0,
        "fecha": "2026-10-19",
        "filas": [RESUMEN],
    }

    fila = cliente.get("/api/v1/estudiantes", headers=CABECERAS).json()["filas"][0]

    assert fila["documento"] is None
    assert fila["fecha_nacimiento"] is None


def test_buscar_rechaza_un_limite_excesivo_sin_llamar(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = cliente.get("/api/v1/estudiantes", headers=CABECERAS, params={"limite": 500})

    assert respuesta.status_code == 422
    assert supabase.llamadas == []


def test_registrar_reenvia_todo_y_devuelve_advertencias(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["estudiante_registrar"] = {
        "estudiante": DETALLE,
        "advertencias": [{"codigo": "homonimos", "cantidad": 1, "mensaje": "Ya hay estudiantes…"}],
    }

    respuesta = cliente.post(
        "/api/v1/estudiantes",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "apellidos": "Quispe Rojas",
            "nombres": "Ana",
            "fecha_nacimiento": "2012-05-01",
            "tipo_documento": "DNI",
            "numero_documento": "01234567",
            "aula_id": AULA_ID,
            "fecha_efectiva": "2026-03-16",
        },
    )

    assert respuesta.status_code == 201
    assert respuesta.json()["advertencias"][0]["codigo"] == "homonimos"
    assert supabase.llamadas[0][:2] == (
        "estudiante_registrar",
        {
            "p_operation_id": OP,
            "p_apellidos": "Quispe Rojas",
            "p_nombres": "Ana",
            "p_fecha_nacimiento": "2012-05-01",
            "p_tipo_documento": "DNI",
            "p_numero_documento": "01234567",
            "p_aula_id": AULA_ID,
            "p_fecha_efectiva": "2026-03-16",
        },
    )


def test_registrar_rechaza_un_tipo_fuera_del_catalogo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = cliente.post(
        "/api/v1/estudiantes",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "apellidos": "Quispe",
            "nombres": "Ana",
            "fecha_nacimiento": "2012-05-01",
            "tipo_documento": "LIBRETA",
            "numero_documento": "123",
            "aula_id": AULA_ID,
            "fecha_efectiva": "2026-03-16",
        },
    )

    assert respuesta.status_code == 422
    assert supabase.llamadas == []


def test_documento_duplicado_conserva_el_codigo_de_negocio(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["estudiante_registrar"] = ApiError(
        409, "documento_duplicado", "Ese documento ya pertenece al estudiante EST-000001."
    )

    respuesta = cliente.post(
        "/api/v1/estudiantes",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "apellidos": "Mamani",
            "nombres": "Luis",
            "fecha_nacimiento": "2012-05-01",
            "tipo_documento": "DNI",
            "numero_documento": "01234567",
            "aula_id": AULA_ID,
            "fecha_efectiva": "2026-03-16",
        },
    )

    assert respuesta.status_code == 409
    assert respuesta.json()["error"]["codigo"] == "documento_duplicado"


def test_cambio_de_aula_exige_motivo_y_reenvia_la_fecha(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["estudiante_cambiar_aula"] = RESULTADO
    ruta = f"/api/v1/estudiantes/{ESTUDIANTE_ID}/cambio-aula"
    cuerpo = {"operation_id": OP, "aula_id": AULA_ID, "fecha_efectiva": "2026-05-04"}

    assert cliente.post(ruta, headers=CABECERAS, json=cuerpo).status_code == 422
    respuesta = cliente.post(ruta, headers=CABECERAS, json={**cuerpo, "motivo": "Reubicación"})

    assert respuesta.status_code == 200
    assert supabase.llamadas[0][:2] == (
        "estudiante_cambiar_aula",
        {
            "p_operation_id": OP,
            "p_estudiante_id": ESTUDIANTE_ID,
            "p_aula_id": AULA_ID,
            "p_fecha_efectiva": "2026-05-04",
            "p_motivo": "Reubicación",
            "p_correccion_grado": False,
        },
    )


def test_cambio_de_aula_reenvia_la_correccion_de_grado(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["estudiante_cambiar_aula"] = RESULTADO
    ruta = f"/api/v1/estudiantes/{ESTUDIANTE_ID}/cambio-aula"
    cuerpo = {
        "operation_id": OP,
        "aula_id": AULA_ID,
        "fecha_efectiva": "2026-05-04",
        "motivo": "Se registró en 5.º por error",
        "correccion_grado": True,
    }

    assert cliente.post(ruta, headers=CABECERAS, json=cuerpo).status_code == 200
    assert supabase.llamadas[0][1]["p_correccion_grado"] is True
    invalido = {**cuerpo, "correccion_grado": "quizá"}
    assert cliente.post(ruta, headers=CABECERAS, json=invalido).status_code == 422


def test_termino_solo_acepta_causas_manuales(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["estudiante_terminar_asignacion"] = RESULTADO
    ruta = f"/api/v1/estudiantes/{ESTUDIANTE_ID}/termino"
    cuerpo = {"operation_id": OP, "fecha_efectiva": "2026-06-01", "motivo": "Comunicado"}

    assert (
        cliente.post(ruta, headers=CABECERAS, json={**cuerpo, "causa": "CAMBIO_AULA"}).status_code
        == 422
    )
    respuesta = cliente.post(ruta, headers=CABECERAS, json={**cuerpo, "causa": "RETIRO"})

    assert respuesta.status_code == 200
    assert supabase.llamadas[0][1]["p_causa"] == "RETIRO"


def test_incorporar_y_obtener(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["estudiante_incorporar"] = RESULTADO
    supabase.respuestas["estudiante_obtener"] = DETALLE

    incorporado = cliente.post(
        f"/api/v1/estudiantes/{ESTUDIANTE_ID}/asignaciones",
        headers=CABECERAS,
        json={"operation_id": OP, "aula_id": AULA_ID, "fecha_efectiva": "2026-08-03"},
    )
    ficha = cliente.get(f"/api/v1/estudiantes/{ESTUDIANTE_ID}", headers=CABECERAS)

    assert incorporado.status_code == 201
    assert ficha.status_code == 200
    assert ficha.json()["asignaciones"][0]["fin"] == "2026-12-18"
    assert supabase.nombres_llamados() == ["estudiante_incorporar", "estudiante_obtener"]


def test_estudiante_fuera_del_ambito_responde_404(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["estudiante_obtener"] = ApiError(
        404, "estudiante_no_encontrado", "No existe ese estudiante."
    )

    respuesta = cliente.get(f"/api/v1/estudiantes/{ESTUDIANTE_ID}", headers=CABECERAS)

    assert respuesta.status_code == 404


def test_documentos_y_datos(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["estudiante_documento_agregar"] = DETALLE
    supabase.respuestas["estudiante_documento_corregir"] = DETALLE
    supabase.respuestas["estudiante_corregir_datos"] = DETALLE
    documento = {"operation_id": OP, "tipo": "DNI", "numero": "01234567", "motivo": "Obtuvo DNI"}

    agregado = cliente.post(
        f"/api/v1/estudiantes/{ESTUDIANTE_ID}/documentos", headers=CABECERAS, json=documento
    )
    corregido = cliente.post(
        "/api/v1/estudiantes/documentos/dddddddd-0000-0000-0000-000000000001/correccion",
        headers=CABECERAS,
        json=documento,
    )
    datos = cliente.patch(
        f"/api/v1/estudiantes/{ESTUDIANTE_ID}/datos",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "apellidos": "Quispe Rojas",
            "nombres": "Ana",
            "fecha_nacimiento": "2012-05-02",
            "motivo": "Error de digitación",
        },
    )

    assert (agregado.status_code, corregido.status_code, datos.status_code) == (201, 200, 200)
    assert supabase.llamadas[1][1]["p_documento_id"] == "dddddddd-0000-0000-0000-000000000001"
    assert supabase.llamadas[2][1]["p_fecha_nacimiento"] == "2012-05-02"


def test_causas_de_termino(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["causas_termino_listar"] = [
        {"codigo": "RETIRO", "descripcion": "Retiro", "manual": True, "solo_admin": False}
    ]

    respuesta = cliente.get("/api/v1/causas-termino", headers=CABECERAS)

    assert respuesta.status_code == 200
    assert respuesta.json()[0]["codigo"] == "RETIRO"


def test_sin_token_no_se_llama_a_la_base(cliente: TestClient, supabase: SupabaseFalso) -> None:
    assert cliente.get("/api/v1/estudiantes").status_code == 401
    assert supabase.llamadas == []


ANIO_ID = "eeeeeeee-0000-0000-0000-000000000002"


def test_sin_asignacion_reenvia_filtros_y_admite_sin_aula_anterior(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["estudiantes_sin_asignacion"] = {
        "anio_id": ANIO_ID,
        "fecha": "2027-03-01",
        "total": 2,
        "limite": 50,
        "desplazamiento": 0,
        "filas": [
            {
                "id": ESTUDIANTE_ID,
                "codigo": "EST-000001",
                "apellidos": "Quispe Rojas",
                "nombres": "Ana",
                "documento": {"tipo": "DNI", "numero": "01234567"},
                "situacion": "ASIGNACION_TERMINADA",
                "causa": "RETIRO",
                "causa_descripcion": "Retiro",
                "ultima_aula": {
                    "id": AULA_ID,
                    "nombre": "1.º A",
                    "anio": 2026,
                    "hasta": "2026-12-18",
                },
            },
            {
                "id": "aaaaaaaa-0000-0000-0000-000000000002",
                "codigo": "EST-000002",
                "apellidos": "Rojas",
                "nombres": "Luis",
                "documento": None,
                "situacion": "AUN_NO_ASIGNADO",
                "causa": None,
                "causa_descripcion": None,
                "ultima_aula": None,
            },
        ],
    }

    respuesta = cliente.get(
        "/api/v1/estudiantes/sin-asignacion",
        headers=CABECERAS,
        params={"anio_id": ANIO_ID, "situacion": "AUN_NO_ASIGNADO", "grado": 1},
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["filas"][0]["documento"]["numero"] == "01234567"
    assert cuerpo["filas"][1]["ultima_aula"] is None
    assert supabase.llamadas[0][:2] == (
        "estudiantes_sin_asignacion",
        {
            "p_anio_id": ANIO_ID,
            "p_fecha": None,
            "p_buscar": None,
            "p_situacion": "AUN_NO_ASIGNADO",
            "p_grado": 1,
            "p_limite": 50,
            "p_desplazamiento": 0,
        },
    )


def test_sin_asignacion_exige_el_anio_y_una_situacion_valida_sin_llamar(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    sin_anio = cliente.get("/api/v1/estudiantes/sin-asignacion", headers=CABECERAS)
    mala = cliente.get(
        "/api/v1/estudiantes/sin-asignacion",
        headers=CABECERAS,
        params={"anio_id": ANIO_ID, "situacion": "OTRA"},
    )

    assert sin_anio.status_code == 422
    assert mala.status_code == 422
    assert supabase.llamadas == []


CONTEO_MES = {
    "puntuales": 10,
    "tardanzas": 1,
    "tardanzas_justificadas": 0,
    "faltas": 1,
    "justificadas": 0,
    "pendientes": 0,
    "porcentaje": 91.7,
}


def test_calendario_del_mes_reenvia_el_mes_y_admite_otra_aula(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["estudiante_mes"] = {
        "estudiante": {
            "id": ESTUDIANTE_ID,
            "codigo": "EST-000001",
            "apellidos": "Quispe Rojas",
            "nombres": "Ana",
        },
        "aula": "1.º A",
        "anio": {"anio": 2026, "inicio": "2026-01-02", "fin": "2026-12-30"},
        "mes": "2026-11-01",
        "dias": [
            {
                "fecha": "2026-11-02",
                "estado": "PUNTUAL",
                "cierre_pendiente": False,
                "hora_ingreso": "07:40",
                "hora_salida": "13:30",
                "justificacion": None,
                "movimientos": [{"tipo": "SALIDA_TEMPORAL", "hora": "10:00"}],
            },
            # N-230: un día en un aula que no es de la tutoría del docente, sin detalle.
            {"fecha": "2026-11-03", "estado": "OTRA_AULA"},
        ],
        "resumen_mes": CONTEO_MES,
        "resumen_anio": CONTEO_MES,
    }
    con_mes = cliente.get(
        f"/api/v1/estudiantes/{ESTUDIANTE_ID}/mes?mes=2026-11-01", headers=CABECERAS
    )
    sin_mes = cliente.get(f"/api/v1/estudiantes/{ESTUDIANTE_ID}/mes", headers=CABECERAS)
    assert con_mes.status_code == 200
    assert con_mes.json()["dias"][1] == {
        "fecha": "2026-11-03",
        "estado": "OTRA_AULA",
        "cierre_pendiente": None,
        "hora_ingreso": None,
        "hora_salida": None,
        "justificacion": None,
        "movimientos": [],
    }
    assert supabase.llamadas[0][0] == "estudiante_mes"
    assert supabase.llamadas[0][1] == {"p_estudiante_id": ESTUDIANTE_ID, "p_mes": "2026-11-01"}
    assert sin_mes.status_code == 200
    assert supabase.llamadas[1][1] == {"p_estudiante_id": ESTUDIANTE_ID, "p_mes": None}


def test_calendario_del_mes_rechaza_una_fecha_invalida_sin_llamar(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = cliente.get(
        f"/api/v1/estudiantes/{ESTUDIANTE_ID}/mes?mes=noviembre", headers=CABECERAS
    )
    assert respuesta.status_code == 422
    assert supabase.llamadas == []


def test_calendario_del_mes_conserva_el_permiso_denegado_del_docente_de_curso(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["estudiante_mes"] = ApiError(
        403,
        "permiso_denegado",
        "El calendario de asistencia lo ve el tutor del aula del estudiante.",
    )
    respuesta = cliente.get(f"/api/v1/estudiantes/{ESTUDIANTE_ID}/mes", headers=CABECERAS)
    assert respuesta.status_code == 403
    assert respuesta.json()["error"]["codigo"] == "permiso_denegado"
