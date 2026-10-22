"""Excel del reporte mensual según la plantilla de los auxiliares (Base §6.10.1).

- Una hoja por aula (N-31), A4 horizontal ajustado al ancho (N-32).
- Símbolos . F T J U (P y vacío solo en el preliminar, N-29); sin totales.
- Columnas de días no académicos y filas fuera de la asignación sombreadas, con
  una abreviatura en la primera celda para no depender solo del color (RF-REP-02).
- Todo texto se escribe como texto: nunca una fórmula (RNF-17, E-21).
"""

from io import BytesIO
from zoneinfo import ZoneInfo

from openpyxl import Workbook
from openpyxl.cell.cell import Cell, MergedCell
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.properties import PageSetupProperties
from openpyxl.worksheet.worksheet import Worksheet

from app.modules.reports.schemas import AulaReporte, Institucion, ReporteMensual

MESES = [
    "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
    "JULIO", "AGOSTO", "SETIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE",
]  # fmt: skip

# Tonos de gris de la leyenda; fallecido en negro (texto blanco).
RELLENO = {
    "NO_ACADEMICO": "EDEDED",
    "SIN_MATRICULA": "D9D9D9",
    "TRASLADADO": "BFBFBF",
    "RETIRADO": "A6A6A6",
    "FALLECIDO": "000000",
}
ABREVIATURA = {"SIN_MATRICULA": "SM", "TRASLADADO": "TR", "RETIRADO": "RE", "FALLECIDO": "FA"}
LEYENDA_SOMBRAS = [
    ("NO_ACADEMICO", "", "Día no académico"),
    ("SIN_MATRICULA", "SM", "Sin matrícula"),
    ("TRASLADADO", "TR", "Trasladado"),
    ("RETIRADO", "RE", "Retirado"),
    ("FALLECIDO", "FA", "Fallecido"),
]
LEYENDA_SIMBOLOS = [
    (".", "Asistió"),
    ("F", "Faltó"),
    ("T", "Tardanza"),
    ("J", "Falta justificada"),
    ("U", "Tardanza justificada"),
]
LEYENDA_PRELIMINAR = [("", "(vacío) Día aún sin cierre"), ("P", "Presencia sin puntualidad")]

FILA_TITULO = 6
FILA_CABECERA = 8
FILA_INICIALES = 9
PRIMERA_FILA = 10
FINO = Side(style="thin", color="808080")
BORDE = Border(left=FINO, right=FINO, top=FINO, bottom=FINO)
CENTRO = Alignment(horizontal="center", vertical="center")


def _texto(celda: Cell | MergedCell, valor: str) -> Cell | MergedCell:
    """Escribe siempre texto: un valor que empieza con «=» no se vuelve fórmula (E-21)."""
    celda.value = valor
    celda.data_type = "s"
    return celda


def _relleno(color: str) -> PatternFill:
    return PatternFill("solid", start_color=color, end_color=color)


def _par(hoja: Worksheet, fila: int, col: int, hasta: int, etiqueta: str, valor: str) -> None:
    _texto(hoja.cell(fila, col), etiqueta).font = Font(bold=True, size=9)
    hoja.cell(fila, col).border = BORDE
    _texto(hoja.cell(fila, col + 1), valor).font = Font(size=9)
    hoja.merge_cells(start_row=fila, start_column=col + 1, end_row=fila, end_column=hasta)
    for c in range(col + 1, hasta + 1):
        hoja.cell(fila, c).border = BORDE


def titulo_hoja(aula: AulaReporte) -> str:
    """Nombre de la pestaña: el aula (sin los caracteres que Excel no admite)."""
    limpio = "".join(ch for ch in aula.aula if ch not in "[]:*?/\\")
    return limpio[:31] or "Aula"


