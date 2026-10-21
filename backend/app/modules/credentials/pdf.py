"""Carnet QR en PDF: 54 x 86 mm vertical, 9 por hoja A4 (RF-QR-02, RF-QR-03).

Muestra nombre completo, ID de estudiante, QR, identidad institucional y fecha
de emisión. Nunca grado, sección, documento ni foto: en el lugar de la foto va
una silueta neutra (la Base no guarda el sexo; pendiente N-21).
"""

from dataclasses import dataclass
from datetime import datetime
from io import BytesIO
from pathlib import Path
from zoneinfo import ZoneInfo

from reportlab.graphics import renderPDF
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas

ANCHO, ALTO = 54 * mm, 86 * mm
COLUMNAS, FILAS = 3, 3
MARGEN_X, MARGEN_Y = 12 * mm, 13 * mm
SEPARACION_X, SEPARACION_Y = 12 * mm, 6 * mm

AZUL = HexColor("#1B2F6E")
ROJO = HexColor("#C8102E")
AMARILLO = HexColor("#F2C300")
GRIS = HexColor("#E6E9F0")
GRIS_TEXTO = HexColor("#5A6478")
SILUETA = HexColor("#5B6B86")
LEMA = "“Por la Senda del Saber y la Justicia, Ugartino Soy”"
ESCUDO = Path(__file__).parent / "recursos" / "escudo.png"
ZONA = ZoneInfo("America/Lima")


@dataclass(frozen=True)
class Carnet:
    codigo: str
    apellidos: str
    nombres: str
    token: str
    emitido_en: datetime
    institucion: str
    numero_ie: str


def _ajustar(texto: str, fuente: str, maximo: float, ancho: float, minimo: float = 5.0) -> float:
    tamano = maximo
    while tamano > minimo and stringWidth(texto, fuente, tamano) > ancho:
        tamano -= 0.5
    return tamano


def _recortar(texto: str, fuente: str, tamano: float, ancho: float) -> str:
    if stringWidth(texto, fuente, tamano) <= ancho:
        return texto
    while texto and stringWidth(texto + "…", fuente, tamano) > ancho:
        texto = texto[:-1]
    return texto + "…"


def _silueta(c: canvas.Canvas, x: float, y: float, ancho: float, alto: float) -> None:
    """Busto neutro: cabeza y hombros, en gris, dentro del recuadro de la foto."""
    c.setFillColor(SILUETA)
    cx = x + ancho / 2
    cabeza = ancho * 0.19
    c.circle(cx, y + alto * 0.64, cabeza, stroke=0, fill=1)
    p = c.beginPath()
    p.moveTo(x + ancho * 0.12, y + alto * 0.06)
    p.curveTo(
        x + ancho * 0.14,
        y + alto * 0.42,
        x + ancho * 0.86,
        y + alto * 0.42,
        x + ancho * 0.88,
        y + alto * 0.06,
    )
    p.close()
    c.drawPath(p, stroke=0, fill=1)


def _bandas(c: canvas.Canvas, x: float, y: float) -> None:
    """Franjas de los colores del escudo: esquina superior derecha y base."""
    for color, desplazamiento in ((AZUL, 0.0), (ROJO, 6 * mm), (AMARILLO, 10 * mm)):
        p = c.beginPath()
        p.moveTo(x + ANCHO - 20 * mm + desplazamiento, y + ALTO)
        p.lineTo(x + ANCHO, y + ALTO)
        p.lineTo(x + ANCHO, y + ALTO - 20 * mm + desplazamiento)
        p.close()
        c.setFillColor(color)
        c.drawPath(p, stroke=0, fill=1)
    for color, grosor in ((AMARILLO, 4.5 * mm), (ROJO, 3.4 * mm), (AZUL, 2.3 * mm)):
        p = c.beginPath()
        p.moveTo(x, y)
        p.lineTo(x, y + grosor * 0.6)
        p.curveTo(
            x + ANCHO * 0.35,
            y + grosor * 1.5,
            x + ANCHO * 0.65,
            y - grosor * 0.3,
            x + ANCHO,
            y + grosor,
        )
        p.lineTo(x + ANCHO, y)
        p.close()
        c.setFillColor(color)
        c.drawPath(p, stroke=0, fill=1)


def _qr(c: canvas.Canvas, token: str, x: float, y: float, lado: float) -> None:
    widget = QrCodeWidget(token, barLevel="M", barBorder=1)
    _, _, w, h = widget.getBounds()
    d = Drawing(lado, lado, transform=[lado / w, 0, 0, lado / h, 0, 0])
    d.add(widget)
    renderPDF.draw(d, c, x, y)


