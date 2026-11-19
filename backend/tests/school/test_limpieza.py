"""Contrato HTTP de la limpieza de años cerrados (RF-DAT-01, N-191) y del aviso del
límite (N-192). Las reglas se prueban con pgTAP; aquí, parámetros, la exportación
ZIP con su huella y la validación de la entrada."""

import hashlib
import json
from io import BytesIO
from typing import Any
from zipfile import ZipFile

from fastapi.testclient import TestClient

from tests.conftest import CABECERAS, SupabaseFalso
from tests.reports.test_router import DATOS
from tests.school.test_router import ANIO, AULA

OP = "99999999-0000-0000-0000-000000000001"
EXP = "eeeeeeee-0000-0000-0000-000000000001"
CERRADO = {**ANIO, "estado": "CERRADO", "inicio": "2024-03-01", "fin": "2024-04-30", "anio": 2024}
VISTA_PREVIA = {
    "anio": {**CERRADO, "limpiado_en": None, "limpiado_por": None, "exportacion_id": None},
    "elegible": True,
    "motivo_no_elegible": None,
    "cerrados_posteriores": 2,
    "requeridos": 2,
    "por_borrar": {"hechos": 120, "estados": 118, "cierres_diarios": 40, "justificaciones": 3},
    "por_seudonimizar": 60,
    "se_conservan": {"estudiantes": 30, "cierres_mensuales": 2, "aulas": 1},
    "exportaciones": [
        {
            "id": EXP,
            "huella": "ab" * 32,
            "bytes": 12345,
            "archivos": 2,
            "generada_por": "aaaaaaaa-0000-0000-0000-000000000001",
            "generada_en": "2026-10-29T12:00:00+00:00",
        }
    ],
}


def _llamada(supabase: SupabaseFalso, nombre: str) -> dict[str, Any]:
    return next(p for n, p, _ in supabase.llamadas if n == nombre)