def _hoja(hoja: Worksheet, rep: ReporteMensual, aula: AulaReporte) -> None:
    inst: Institucion = rep.institucion
    ndias = len(aula.dias)
    ultima = 2 + ndias
    mitad = 2 + max(ndias // 2, 1)

    _par(hoja, 1, 2, mitad, "C.M./I.E.", f"{inst.codigo_modular} {inst.numero_ie} {inst.nombre_ie}")
    _par(
        hoja,
        1,
        mitad + 1,
        ultima,
        "DRE/UGEL",
        f"{inst.dre_codigo}-{inst.dre_nombre} / {inst.ugel_codigo}-{inst.ugel_nombre}",
    )
    _par(hoja, 2, 2, mitad, "Año", str(aula.anio))
    _par(hoja, 2, mitad + 1, ultima, "Mes", MESES[rep.mes.month - 1])
    _par(hoja, 3, 2, mitad, "Gestión", inst.gestion)
    _par(hoja, 3, mitad + 1, ultima, "Nivel", inst.nivel)
    _par(hoja, 4, 2, mitad, "Grado Esc.", aula.grado_nombre.upper())
    _par(hoja, 4, mitad + 1, ultima, "Sección", aula.seccion)

    definitivo = aula.tipo == "DEFINITIVO"
    titulo = "INFORME DE ASISTENCIA MENSUAL " + (
        f"(definitivo) · Versión {aula.version}" if definitivo else "(preliminar) · PRELIMINAR"
    )
    _texto(hoja.cell(FILA_TITULO, 1), titulo).font = Font(bold=True, size=12)
    hoja.cell(FILA_TITULO, 1).alignment = CENTRO
    hoja.merge_cells(start_row=FILA_TITULO, start_column=1, end_row=FILA_TITULO, end_column=ultima)

    _texto(hoja.cell(FILA_CABECERA, 1), "#")
    _texto(hoja.cell(FILA_CABECERA, 2), "NOMBRES")
    hoja.merge_cells(start_row=FILA_CABECERA, start_column=1, end_row=FILA_INICIALES, end_column=1)
    hoja.merge_cells(start_row=FILA_CABECERA, start_column=2, end_row=FILA_INICIALES, end_column=2)
    for i, dia in enumerate(aula.dias):
        col = 3 + i
        _texto(hoja.cell(FILA_CABECERA, col), str(dia.dia))
        _texto(hoja.cell(FILA_INICIALES, col), dia.inicial)
        hoja.column_dimensions[get_column_letter(col)].width = 3.2
    for fila in (FILA_CABECERA, FILA_INICIALES):
        for col in range(1, ultima + 1):
            celda = hoja.cell(fila, col)
            celda.font = Font(bold=True, size=9)
            celda.alignment = CENTRO
            celda.border = BORDE
            dia_col = aula.dias[col - 3] if col >= 3 else None
            if dia_col and not dia_col.lectivo:
                celda.fill = _relleno(RELLENO["NO_ACADEMICO"])

    for n, est in enumerate(aula.filas):
        fila = PRIMERA_FILA + n
        hoja.cell(fila, 1).value = est.orden
        _texto(hoja.cell(fila, 2), f"{est.apellidos}, {est.nombres}".upper())
        anterior = None
        for i, c in enumerate(est.celdas):
            celda = hoja.cell(fila, 3 + i)
            texto = c.s
            # La primera celda de cada tramo sombreado lleva su abreviatura (no solo color).
            if c.z in ABREVIATURA and c.z != anterior:
                texto = ABREVIATURA[c.z]
            _texto(celda, texto)
            celda.alignment = CENTRO
            if c.z:
                celda.fill = _relleno(RELLENO[c.z])
                if c.z == "FALLECIDO":
                    celda.font = Font(color="FFFFFF", size=7)
                elif c.z in ABREVIATURA:
                    celda.font = Font(color="404040", size=7)
            anterior = c.z
        for col in range(1, ultima + 1):
            hoja.cell(fila, col).border = BORDE
        hoja.cell(fila, 1).alignment = CENTRO
        hoja.cell(fila, 2).font = Font(size=9)

    fila = PRIMERA_FILA + len(aula.filas) + 1
    _texto(hoja.cell(fila, 2), "Leyenda").font = Font(bold=True, size=9)
    simbolos = LEYENDA_SIMBOLOS + ([] if definitivo else LEYENDA_PRELIMINAR)
    for k, (simbolo, significado) in enumerate(simbolos):
        _texto(hoja.cell(fila + 1 + k, 1), simbolo).alignment = CENTRO
        _texto(hoja.cell(fila + 1 + k, 2), significado).font = Font(size=9)
    for k, (sombra, abrev, significado) in enumerate(LEYENDA_SOMBRAS):
        muestra = hoja.cell(fila + 1 + k, 4)
        _texto(muestra, abrev).fill = _relleno(RELLENO[sombra])
        muestra.alignment = CENTRO
        if sombra == "FALLECIDO":
            muestra.font = Font(color="FFFFFF", size=7)
        _texto(hoja.cell(fila + 1 + k, 5), significado).font = Font(size=9)

    pie = fila + 2 + max(len(simbolos), len(LEYENDA_SOMBRAS))
    zona = ZoneInfo(inst.zona_horaria or "America/Lima")
    generado = rep.generado_en.astimezone(zona).strftime("%d/%m/%Y %H:%M:%S")
    _texto(hoja.cell(pie, 2), f"Generado el: {generado}").font = Font(size=8, italic=True)

    hoja.column_dimensions["A"].width = 4
    hoja.column_dimensions["B"].width = 38
    # Solo el encabezado queda fijo (N-40): en el teléfono, la columna de nombres fija
    # tapaba las casillas de los días.
    hoja.freeze_panes = f"A{PRIMERA_FILA}"
    hoja.print_title_rows = f"{FILA_CABECERA}:{FILA_INICIALES}"
    hoja.page_setup.orientation = "landscape"
    hoja.page_setup.paperSize = hoja.PAPERSIZE_A4
    hoja.page_setup.fitToWidth = 1
    hoja.page_setup.fitToHeight = 0
    hoja.sheet_properties.pageSetUpPr = PageSetupProperties(fitToPage=True)
    hoja.print_options.horizontalCentered = True


def construir_excel(rep: ReporteMensual) -> bytes:
    libro = Workbook()
    libro.remove(libro.active)  # type: ignore[arg-type]
    usados: set[str] = set()
    for aula in rep.aulas:
        nombre = titulo_hoja(aula)
        while nombre in usados:
            nombre = f"{nombre[:28]} {len(usados)}"
        usados.add(nombre)
        _hoja(libro.create_sheet(nombre), rep, aula)
    if not rep.aulas:
        _texto(libro.create_sheet("Sin aulas").cell(1, 1), "No hay aulas en el alcance elegido.")
    salida = BytesIO()
    libro.save(salida)
    return salida.getvalue()


def nombre_archivo(rep: ReporteMensual, alcance: str) -> str:
    """informe-asistencia-AAAA-MM-<alcance>[-v<n> | -PRELIMINAR].xlsx (RF-REP-03)."""
    if alcance == "AULA" and rep.aulas:
        ambito = rep.aulas[0].aula.replace(".º ", "").replace(" ", "")
    elif alcance == "GRADO" and rep.aulas:
        ambito = f"{rep.aulas[0].grado}grado"
    else:
        ambito = "secundaria"
    preliminar = any(a.tipo == "PRELIMINAR" for a in rep.aulas)
    sufijo = "-PRELIMINAR" if preliminar or not rep.aulas else ""
    if not preliminar and len(rep.aulas) == 1 and rep.aulas[0].version:
        sufijo = f"-v{rep.aulas[0].version}"
    return f"informe-asistencia-{rep.mes:%Y-%m}-{ambito}{sufijo}.xlsx"
