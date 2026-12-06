"""Relación diaria en Excel por hojas (N-183, RF-ASI-11, RNF-17).

Reemplaza al CSV. Hojas y orden decididos por la usuaria el 24-10-2026: Puntual (al final,
marcados, los de puntualidad por confirmar), Falta (F y al final J), Tardanza (T y al final U)
y Sin ingreso registrado. Dentro de cada bloque: grado, sección y apellidos. Todo es texto
(sin fórmulas) y la respuesta va con `no-store`.
"""

from io import BytesIO
from typing import Any
from zoneinfo import ZoneInfo

from openpyxl import Workbook
from openpyxl.cell.cell import Cell, MergedCell
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.worksheet import Worksheet

from app.modules.attendance.schemas import FilaRelacion, RelacionDiaria

LIMA = ZoneInfo("America/Lima")

ETIQUETA_ESTADO = {
    "PUNTUAL": "Puntual",
    "PENDIENTE": "Asistió, puntualidad por confirmar",
    "FALTA": "Falta",
    "JUSTIFICADA": "Falta justificada",
    "TARDANZA": "Tardanza",
    "TARDANZA_JUSTIFICADA": "Tardanza justificada",
    "SIN_INGRESO": "Sin ingreso registrado",
    "NO_LECTIVO": "Día no lectivo en su aula",
}
ABREVIATURA_DOCUMENTO = {"DNI": "DNI", "CODIGO_ESTUDIANTE": "COD", "CE": "CE", "PASAPORTE": "PAS"}

# (hoja, estados en el orden de sus bloques). Cualquier estado desconocido va a la última.
HOJAS: list[tuple[str, list[str]]] = [
    ("Puntual", ["PUNTUAL", "PENDIENTE"]),
    ("Falta", ["FALTA", "JUSTIFICADA"]),
    ("Tardanza", ["TARDANZA", "TARDANZA_JUSTIFICADA"]),
    ("Sin ingreso registrado", ["SIN_INGRESO", "NO_LECTIVO"]),
]
MARCADO = PatternFill("solid", fgColor="FFF1A8")


def _texto(celda: Cell | MergedCell, valor: Any) -> Cell | MergedCell:
    """Siempre texto; un valor que empieza con «=» no se vuelve fórmula (RNF-17)."""
    texto = "" if valor is None else str(valor)
    if texto[:1] in ("=", "+", "-", "@"):
        texto = "'" + texto
    celda.value = texto
    celda.data_type = "s"
    return celda


def _hora(valor: str | None) -> str:
    return valor[:5] if valor else ""


def texto_ingreso(ingreso: dict[str, Any] | None) -> str:
    if not ingreso:
        return ""
    hora = _hora(ingreso.get("hora")) or "sin hora"
    return f"{hora} ({'QR' if ingreso.get('origen') == 'QR' else 'manual'})"


def texto_salida(salida: dict[str, Any] | None) -> str:
    if not salida:
        return ""
    if salida.get("tipo") == "SALIDA_AUTOMATICA":
        return f"automática {_hora(salida.get('hora_programada'))} (sin confirmar)"
    hora = _hora(salida.get("hora")) or "sin hora"
    return f"{hora}{' (manual)' if salida.get('tipo') == 'SALIDA_MANUAL' else ''}"


def _orden(fila: FilaRelacion) -> tuple[int, str, str, str]:
    return (fila.grado, fila.seccion, fila.apellidos.casefold(), fila.nombres.casefold())


def construir_excel_relacion(rel: RelacionDiaria) -> bytes:
    con_documento = any(f.documento for f in rel.filas)
    generado = rel.generado_en.astimezone(LIMA).strftime("%d/%m/%Y %H:%M")
    titulo = f"Relación diaria del {rel.fecha:%d/%m/%Y} — generada el {generado}"
    cabecera = [
        "N.º de carnet",
        *(["Tipo doc.", "N.º documento"] if con_documento else []),
        "Apellidos",
        "Nombres",
        "Grado",
        "Sección",
        "Estado",
        "Ingreso",
        "Salida",
    ]
    conocidos = {estado for _, estados in HOJAS for estado in estados}

    libro = Workbook()
    libro.remove(libro.active)  # type: ignore[arg-type]
    for indice, (nombre, estados) in enumerate(HOJAS):
        hoja = libro.create_sheet(nombre)
        _texto(hoja.cell(1, 1), titulo).font = Font(bold=True, size=12)
        for col, encabezado in enumerate(cabecera, start=1):
            _texto(hoja.cell(2, col), encabezado).font = Font(bold=True)
        ultima = indice == len(HOJAS) - 1
        numero = 3
        for estado in estados:
            filas = [
                f
                for f in rel.filas
                if f.estado == estado
                or (ultima and estado == "NO_LECTIVO" and f.estado not in conocidos)
            ]
            for f in sorted(filas, key=_orden):
                _escribir(hoja, numero, f, con_documento, marcada=estado == "PENDIENTE")
                numero += 1
        for col in range(1, len(cabecera) + 1):
            hoja.column_dimensions[get_column_letter(col)].width = 14 if col > 1 else 12
        hoja.column_dimensions[get_column_letter(cabecera.index("Apellidos") + 1)].width = 24
        hoja.column_dimensions[get_column_letter(cabecera.index("Estado") + 1)].width = 32
        hoja.freeze_panes = "A3"

    salida = BytesIO()
    libro.save(salida)
    return salida.getvalue()


def _escribir(
    hoja: Worksheet, numero: int, f: FilaRelacion, con_documento: bool, *, marcada: bool
) -> None:
    valores: list[Any] = [f.codigo]
    if con_documento:
        tipo = f.documento.get("tipo") if f.documento else None
        valores += [
            ABREVIATURA_DOCUMENTO.get(str(tipo), tipo or "") if f.documento else "",
            f.documento.get("numero", "") if f.documento else "",
        ]
    valores += [
        f.apellidos,
        f.nombres,
        f.grado,
        f.seccion,
        ETIQUETA_ESTADO.get(f.estado, f.estado),
        texto_ingreso(f.ingreso),
        texto_salida(f.salida),
    ]
    for col, valor in enumerate(valores, start=1):
        celda = _texto(hoja.cell(numero, col), valor)
        if marcada:
            celda.fill = MARCADO


def nombre_archivo_relacion(rel: RelacionDiaria) -> str:
    return f"relacion-diaria-{rel.fecha:%Y-%m-%d}.xlsx"
