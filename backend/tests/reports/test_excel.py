"""Excel del reporte mensual (Base §6.10.1; E-21). Datos ficticios."""

from io import BytesIO
from typing import Any

from openpyxl import load_workbook

from app.modules.reports.excel import construir_excel, nombre_archivo
from app.modules.reports.schemas import ReporteMensual

DIAS = [
    {"dia": 1, "fecha": "2026-09-01", "inicial": "M", "lectivo": True},
    {"dia": 2, "fecha": "2026-09-02", "inicial": "X", "lectivo": True},
    {"dia": 5, "fecha": "2026-09-05", "inicial": "S", "lectivo": False},
]


def _fila(orden: int, apellidos: str, celdas: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "orden": orden,
        "estudiante_id": f"11111111-0000-0000-0000-00000000000{orden}",
        "codigo": f"EST-00000{orden}",
        "apellidos": apellidos,
        "nombres": "Ana",
        "documento": {"tipo": "DNI", "numero": "70000001"},
        "celdas": celdas,
    }


def _aula(aula: str, tipo: str, version: int | None, filas: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "aula_id": "44444444-0000-0000-0000-000000000001",
        "aula": aula,
        "grado": 1,
        "grado_nombre": "PRIMERO",
        "seccion": aula[-1],
        "anio": 2026,
        "tipo": tipo,
        "version": version,
        "cerrado_en": None,
        "dias": DIAS,
        "filas": filas,
    }


def _reporte(*aulas: dict[str, Any]) -> ReporteMensual:
    return ReporteMensual.model_validate(
        {
            "mes": "2026-09-01",
            "generado_en": "2026-10-20T20:00:00+00:00",
            "institucion": {
                "numero_ie": "88021",
                "nombre_ie": "ALFONSO UGARTE",
                "codigo_modular": "1002096-0",
                "dre_codigo": "0200",
                "dre_nombre": "DRE Ancash",
                "ugel_codigo": "020018",
                "ugel_nombre": "UGEL Santa",
                "gestion": "Pública - Sector Educación",
                "nivel": "Secundaria",
                "zona_horaria": "America/Lima",
            },
            "aulas": list(aulas),
        }
    )


DEFINITIVO = _aula(
    "1.º A",
    "DEFINITIVO",
    2,
    [
        _fila(
            1,
            "=SUMA(A1)",
            [{"s": "."}, {"s": "T"}, {"s": "", "z": "NO_ACADEMICO"}],
        ),
        _fila(
            2,
            "Rojas",
            [{"s": "F"}, {"s": "", "z": "TRASLADADO"}, {"s": "", "z": "NO_ACADEMICO"}],
        ),
    ],
)
PRELIMINAR = _aula(
    "1.º B",
    "PRELIMINAR",
    None,
    [_fila(1, "Soto", [{"s": "P"}, {"s": ""}, {"s": "", "z": "NO_ACADEMICO"}])],
)


def _libro(rep: ReporteMensual) -> Any:
    return load_workbook(BytesIO(construir_excel(rep)))


def _valores(hoja: Any) -> list[Any]:
    return [c.value for fila in hoja.iter_rows() for c in fila if c.value is not None]


def test_una_hoja_por_aula_con_su_titulo() -> None:
    libro = _libro(_reporte(DEFINITIVO, PRELIMINAR))
    assert libro.sheetnames == ["1.º A", "1.º B"]
    assert libro["1.º A"]["A6"].value == "INFORME DE ASISTENCIA MENSUAL (definitivo) · Versión 2"
    assert "PRELIMINAR" in libro["1.º B"]["A6"].value


def test_encabezado_de_la_plantilla() -> None:
    valores = _valores(_libro(_reporte(DEFINITIVO))["1.º A"])
    assert "1002096-0 88021 ALFONSO UGARTE" in valores
    assert "0200-DRE Ancash / 020018-UGEL Santa" in valores
    assert "SETIEMBRE" in valores
    assert "PRIMERO" in valores
    assert "Pública - Sector Educación" in valores


def test_nombres_en_mayusculas_y_nunca_formulas() -> None:
    hoja = _libro(_reporte(DEFINITIVO))["1.º A"]
    assert hoja["B10"].value == "=SUMA(A1), ANA"
    assert hoja["B10"].data_type == "s"
    assert all(c.data_type != "f" for fila in hoja.iter_rows() for c in fila)


def test_simbolos_dias_y_sombreados() -> None:
    hoja = _libro(_reporte(DEFINITIVO))["1.º A"]
    assert [hoja.cell(8, c).value for c in (3, 4, 5)] == ["1", "2", "5"]
    assert [hoja.cell(9, c).value for c in (3, 4, 5)] == ["M", "X", "S"]
    assert [hoja.cell(10, c).value for c in (3, 4)] == [".", "T"]
    # El sábado se sombrea en toda la columna.
    assert hoja.cell(8, 5).fill.start_color.rgb.endswith("EDEDED")
    assert hoja.cell(11, 5).fill.start_color.rgb.endswith("EDEDED")
    # La fila del trasladado: color y abreviatura (no solo color, RF-REP-02).
    assert hoja.cell(11, 4).value == "TR"
    assert hoja.cell(11, 4).fill.start_color.rgb.endswith("BFBFBF")
    valores = _valores(hoja)
    assert "Leyenda" in valores and "Tardanza justificada" in valores and "Trasladado" in valores
    assert "(vacío) Día aún sin cierre" not in valores


def test_preliminar_explica_vacio_y_p() -> None:
    valores = _valores(_libro(_reporte(PRELIMINAR))["1.º B"])
    assert "(vacío) Día aún sin cierre" in valores
    assert "Presencia sin puntualidad" in valores


def test_pagina_a4_horizontal_y_pie_en_hora_de_lima() -> None:
    hoja = _libro(_reporte(DEFINITIVO))["1.º A"]
    assert hoja.page_setup.orientation == "landscape"
    assert int(hoja.page_setup.paperSize) == 9  # A4
    assert hoja.page_setup.fitToWidth == 1
    assert "Generado el: 20/10/2026 15:00:00" in _valores(hoja)


def test_solo_el_encabezado_queda_fijo_en_pantalla() -> None:
    # N-40: en el teléfono, la columna de nombres fija tapaba las casillas.
    hoja = _libro(_reporte(DEFINITIVO))["1.º A"]
    assert hoja.freeze_panes == "A10"
    # El impreso no cambia: el encabezado se repite en cada página.
    assert hoja.print_title_rows == "$8:$9"


def test_nombre_del_archivo() -> None:
    assert nombre_archivo(_reporte(DEFINITIVO), "AULA") == "informe-asistencia-2026-09-1A-v2.xlsx"
    assert (
        nombre_archivo(_reporte(DEFINITIVO, PRELIMINAR), "GRADO")
        == "informe-asistencia-2026-09-1grado-PRELIMINAR.xlsx"
    )