def test_vista_previa(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["anio_limpieza_vista_previa"] = VISTA_PREVIA
    respuesta = cliente.get(f"/api/v1/anios/{ANIO['id']}/limpieza", headers=CABECERAS)
    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["elegible"] is True
    assert cuerpo["por_borrar"]["hechos"] == 120
    assert cuerpo["exportaciones"][0]["huella"] == "ab" * 32
    assert _llamada(supabase, "anio_limpieza_vista_previa") == {"p_anio_id": ANIO["id"]}


def test_exportacion_genera_zip_y_registra_su_huella(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["anios_listar"] = [CERRADO]
    supabase.respuestas["aulas_listar"] = [AULA]
    meses_pedidos: list[str] = []

    def reporte(parametros: dict[str, Any]) -> dict[str, Any]:
        meses_pedidos.append(parametros["p_mes"])
        return {**DATOS, "mes": parametros["p_mes"]}

    supabase.respuestas["reporte_mensual"] = reporte
    supabase.respuestas["exportacion_anio_registrar"] = lambda p: {
        "id": EXP,
        "anio_id": p["p_anio_id"],
        "huella": p["p_huella"],
        "bytes": p["p_bytes"],
        "archivos": len(p["p_archivos"]),
        "generada_en": "2026-10-29T12:00:00+00:00",
    }

    respuesta = cliente.post(
        f"/api/v1/anios/{ANIO['id']}/exportacion", headers=CABECERAS, json={"operation_id": OP}
    )
    assert respuesta.status_code == 200
    assert respuesta.headers["content-type"] == "application/zip"
    assert respuesta.headers["cache-control"] == "no-store"
    assert respuesta.headers["x-exportacion-id"] == EXP
    huella = hashlib.sha256(respuesta.content).hexdigest()
    assert respuesta.headers["x-huella-sha256"] == huella
    assert f"exportacion-anio-2024-{huella[:8]}.zip" in respuesta.headers["content-disposition"]

    # Un Excel por aula y mes del año (marzo y abril de 2024) más el resumen.
    assert meses_pedidos == ["2024-03-01", "2024-04-01"]
    assert _llamada(supabase, "reporte_mensual") == {
        "p_mes": "2024-03-01",
        "p_alcance": "AULA",
        "p_aula_id": AULA["id"],
        "p_grado": None,
    }
    with ZipFile(BytesIO(respuesta.content)) as zip_:
        nombres = sorted(zip_.namelist())
        assert nombres == [
            "informe-asistencia-2024-03-1A-v2.xlsx",
            "informe-asistencia-2024-04-1A-v2.xlsx",
            "resumen.json",
        ]
        resumen = json.loads(zip_.read("resumen.json"))
        assert resumen["anio"] == 2024
        assert [a["archivo"] for a in resumen["archivos"]] == nombres[:2]
        for archivo in resumen["archivos"]:
            assert archivo["huella"] == hashlib.sha256(zip_.read(archivo["archivo"])).hexdigest()

    # La huella registrada es la del ZIP entregado, con su tamaño y su lista de archivos.
    registro = _llamada(supabase, "exportacion_anio_registrar")
    assert registro["p_operation_id"] == OP
    assert registro["p_anio_id"] == ANIO["id"]
    assert registro["p_huella"] == huella
    assert registro["p_bytes"] == len(respuesta.content)
    assert [a["archivo"] for a in registro["p_archivos"]] == nombres[:2]


def test_exportacion_omite_meses_sin_reporte(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["anios_listar"] = [CERRADO]
    supabase.respuestas["aulas_listar"] = [AULA]
    supabase.respuestas["reporte_mensual"] = lambda p: (
        {**DATOS, "mes": p["p_mes"]} if p["p_mes"] == "2024-04-01" else {**DATOS, "aulas": []}
    )
    supabase.respuestas["exportacion_anio_registrar"] = lambda p: {
        "id": EXP,
        "anio_id": p["p_anio_id"],
        "huella": p["p_huella"],
        "bytes": p["p_bytes"],
        "archivos": len(p["p_archivos"]),
        "generada_en": "2026-10-29T12:00:00+00:00",
    }
    respuesta = cliente.post(
        f"/api/v1/anios/{ANIO['id']}/exportacion", headers=CABECERAS, json={"operation_id": OP}
    )
    assert respuesta.status_code == 200
    with ZipFile(BytesIO(respuesta.content)) as zip_:
        assert sorted(zip_.namelist()) == ["informe-asistencia-2024-04-1A-v2.xlsx", "resumen.json"]


def test_exportacion_de_un_anio_inexistente(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["anios_listar"] = [CERRADO]
    respuesta = cliente.post(
        "/api/v1/anios/aaaaaaaa-0000-0000-0000-000000000099/exportacion",
        headers=CABECERAS,
        json={"operation_id": OP},
    )
    assert respuesta.status_code == 404
    assert "exportacion_anio_registrar" not in supabase.nombres_llamados()


def test_limpiar_exige_motivo_y_declaracion_de_archivo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    ruta = f"/api/v1/anios/{ANIO['id']}/limpiar"
    sin_declaracion = cliente.post(
        ruta,
        headers=CABECERAS,
        json={"operation_id": OP, "exportacion_id": EXP, "motivo": "Política"},
    )
    assert sin_declaracion.status_code == 422
    no_archivada = cliente.post(
        ruta,
        headers=CABECERAS,
        json={"operation_id": OP, "exportacion_id": EXP, "motivo": "Política", "archivada": False},
    )
    assert no_archivada.status_code == 422
    sin_motivo = cliente.post(
        ruta, headers=CABECERAS, json={"operation_id": OP, "exportacion_id": EXP, "archivada": True}
    )
    assert sin_motivo.status_code == 422
    assert "anio_limpiar" not in supabase.nombres_llamados()


def test_limpiar(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["anio_limpiar"] = {
        "anio": {
            **CERRADO,
            "limpiado_en": "2026-10-29T12:30:00+00:00",
            "limpiado_por": "aaaaaaaa-0000-0000-0000-000000000001",
            "exportacion_id": EXP,
        },
        "borrado": {"hechos": 120, "estados": 118},
        "seudonimizadas": 60,
        "resumen_filas": 2,
        "exportacion_id": EXP,
    }
    respuesta = cliente.post(
        f"/api/v1/anios/{ANIO['id']}/limpiar",
        headers=CABECERAS,
        json={
            "operation_id": OP,
            "exportacion_id": EXP,
            "motivo": "Política de conservación ratificada",
            "archivada": True,
        },
    )
    assert respuesta.status_code == 200
    assert respuesta.json()["seudonimizadas"] == 60
    assert respuesta.json()["anio"]["limpiado_en"] is not None
    assert _llamada(supabase, "anio_limpiar") == {
        "p_operation_id": OP,
        "p_anio_id": ANIO["id"],
        "p_exportacion_id": EXP,
        "p_motivo": "Política de conservación ratificada",
    }


def test_almacenamiento(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["almacenamiento"] = {
        "bytes": 367001600,
        "limite_bytes": 524288000,
        "porcentaje": 70.0,
        "umbral_porcentaje": 70,
        "encima": True,
        "medido_en": "2026-10-29T08:45:00+00:00",
    }
    respuesta = cliente.get("/api/v1/institucion/almacenamiento", headers=CABECERAS)
    assert respuesta.status_code == 200
    assert respuesta.json()["porcentaje"] == 70.0
    assert respuesta.json()["encima"] is True
    assert _llamada(supabase, "almacenamiento") == {}


def test_conservacion_pasa_el_valor_y_el_motivo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["conservacion_establecer"] = {"anios_cerrados_conservados": 1}
    respuesta = cliente.put(
        "/api/v1/institucion/conservacion",
        json={"anios": 1, "motivo": "Decisión de la Dirección"},
        headers=CABECERAS,
    )
    assert respuesta.status_code == 200
    assert respuesta.json() == {"anios_cerrados_conservados": 1}
    assert _llamada(supabase, "conservacion_establecer") == {
        "p_anios": 1,
        "p_motivo": "Decisión de la Dirección",
    }


def test_conservacion_rechaza_valores_fuera_de_rango(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    for anios in (-1, 3):
        respuesta = cliente.put(
            "/api/v1/institucion/conservacion",
            json={"anios": anios, "motivo": "Decisión de la Dirección"},
            headers=CABECERAS,
        )
        assert respuesta.status_code == 422
    assert not [n for n, _, _ in supabase.llamadas if n == "conservacion_establecer"]
