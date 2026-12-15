"""Contrato HTTP de la importación: el PDF se lee en la API y la base recibe filas
y huella. Las reglas se prueban con pgTAP (17_importacion_de_nominas)."""

import hashlib
import json
import tempfile
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.errors import ApiError
from app.modules.imports.router import MAX_CUERPO
from tests.conftest import CABECERAS, SupabaseFalso
from tests.imports.nomina_sintetica import ANA, IVAN, LUIS, generar

AULA_ID = "bbbbbbbb-0000-0000-0000-000000000001"
OP = "11111111-2222-3333-4444-555555555555"
AULA = {
    "id": AULA_ID,
    "anio_id": "aaaaaaaa-0000-0000-0000-000000000026",
    "anio": 2026,
    "grado": 5,
    "grado_nombre": "QUINTO",
    "seccion": "A",
    "nombre": "5.º A",
    "estado": "ACTIVA",
    "creada_en": "2026-10-19T20:00:00+00:00",
}


@pytest.fixture(autouse=True)
def _sesion_de_administrador(supabase: SupabaseFalso) -> None:
    # Antes de leer el PDF la API comprueba la sesión y el rol con «mi_cuenta».
    supabase.respuestas["mi_cuenta"] = {"roles": ["ADMIN"]}


def _vista(parametros: dict[str, Any]) -> dict[str, Any]:
    return {
        "aula": AULA,
        "fecha_propuesta": "2026-03-16",
        "conteos": {"VALIDA": len(parametros["p_filas"])},
        "filas": [
            {
                "orden": f["orden"],
                "clasificacion": "VALIDA",
                "accion": "REGISTRAR",
                "motivo": None,
                "mensaje": None,
                "estudiante": None,
                "datos": {
                    "apellidos": f["apellidos"],
                    "nombres": f["nombres"],
                    "tipo_documento": f["tipo_documento"],
                    "numero_documento": f["numero_documento"],
                    "fecha_nacimiento": f["fecha_nacimiento"],
                    "situacion": f["situacion"],
                },
                "repetida_en": f["repetida_en"],
            }
            for f in parametros["p_filas"]
        ],
    }


def _subir(cliente: TestClient, ruta: str, contenido: bytes, **campos: str) -> Any:
    return cliente.post(
        ruta,
        headers=CABECERAS,
        data={"aula_id": AULA_ID, **campos},
        files={"archivo": ("nomina.pdf", contenido, "application/pdf")},
    )


