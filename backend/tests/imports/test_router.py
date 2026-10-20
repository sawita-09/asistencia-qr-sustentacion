"""Contrato HTTP de la importación: el PDF se lee en la API y la base recibe filas
y huella. Las reglas se prueban con pgTAP (17_importacion_de_nominas)."""

import hashlib
import json
from typing import Any

from fastapi.testclient import TestClient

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
    nombre, parametros, _ = supabase.llamadas[0]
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
    assert supabase.llamadas == []


def test_conteo_distinto_del_resumen_no_llega_a_la_base(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    respuesta = _subir(
        cliente, "/api/v1/importaciones/vista-previa", generar([ANA, LUIS], resumen=(1, 2, 3))
    )

    assert respuesta.status_code == 422
    assert respuesta.json()["error"]["codigo"] == "conteo_no_coincide"
    assert supabase.llamadas == []


def test_archivo_de_mas_de_5_mib(cliente: TestClient, supabase: SupabaseFalso) -> None:
    respuesta = _subir(
        cliente, "/api/v1/importaciones/vista-previa", b"%PDF-" + b"0" * (5 * 1024 * 1024)
    )

    assert respuesta.status_code == 413
    assert supabase.llamadas == []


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
    nombre, parametros, _ = supabase.llamadas[0]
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
    assert supabase.llamadas == []


def test_sin_token_no_se_procesa(cliente: TestClient, supabase: SupabaseFalso) -> None:
    respuesta = cliente.post(
        "/api/v1/importaciones/vista-previa",
        data={"aula_id": AULA_ID},
        files={"archivo": ("nomina.pdf", generar([ANA]), "application/pdf")},
    )

    assert respuesta.status_code == 401
    assert supabase.llamadas == []