def dibujar_carnet(c: canvas.Canvas, x: float, y: float, carnet: Carnet) -> None:
    c.saveState()
    # Tarjeta y recorte a su contorno.
    c.setFillColor(white)
    c.setStrokeColor(GRIS)
    c.roundRect(x, y, ANCHO, ALTO, 2.5 * mm, stroke=1, fill=1)
    p = c.beginPath()
    p.roundRect(x, y, ANCHO, ALTO, 2.5 * mm)
    c.clipPath(p, stroke=0, fill=0)
    _bandas(c, x, y)

    # Encabezado: escudo e institución.
    if ESCUDO.exists():
        c.drawImage(str(ESCUDO), x + 3 * mm, y + ALTO - 17 * mm, 13 * mm, 12 * mm, mask="auto")
    c.setFillColor(AZUL)
    c.setFont("Helvetica-Bold", 5)
    c.drawString(x + 18 * mm, y + ALTO - 7.5 * mm, "INSTITUCIÓN EDUCATIVA")
    palabras = (carnet.institucion or "ALFONSO UGARTE").upper().split()
    lineas = [
        " ".join(palabras[: len(palabras) // 2 or 1]),
        " ".join(palabras[len(palabras) // 2 or 1 :]),
    ]
    lineas = [linea for linea in lineas if linea]
    tamano = min(_ajustar(linea, "Helvetica-Bold", 11, 32 * mm) for linea in lineas)
    c.setFont("Helvetica-Bold", tamano)
    for i, linea in enumerate(lineas):
        c.drawString(x + 18 * mm, y + ALTO - (12 + 4.2 * i) * mm, linea)
    c.setFillColor(AZUL)
    c.setFont("Helvetica-Oblique", 4.2)
    c.drawCentredString(
        x + ANCHO / 2, y + ALTO - 20 * mm, _recortar(LEMA, "Helvetica-Oblique", 4.2, ANCHO - 6 * mm)
    )

    # Silueta (sin foto).
    fx, fy, fw, fh = x + ANCHO / 2 - 10 * mm, y + ALTO - 43 * mm, 20 * mm, 20 * mm
    c.setFillColor(GRIS)
    c.setStrokeColor(AZUL)
    c.roundRect(fx, fy, fw, fh, 1.5 * mm, stroke=1, fill=1)
    _silueta(c, fx, fy, fw, fh)

    # Nombre e ID.
    c.setFillColor(AZUL)
    c.setFont("Helvetica-Bold", 5)
    c.drawString(x + 4 * mm, y + ALTO - 46.5 * mm, "NOMBRE:")
    c.setFillColor(GRIS)
    c.roundRect(
        x + 4 * mm, y + ALTO - 55.5 * mm, ANCHO - 8 * mm, 8.5 * mm, 1 * mm, stroke=0, fill=1
    )
    c.setFillColor(AZUL)
    for i, texto in enumerate((carnet.apellidos.upper(), carnet.nombres.upper())):
        t = _ajustar(texto, "Helvetica-Bold", 7, ANCHO - 11 * mm, 4.5)
        c.setFont("Helvetica-Bold", t)
        c.drawString(
            x + 5.5 * mm,
            y + ALTO - (50.3 + 3.8 * i) * mm,
            _recortar(texto, "Helvetica-Bold", t, ANCHO - 11 * mm),
        )
    c.setFont("Helvetica-Bold", 5)
    c.drawString(x + 4 * mm, y + ALTO - 58.3 * mm, "CÓDIGO:")
    c.setFillColor(GRIS)
    c.roundRect(
        x + 4 * mm, y + ALTO - 63.6 * mm, ANCHO - 8 * mm, 4.8 * mm, 1 * mm, stroke=0, fill=1
    )
    c.setFillColor(AZUL)
    c.setFont("Helvetica-Bold", 8)
    c.drawString(x + 5.5 * mm, y + ALTO - 62.3 * mm, carnet.codigo)

    # QR y pie.
    _qr(c, carnet.token, x + 4 * mm, y + 7.5 * mm, 13 * mm)
    c.setStrokeColor(AZUL)
    c.setLineWidth(0.6)
    c.line(x + 20.5 * mm, y + 9.5 * mm, x + 20.5 * mm, y + 19 * mm)
    c.setFillColor(AZUL)
    c.setFont("Helvetica-Bold", 5.5)
    c.drawString(x + 23 * mm, y + 16 * mm, "ESCANEA")
    c.drawString(x + 23 * mm, y + 13 * mm, "TU CÓDIGO QR")
    c.setFillColor(GRIS_TEXTO)
    c.setFont("Helvetica", 4)
    emitido = carnet.emitido_en.astimezone(ZONA).strftime("%d/%m/%Y")
    c.drawString(x + 23 * mm, y + 9.8 * mm, f"Emitido: {emitido}")
    c.restoreState()


def _marcas_de_corte(c: canvas.Canvas, x: float, y: float) -> None:
    c.setStrokeColor(GRIS_TEXTO)
    c.setLineWidth(0.3)
    largo = 2 * mm
    for px in (x, x + ANCHO):
        for py in (y, y + ALTO):
            c.line(px - largo, py, px + largo, py)
            c.line(px, py - largo, px, py + largo)


def generar_pdf(carnets: list[Carnet]) -> bytes:
    """Hoja A4 con hasta 9 carnets (3 x 3) y marcas de corte. Devuelve los bytes del PDF."""
    salida = BytesIO()
    c = canvas.Canvas(salida, pagesize=A4)
    c.setTitle("Carnets")
    c.setAuthor("Sistema de asistencia — I. E. 88021 Alfonso Ugarte")
    por_hoja = COLUMNAS * FILAS
    for indice, carnet in enumerate(carnets):
        posicion = indice % por_hoja
        if indice > 0 and posicion == 0:
            c.showPage()
        columna, fila = posicion % COLUMNAS, posicion // COLUMNAS
        x = MARGEN_X + columna * (ANCHO + SEPARACION_X)
        y = A4[1] - MARGEN_Y - ALTO - fila * (ALTO + SEPARACION_Y)
        _marcas_de_corte(c, x, y)
        dibujar_carnet(c, x, y, carnet)
    if not carnets:
        c.setFont("Helvetica", 10)
        c.drawString(20 * mm, A4[1] - 20 * mm, "Sin carnets.")
    c.showPage()
    c.save()
    return salida.getvalue()