def test_vista_previa_lee_el_pdf_y_envia_filas_y_encabezado(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["importacion_previsualizar"] = _vista
    pdf = generar([ANA, LUIS, IVAN])

    respuesta = _subir(cliente, "/api/v1/importaciones/vista-previa", pdf)

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["huella"] == hashlib.sha256(pdf).hexdigest()
    assert cuerpo["resumen"] == {
        "hombres": 2,
        "mujeres": 1,
        "total": 3,
        "repetidas": 0,
        "paginas": 1,
    }
    nombre, parametros, _ = supabase.llamadas[1]
    assert nombre == "importacion_previsualizar"
    assert parametros["p_aula_id"] == AULA_ID
    assert parametros["p_encabezado"]["grado"] == "5"
    assert parametros["p_encabezado"]["inicio"] == "2026-03-16"
    assert [f["numero_documento"] for f in parametros["p_filas"]] == [
        "01234567",
        "07654321",
        "00000000000777",
    ]
    assert parametros["p_filas"][0]["fecha_nacimiento"] == "2012-05-01"


def test_un_archivo_que_no_es_pdf_se_rechaza_sin_llamar_a_la_base(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = _subir(cliente, "/api/v1/importaciones/vista-previa", b"PK\x03\x04 hoja")

    assert respuesta.status_code == 422
    assert respuesta.json()["error"]["codigo"] == "formato_no_admitido"
    assert supabase.nombres_llamados() == ["mi_cuenta"]


def test_conteo_distinto_del_resumen_no_llega_a_la_base(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = _subir(
        cliente, "/api/v1/importaciones/vista-previa", generar([ANA, LUIS], resumen=(1, 2, 3))
    )

    assert respuesta.status_code == 422
    assert respuesta.json()["error"]["codigo"] == "conteo_no_coincide"
    assert supabase.nombres_llamados() == ["mi_cuenta"]


def test_un_pdf_con_forma_rara_da_422_y_no_500(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    rara = generar([ANA, LUIS], extras=((19, 251.0, "X"),))

    respuesta = _subir(cliente, "/api/v1/importaciones/vista-previa", rara)

    assert respuesta.status_code == 422
    assert respuesta.json()["error"]["codigo"] == "nomina_incompatible"
    assert supabase.nombres_llamados() == ["mi_cuenta"]


def test_archivo_de_mas_de_5_mib(cliente: TestClient, supabase: SupabaseFalso) -> None:
    respuesta = _subir(
        cliente, "/api/v1/importaciones/vista-previa", b"%PDF-" + b"0" * (5 * 1024 * 1024)
    )

    assert respuesta.status_code == 413
    assert supabase.nombres_llamados() == ["mi_cuenta"]


def test_un_content_length_de_mas_se_rechaza_sin_recibir_el_cuerpo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    # El cuerpo real es pequeño: si se leyera, daría otro error. Solo cuenta la cabecera.
    respuesta = cliente.post(
        "/api/v1/importaciones/vista-previa",
        headers={**CABECERAS, "Content-Length": str(MAX_CUERPO + 1)},
        content=b"x" * 10,
    )

    assert respuesta.status_code == 413
    assert respuesta.json()["error"]["codigo"] == "archivo_demasiado_grande"
    assert respuesta.headers["X-Request-ID"]
    assert supabase.nombres_llamados() == []  # ni siquiera se comprobó la sesión


def test_un_envio_por_trozos_de_mas_se_corta_al_pasar_el_tope(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    def trozos() -> Iterator[bytes]:
        for _ in range(7):
            yield b"0" * (1024 * 1024)

    respuesta = cliente.post(
        "/api/v1/importaciones/vista-previa",
        headers={**CABECERAS, "Content-Type": "multipart/form-data; boundary=xyz"},
        content=trozos(),
    )

    assert respuesta.status_code == 413
    assert respuesta.json()["error"]["codigo"] == "archivo_demasiado_grande"
    assert supabase.nombres_llamados() == []


def test_el_tope_no_toca_otras_rutas(cliente: TestClient) -> None:
    respuesta = cliente.get("/api/v1/health", headers={"Content-Length": str(MAX_CUERPO + 1)})

    assert respuesta.status_code != 413


def test_una_nomina_de_mas_de_1_mib_no_pasa_por_un_temporal_en_disco(
    cliente: TestClient, supabase: SupabaseFalso, monkeypatch: pytest.MonkeyPatch
) -> None:
    def a_disco(self: object) -> None:
        raise AssertionError("el archivo pasó a un temporal en disco")

    monkeypatch.setattr(tempfile.SpooledTemporaryFile, "rollover", a_disco)
    # 3 MiB con forma de PDF (dañado): se recibe entero en memoria y se rechaza al leerlo.
    respuesta = _subir(
        cliente, "/api/v1/importaciones/vista-previa", b"%PDF-1.4\n" + b"0" * (3 * 1024 * 1024)
    )

    assert respuesta.status_code == 422
    assert respuesta.json()["error"]["codigo"] == "pdf_danado"


def test_confirmar_vuelve_a_leer_el_pdf_y_envia_la_seleccion(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["importacion_confirmar"] = {
        "lote_id": "cccccccc-0000-0000-0000-000000000001",
        "aula": AULA,
        "resumen": {
            "filas": 3,
            "total_nomina": 3,
            "registradas": 1,
            "incorporadas": 0,
            "omitidas": 2,
            "casos_revision": 0,
        },
        "filas": [
            {
                "orden": 1,
                "resultado": "REGISTRADA",
                "clasificacion": "VALIDA",
                "estudiante": {
                    "id": "dddddddd-0000-0000-0000-000000000001",
                    "codigo": "EST-000001",
                    "apellidos": "QUISPE ROJAS",
                    "nombres": "Ana Lucía",
                },
            }
        ],
    }
    pdf = generar([ANA, LUIS, IVAN])
    seleccion = json.dumps([{"orden": 1, "fecha_efectiva": "2026-03-16"}])

    respuesta = _subir(cliente, "/api/v1/importaciones", pdf, operation_id=OP, seleccion=seleccion)

    assert respuesta.status_code == 201
    assert respuesta.json()["resumen"]["registradas"] == 1
    nombre, parametros, _ = supabase.llamadas[1]
    assert nombre == "importacion_confirmar"
    assert parametros["p_operation_id"] == OP
    assert parametros["p_huella"] == hashlib.sha256(pdf).hexdigest()
    assert parametros["p_seleccion"] == [{"orden": 1, "fecha_efectiva": "2026-03-16"}]
    assert len(parametros["p_filas"]) == 3
    assert parametros["p_resumen"]["total"] == 3


def test_seleccion_mal_formada_no_lee_ni_llama(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = _subir(
        cliente,
        "/api/v1/importaciones",
        generar([ANA]),
        operation_id=OP,
        seleccion='[{"orden": "uno"}]',
    )

    assert respuesta.status_code == 422
    assert supabase.nombres_llamados() == ["mi_cuenta"]


def test_sin_token_no_se_procesa(cliente: TestClient, supabase: SupabaseFalso) -> None:
    respuesta = cliente.post(
        "/api/v1/importaciones/vista-previa",
        data={"aula_id": AULA_ID},
        files={"archivo": ("nomina.pdf", generar([ANA]), "application/pdf")},
    )

    assert respuesta.status_code == 401
    assert supabase.llamadas == []


# --- Compensar un lote (RF-IMP-09) ---------------------------------------------------------------

LOTE_ID = "abababab-0000-0000-0000-000000000001"
OP_COMPENSAR = "22222222-3333-4444-5555-666666666666"
VISTA_COMPENSACION: dict[str, Any] = {
    "lote": {
        "id": LOTE_ID,
        "creado_en": "2026-10-20T13:00:00Z",
        "autor": "Auxiliar Prueba",
        "aula": "5.º A",
        "anio": 2026,
    },
    "compensacion": None,
    "filas": [
        {
            "orden": 1,
            "resultado": "REGISTRADA",
            "estudiante": {
                "id": "aaaaaaaa-0000-0000-0000-000000000001",
                "codigo": "EST-000001",
                "apellidos": "QUISPE",
                "nombres": "Ana",
            },
            "asignacion": {
                "id": "cccccccc-0000-0000-0000-000000000001",
                "inicio": "2026-03-16",
                "fin": "2026-12-18",
            },
            "dependencias": {
                "ingresos": 0,
                "regularizaciones": 0,
                "justificaciones": 1,
                "meses_cerrados": ["2026-04"],
                "movimiento_posterior": False,
                "dias_derivados": 2,
                "bloqueada": True,
            },
        }
    ],
    "bloqueadas": 1,
    "compensable": False,
}


def test_vista_de_compensacion_conserva_las_dependencias(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["lote_compensacion_vista_previa"] = VISTA_COMPENSACION

    respuesta = cliente.get(
        f"/api/v1/importaciones/lotes/{LOTE_ID}/compensacion", headers=CABECERAS
    )

    assert respuesta.status_code == 200
    dependencias = respuesta.json()["filas"][0]["dependencias"]
    assert dependencias["meses_cerrados"] == ["2026-04"]
    assert dependencias["bloqueada"] is True
    assert supabase.llamadas[0][:2] == ("lote_compensacion_vista_previa", {"p_lote_id": LOTE_ID})


def test_compensar_reenvia_la_clave_y_el_motivo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["lote_compensar"] = {
        **VISTA_COMPENSACION,
        "filas": [
            {**VISTA_COMPENSACION["filas"][0], "asignacion": None, "dependencias": None},
        ],
        "bloqueadas": 0,
        "compensacion": {
            "id": "dededede-0000-0000-0000-000000000001",
            "creada_en": "2026-10-20T14:00:00Z",
            "por": "Directora Prueba",
            "motivo": "Aula equivocada",
            "resumen": {"asignaciones_anuladas": 1, "dias_recalculados": 2, "casos_descartados": 0},
        },
        "resultado": {"asignaciones_anuladas": 1, "dias_recalculados": 2, "casos_descartados": 0},
    }

    respuesta = cliente.post(
        f"/api/v1/importaciones/lotes/{LOTE_ID}/compensacion",
        headers=CABECERAS,
        json={"operation_id": OP_COMPENSAR, "motivo": "  Aula equivocada  "},
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["resultado"]["asignaciones_anuladas"] == 1
    assert supabase.llamadas[0][:2] == (
        "lote_compensar",
        {"p_operation_id": OP_COMPENSAR, "p_lote_id": LOTE_ID, "p_motivo": "Aula equivocada"},
    )


def test_compensar_exige_motivo_y_no_acepta_campos_de_mas(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    sin_motivo = cliente.post(
        f"/api/v1/importaciones/lotes/{LOTE_ID}/compensacion",
        headers=CABECERAS,
        json={"operation_id": OP_COMPENSAR, "motivo": "x"},
    )
    de_mas = cliente.post(
        f"/api/v1/importaciones/lotes/{LOTE_ID}/compensacion",
        headers=CABECERAS,
        json={"operation_id": OP_COMPENSAR, "motivo": "Aula equivocada", "forzar": True},
    )

    assert sin_motivo.status_code == 422
    assert de_mas.status_code == 422
    assert supabase.llamadas == []


def test_listar_lotes_reenvia_el_anio_y_la_pagina(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["lotes_importacion_listar"] = {
        "total": 1,
        "limite": 20,
        "desplazamiento": 0,
        "filas": [
            {
                "id": LOTE_ID,
                "creado_en": "2026-10-20T13:00:00Z",
                "autor": "Auxiliar Prueba",
                "aula": "5.º A",
                "anio": 2026,
                "registradas": 2,
                "incorporadas": 1,
                "omitidas": 0,
                "compensacion": None,
            }
        ],
    }
    anio = "eeeeeeee-0000-0000-0000-000000000001"

    respuesta = cliente.get(
        "/api/v1/importaciones/lotes", headers=CABECERAS, params={"anio_id": anio, "limite": 20}
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["filas"][0]["registradas"] == 2
    assert supabase.llamadas[0][:2] == (
        "lotes_importacion_listar",
        {"p_anio_id": anio, "p_limite": 20, "p_desplazamiento": 0},
    )


# --- La sesión y el rol se comprueban antes de abrir el PDF (revisión del 12-12-2026) ------------


def _no_debe_leerse(_: bytes) -> None:
    raise AssertionError("el PDF se leyó antes de comprobar la sesión")


@pytest.mark.parametrize("ruta", ["/api/v1/importaciones/vista-previa", "/api/v1/importaciones"])
def test_con_un_token_que_la_base_rechaza_el_pdf_no_se_lee(
    ruta: str, cliente: TestClient, supabase: SupabaseFalso, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("app.modules.imports.router.leer_nomina", _no_debe_leerse)
    supabase.respuestas["mi_cuenta"] = ApiError(401, "sesion_invalida", "Inicia sesión.")

    respuesta = _subir(cliente, ruta, generar([ANA]), operation_id=OP, seleccion="[]")

    assert respuesta.status_code == 401
    assert supabase.nombres_llamados() == ["mi_cuenta"]


@pytest.mark.parametrize("roles", [[], ["DOCENTE"]])
def test_una_cuenta_que_no_importa_no_hace_leer_el_pdf(
    roles: list[str], cliente: TestClient, supabase: SupabaseFalso, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Una cuenta de familia (sin roles) o un docente tienen sesión válida, pero no importan.
    monkeypatch.setattr("app.modules.imports.router.leer_nomina", _no_debe_leerse)
    supabase.respuestas["mi_cuenta"] = {"roles": roles}

    respuesta = _subir(cliente, "/api/v1/importaciones/vista-previa", generar([ANA]))

    assert respuesta.status_code == 403
    assert respuesta.json()["error"]["codigo"] == "permiso_denegado"
    assert supabase.nombres_llamados() == ["mi_cuenta"]
