"""Relación diaria en Excel por hojas (F13e, N-183, RF-ASI-11).

El orden de las hojas y de los bloques lo decidió la usuaria el 24-10-2026: Puntual (al
final, marcados, los de puntualidad por confirmar), Falta (F y al final J), Tardanza (T y al
final U) y Sin ingreso registrado; dentro de cada bloque, grado, sección y apellidos.
"""

from io import BytesIO

from fastapi.testclient import TestClient
from openpyxl import load_workbook

from tests.conftest import CABECERAS, SupabaseFalso

AULA_1A = "44444444-0000-0000-0000-000000000001"
AULA_2B = "44444444-0000-0000-0000-000000000002"


def fila(n: int, apellidos: str, estado: str, grado: int = 1, seccion: str = "A") -> dict:
    return {
        "estudiante_id": f"11111111-0000-0000-0000-{n:012d}",
        "codigo": f"EST-{n:06d}",
        "apellidos": apellidos,
        "nombres": "Ana",
        "documento": {"tipo": "DNI", "numero": f"{70000000 + n}"},
        "aula_id": AULA_1A if grado == 1 else AULA_2B,
        "aula": f"{grado}.º {seccion}",
        "grado": grado,
        "seccion": seccion,
        "estado": estado,
        "origen": "QR" if estado in ("PUNTUAL", "TARDANZA") else None,
        "ingreso": (
            {"hora": "07:20:00", "origen": "QR", "registrada_en": "2026-10-20T12:20:00+00:00"}
            if estado in ("PUNTUAL", "TARDANZA", "TARDANZA_JUSTIFICADA", "PENDIENTE")
            else None
        ),
        "salida": None,
    }


RELACION = {
    "fecha": "2026-10-20",
    "generado_en": "2026-10-20T15:00:00+00:00",
    "aulas": [
        {
            "aula_id": AULA_1A,
            "aula": "1.º A",
            "grado": 1,
            "seccion": "A",
            "lectivo": True,
            "cerrada": True,
        },
        {
            "aula_id": AULA_2B,
            "aula": "2.º B",
            "grado": 2,
            "seccion": "B",
            "lectivo": True,
            "cerrada": True,
        },
    ],
    # Desordenadas a propósito: el Excel ordena por bloque, grado, sección y apellidos.
    "filas": [
        fila(1, "Zapata", "PUNTUAL", 2, "B"),
        fila(2, "Aguilar", "PUNTUAL"),
        fila(3, "Benites", "PENDIENTE"),
        fila(4, "Cruz", "JUSTIFICADA"),
        fila(5, "Díaz", "FALTA", 2, "B"),
        fila(6, "Espinoza", "FALTA"),
        fila(7, "Flores", "TARDANZA_JUSTIFICADA"),
        fila(8, "Gómez", "TARDANZA", 2, "B"),
        fila(9, "Huamán", "TARDANZA"),
        fila(10, "Ibáñez", "SIN_INGRESO"),
        fila(11, "=Juárez", "NO_LECTIVO"),
    ],
}


def test_excel_por_hojas_en_el_orden_decidido(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["relacion_diaria"] = RELACION
    respuesta = cliente.get(
        f"/api/v1/asistencia/relacion/excel?fecha=2026-10-20&aula_id={AULA_1A}", headers=CABECERAS
    )
    assert respuesta.status_code == 200
    assert respuesta.headers["cache-control"] == "no-store"
    assert respuesta.headers["content-disposition"].endswith('relacion-diaria-2026-10-20.xlsx"')
    assert supabase.llamadas[0][1] == {
        "p_fecha": "2026-10-20",
        "p_aula_id": AULA_1A,
        "p_grado": None,
    }

    libro = load_workbook(BytesIO(respuesta.content))
    assert libro.sheetnames == ["Puntual", "Falta", "Tardanza", "Sin ingreso registrado"]

    def apellidos(nombre: str) -> list[str]:
        hoja = libro[nombre]
        return [str(f[3].value) for f in hoja.iter_rows(min_row=3) if f[0].value]

    def estados(nombre: str) -> list[str]:
        hoja = libro[nombre]
        return [str(f[7].value) for f in hoja.iter_rows(min_row=3) if f[0].value]

    # Puntual: grado, sección y apellidos; «puntualidad por confirmar» al final, marcado.
    assert apellidos("Puntual") == ["Aguilar", "Zapata", "Benites"]
    assert estados("Puntual")[-1] == "Asistió, puntualidad por confirmar"
    # Falta: primero todas las F, al final las J.
    assert apellidos("Falta") == ["Espinoza", "Díaz", "Cruz"]
    assert estados("Falta") == ["Falta", "Falta", "Falta justificada"]
    # Tardanza: primero todas las T, al final las U.
    assert apellidos("Tardanza") == ["Huamán", "Gómez", "Flores"]
    assert estados("Tardanza") == ["Tardanza", "Tardanza", "Tardanza justificada"]
    # Sin ingreso: también quien tuvo día no lectivo en su aula (no se pierde a nadie).
    assert apellidos("Sin ingreso registrado") == ["Ibáñez", "'=Juárez"]

    hoja = libro["Puntual"]
    assert "Relación diaria del 20/10/2026" in str(hoja.cell(1, 1).value)
    cabecera = [c.value for c in hoja[2]]
    assert cabecera[:4] == ["N.º de carnet", "Tipo doc.", "N.º documento", "Apellidos"]
    # Sin fórmulas: todo es texto (RNF-17).
    for fila_ in hoja.iter_rows(min_row=3):
        for celda in fila_:
            assert celda.data_type in ("s", "n") or celda.value is None


def test_excel_sin_documento_para_el_docente(cliente: TestClient, supabase: SupabaseFalso) -> None:
    sin_documento = {
        **RELACION,
        "filas": [{**f, "documento": None} for f in RELACION["filas"][:2]],
    }
    supabase.respuestas["relacion_diaria"] = sin_documento
    respuesta = cliente.get("/api/v1/asistencia/relacion/excel?fecha=2026-10-20", headers=CABECERAS)
    assert respuesta.status_code == 200
    hoja = load_workbook(BytesIO(respuesta.content))["Puntual"]
    cabecera = [c.value for c in hoja[2]]
    assert "N.º documento" not in cabecera
    assert cabecera[:2] == ["N.º de carnet", "Apellidos"]
