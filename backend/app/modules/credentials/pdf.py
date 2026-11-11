"""Carnet QR en PDF: 86 x 54 mm horizontal, 10 por hoja A4 (RF-QR-02, RF-QR-03).

Muestra nombre completo, ID de estudiante, QR, identidad institucional y fecha
de emisión. Nunca grado, sección, documento ni foto. Diseño de la tutora del aula del
piloto (N-211, 11-11-2026): panel azul a la izquierda con el escudo, el número y el
lugar; a la derecha la institución, nombres y apellidos, el código, el QR con su
verificación y el lema; franjas rojas y amarillas. Sin silueta, porque el carnet no
lleva foto (N-209).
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

ANCHO, ALTO = 86 * mm, 54 * mm
PANEL = 22 * mm
COLUMNAS, FILAS = 2, 5
MARGEN_X, MARGEN_Y = 14 * mm, 8.5 * mm
SEPARACION_X, SEPARACION_Y = 10 * mm, 2.5 * mm

AZUL = HexColor("#1B2F6E")
ROJO = HexColor("#C8102E")
AMARILLO = HexColor("#F2C300")
GRIS = HexColor("#E6E9F0")
GRIS_TEXTO = HexColor("#5A6478")
FONDO_QR = HexColor("#F1F3F7")
LEMA = "“Por la Senda del Saber y la Justicia, Ugartino Soy”"
LUGAR = "NUEVO CHIMBOTE"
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


def _qr(c: canvas.Canvas, token: str, x: float, y: float, lado: float) -> None:
    widget = QrCodeWidget(token, barLevel="M", barBorder=1)
    _, _, w, h = widget.getBounds()
    d = Drawing(lado, lado, transform=[lado / w, 0, 0, lado / h, 0, 0])
    d.add(widget)
    renderPDF.draw(d, c, x, y)


def _espaciado(
    c: canvas.Canvas,
    texto: str,
    x: float,
    y: float,
    fuente: str,
    tamano: float,
    aire: float,
    centrado: bool = True,
) -> None:
    """Texto con letras separadas («CARNET ESTUDIANTIL»), centrado en x o desde x."""
    ancho = stringWidth(texto, fuente, tamano) + aire * (len(texto) - 1)
    objeto = c.beginText(x - ancho / 2 if centrado else x, y)
    objeto.setFont(fuente, tamano)
    objeto.setCharSpace(aire)
    objeto.textOut(texto)
    # El espaciado queda en el estado del PDF: se vuelve a cero para el texto que sigue.
    objeto.setCharSpace(0)
    c.drawText(objeto)


def _franja(
    c: canvas.Canvas, x: float, y: float, ancho: float, alto: float, rojo: float = 2 / 3
) -> None:
    """Franja roja y amarilla, los colores del escudo; `rojo` es la parte roja del ancho."""
    c.setFillColor(ROJO)
    c.rect(x, y, ancho * rojo, alto, stroke=0, fill=1)
    c.setFillColor(AMARILLO)
    c.rect(x + ancho * rojo, y, ancho * (1 - rojo), alto, stroke=0, fill=1)


def _lema_en_lineas(ancho: float, tamano: float) -> list[str]:
    """El lema en una línea si cabe; si no, partido después de la coma."""
    if stringWidth(LEMA, "Helvetica-Oblique", tamano) <= ancho:
        return [LEMA]
    corte = LEMA.find(",") + 1
    return [LEMA[:corte], LEMA[corte:].strip()] if corte > 0 else [LEMA]


def dibujar_carnet(c: canvas.Canvas, x: float, y: float, carnet: Carnet) -> None:
    arriba = y + ALTO
    c.saveState()
    # Tarjeta y recorte a su contorno.
    c.setFillColor(white)
    c.setStrokeColor(GRIS)
    c.roundRect(x, y, ANCHO, ALTO, 2.5 * mm, stroke=1, fill=1)
    p = c.beginPath()
    p.roundRect(x, y, ANCHO, ALTO, 2.5 * mm)
    c.clipPath(p, stroke=0, fill=0)

    # Panel azul a la izquierda: escudo, número, lugar y «CARNET ESTUDIANTIL».
    c.setFillColor(AZUL)
    c.rect(x, y, PANEL, ALTO, stroke=0, fill=1)
    px = x + PANEL / 2
    if ESCUDO.exists():
        c.drawImage(str(ESCUDO), px - 6.5 * mm, arriba - 17 * mm, 13 * mm, 13 * mm, mask="auto")
    c.setFillColor(white)
    numero = f"I.E. N.º {carnet.numero_ie}" if carnet.numero_ie else "I.E."
    c.setFont("Helvetica", _ajustar(numero, "Helvetica", 4.6, PANEL - 3 * mm, 3.4))
    c.drawCentredString(px, arriba - 22.5 * mm, numero)
    c.setFont("Helvetica", 4.2)
    for i, linea in enumerate(LUGAR.split()):
        c.drawCentredString(px, arriba - (25.6 + 2.2 * i) * mm, linea)
    _franja(c, px - 3.5 * mm, arriba - 32.6 * mm, 7 * mm, 0.7 * mm)
    c.setFillColor(white)
    for i, linea in enumerate(("CARNET", "ESTUDIANTIL")):
        _espaciado(c, linea, px, arriba - (38.5 + 2.5 * i) * mm, "Helvetica-Bold", 4.2, 0.5)

    # Franjas con los colores del escudo: arriba del lado blanco y en las esquinas inferiores.
    _franja(c, x + PANEL, arriba - 0.8 * mm, ANCHO - PANEL, 0.8 * mm, rojo=0.78)
    _franja(c, x, y, PANEL, 1.1 * mm, rojo=0.65)
    _franja(c, x + ANCHO - 14 * mm, y, 14 * mm, 1.1 * mm, rojo=0.5)

    # Institución.
    izq = x + PANEL + 3.5 * mm
    der = x + ANCHO - 3.5 * mm
    c.setFillColor(GRIS_TEXTO)
    _espaciado(
        c,
        "INSTITUCIÓN EDUCATIVA",
        izq,
        arriba - 5.2 * mm,
        "Helvetica-Bold",
        3.8,
        0.3,
        centrado=False,
    )
    institucion = (carnet.institucion or "ALFONSO UGARTE").upper()
    c.setFillColor(AZUL)
    t = _ajustar(institucion, "Helvetica-Bold", 11, der - izq, 7)
    c.setFont("Helvetica-Bold", t)
    c.drawString(izq, arriba - 10 * mm, _recortar(institucion, "Helvetica-Bold", t, der - izq))
    c.setStrokeColor(GRIS)
    c.setLineWidth(0.4)
    c.line(izq, arriba - 12.8 * mm, der, arriba - 12.8 * mm)

    # QR en un recuadro a la derecha, con la verificación debajo.
    lado_caja, lado_qr = 20.5 * mm, 18 * mm
    caja_x, caja_y = der - lado_caja, arriba - 35 * mm
    c.setFillColor(FONDO_QR)
    c.roundRect(caja_x, caja_y, lado_caja, lado_caja, 2 * mm, stroke=0, fill=1)
    margen = (lado_caja - lado_qr) / 2
    c.setFillColor(white)
    c.rect(caja_x + margen, caja_y + margen, lado_qr, lado_qr, stroke=0, fill=1)
    _qr(c, carnet.token, caja_x + margen, caja_y + margen, lado_qr)
    qx = caja_x + lado_caja / 2
    c.setFillColor(AZUL)
    c.setFont("Helvetica-Bold", 3.8)
    c.drawCentredString(qx, arriba - 37.6 * mm, "VERIFICACIÓN DEL CARNET")
    c.setFillColor(GRIS_TEXTO)
    c.setFont("Helvetica", 3.6)
    c.drawCentredString(qx, arriba - 39.9 * mm, "Escanea el código QR")

    # Nombres (fino) y apellidos (grueso), código y emisión, a la izquierda del QR.
    util = caja_x - 2.5 * mm - izq
    c.setFillColor(AZUL)
    nombres = carnet.nombres.upper()
    t = _ajustar(nombres, "Helvetica", 9.5, util, 5)
    c.setFont("Helvetica", t)
    c.drawString(izq, arriba - 20.3 * mm, _recortar(nombres, "Helvetica", t, util))
    apellidos = carnet.apellidos.upper()
    t = _ajustar(apellidos, "Helvetica-Bold", 12.5, util, 5.5)
    c.setFont("Helvetica-Bold", t)
    c.drawString(izq, arriba - 25.3 * mm, _recortar(apellidos, "Helvetica-Bold", t, util))
    c.setFillColor(GRIS_TEXTO)
    _espaciado(
        c,
        "CÓDIGO DE ESTUDIANTE",
        izq,
        arriba - 30.3 * mm,
        "Helvetica-Bold",
        3.6,
        0.3,
        centrado=False,
    )
    c.setFillColor(AZUL)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(izq, arriba - 34.6 * mm, carnet.codigo)
    emitido = carnet.emitido_en.astimezone(ZONA).strftime("%d/%m/%Y")
    c.setFillColor(GRIS_TEXTO)
    c.setFont("Helvetica", 3.8)
    c.drawString(izq, arriba - 39.9 * mm, f"Emitido: {emitido}")

    # Lema al pie.
    c.setStrokeColor(GRIS)
    c.line(izq, arriba - 43.3 * mm, der, arriba - 43.3 * mm)
    c.setFont("Helvetica-Oblique", 4)
    for i, linea in enumerate(_lema_en_lineas(der - izq, 4)):
        c.drawCentredString((izq + der) / 2, arriba - (48 + 2.3 * i) * mm, linea)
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
    """Hoja A4 con hasta 10 carnets (2 x 5) y marcas de corte. Devuelve los bytes del PDF."""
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
