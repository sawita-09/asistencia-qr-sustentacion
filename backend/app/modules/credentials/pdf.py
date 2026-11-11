"""Carnet QR en PDF: 54 x 86 mm vertical, 9 por hoja A4 (RF-QR-02, RF-QR-03).

Muestra nombre completo, ID de estudiante, QR, identidad institucional y fecha
de emisión. Nunca grado, sección, documento ni foto. Diseño de la maqueta de la
usuaria del 10-11-2026 (N-209): encabezado azul con el escudo, franja roja y
amarilla, nombre y código al centro y el QR grande; sin silueta, porque el carnet
no lleva foto.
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
AZUL_CLARO = HexColor("#34508F")
ROJO = HexColor("#C8102E")
AMARILLO = HexColor("#F2C300")
CREMA = HexColor("#FBF8F1")
GRIS = HexColor("#E6E9F0")
GRIS_TEXTO = HexColor("#5A6478")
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
    c: canvas.Canvas, texto: str, cx: float, y: float, fuente: str, tamano: float, aire: float
) -> None:
    """Texto centrado con letras separadas («CARNET ESTUDIANTIL»)."""
    ancho = stringWidth(texto, fuente, tamano) + aire * (len(texto) - 1)
    objeto = c.beginText(cx - ancho / 2, y)
    objeto.setFont(fuente, tamano)
    objeto.setCharSpace(aire)
    objeto.textOut(texto)
    # El espaciado queda en el estado del PDF: se vuelve a cero para el texto que sigue.
    objeto.setCharSpace(0)
    c.drawText(objeto)


def _lema_en_lineas(ancho: float, tamano: float) -> list[str]:
    """El lema en una línea si cabe; si no, partido después de la coma."""
    if stringWidth(LEMA, "Helvetica-Oblique", tamano) <= ancho:
        return [LEMA]
    corte = LEMA.find(",") + 1
    return [LEMA[:corte], LEMA[corte:].strip()] if corte > 0 else [LEMA]


def dibujar_carnet(c: canvas.Canvas, x: float, y: float, carnet: Carnet) -> None:
    arriba = y + ALTO
    cx = x + ANCHO / 2
    util = ANCHO - 6 * mm
    c.saveState()
    # Tarjeta y recorte a su contorno.
    c.setFillColor(CREMA)
    c.setStrokeColor(GRIS)
    c.roundRect(x, y, ANCHO, ALTO, 2.5 * mm, stroke=1, fill=1)
    p = c.beginPath()
    p.roundRect(x, y, ANCHO, ALTO, 2.5 * mm)
    c.clipPath(p, stroke=0, fill=0)

    # Encabezado azul: escudo, institución, lugar y «CARNET ESTUDIANTIL».
    c.setFillColor(AZUL)
    c.rect(x, arriba - 25 * mm, ANCHO, 25 * mm, stroke=0, fill=1)
    if ESCUDO.exists():
        c.drawImage(str(ESCUDO), x + 3 * mm, arriba - 16 * mm, 12 * mm, 12 * mm, mask="auto")
    texto_x = x + 17 * mm
    c.setFillColor(white)
    numero = (
        f"INSTITUCIÓN EDUCATIVA N.º {carnet.numero_ie}"
        if carnet.numero_ie
        else "INSTITUCIÓN EDUCATIVA"
    )
    c.setFont("Helvetica-Bold", _ajustar(numero, "Helvetica-Bold", 4.2, ANCHO - 19 * mm, 3.2))
    c.drawString(texto_x, arriba - 5.5 * mm, numero)
    palabras = (carnet.institucion or "ALFONSO UGARTE").upper().split()
    mitad = len(palabras) // 2 or 1
    lineas = [linea for linea in (" ".join(palabras[:mitad]), " ".join(palabras[mitad:])) if linea]
    tamano = min(_ajustar(linea, "Helvetica-Bold", 12, ANCHO - 19 * mm, 7) for linea in lineas)
    c.setFont("Helvetica-Bold", tamano)
    for i, linea in enumerate(lineas):
        c.drawString(texto_x, arriba - (10 + 4.3 * i) * mm, linea)
    c.setFont("Helvetica", 4)
    c.drawString(texto_x, arriba - (10 + 4.3 * len(lineas) - 0.9) * mm, LUGAR)
    c.setFillColor(AZUL_CLARO)
    c.roundRect(x + 3 * mm, arriba - 24 * mm, ANCHO - 6 * mm, 4.4 * mm, 1 * mm, stroke=0, fill=1)
    c.setFillColor(white)
    _espaciado(c, "CARNET ESTUDIANTIL", cx, arriba - 22.5 * mm, "Helvetica-Bold", 4.6, 0.9)

    # Franja con los colores del escudo.
    c.setFillColor(ROJO)
    c.rect(x, arriba - 26.2 * mm, ANCHO * 0.7, 1.2 * mm, stroke=0, fill=1)
    c.setFillColor(AMARILLO)
    c.rect(x + ANCHO * 0.7, arriba - 26.2 * mm, ANCHO * 0.3, 1.2 * mm, stroke=0, fill=1)

    # Nombres (fino) y apellidos (grueso), centrados.
    c.setFillColor(AZUL)
    nombres = carnet.nombres.upper()
    t = _ajustar(nombres, "Helvetica", 9, util, 5)
    c.setFont("Helvetica", t)
    c.drawCentredString(cx, arriba - 31.5 * mm, _recortar(nombres, "Helvetica", t, util))
    apellidos = carnet.apellidos.upper()
    t = _ajustar(apellidos, "Helvetica-Bold", 11, util, 5.5)
    c.setFont("Helvetica-Bold", t)
    c.drawCentredString(cx, arriba - 36 * mm, _recortar(apellidos, "Helvetica-Bold", t, util))

    # Código de estudiante.
    c.setFillColor(GRIS_TEXTO)
    _espaciado(c, "CÓDIGO DE ESTUDIANTE", cx, arriba - 40 * mm, "Helvetica", 3.6, 0.5)
    c.setFillColor(AZUL)
    c.setFont("Helvetica-Bold", 9)
    c.drawCentredString(cx, arriba - 44 * mm, carnet.codigo)

    # QR grande en un recuadro blanco.
    lado_caja, lado_qr = 22 * mm, 19.5 * mm
    c.setFillColor(white)
    c.setStrokeColor(GRIS)
    c.roundRect(
        cx - lado_caja / 2, arriba - 67.5 * mm, lado_caja, lado_caja, 2 * mm, stroke=1, fill=1
    )
    _qr(c, carnet.token, cx - lado_qr / 2, arriba - 67.5 * mm + (lado_caja - lado_qr) / 2, lado_qr)

    # Verificación, emisión y lema.
    c.setFillColor(AZUL)
    c.setFont("Helvetica-Bold", 4.4)
    c.drawCentredString(cx, arriba - 70.5 * mm, "VERIFICACIÓN DEL CARNET")
    c.setFillColor(GRIS_TEXTO)
    c.setFont("Helvetica", 4)
    c.drawCentredString(cx, arriba - 73 * mm, "Escanea el código QR")
    c.setStrokeColor(GRIS)
    c.setLineWidth(0.4)
    c.line(x + 4 * mm, arriba - 74.5 * mm, x + ANCHO - 4 * mm, arriba - 74.5 * mm)
    emitido = carnet.emitido_en.astimezone(ZONA).strftime("%d/%m/%Y")
    c.drawCentredString(cx, arriba - 77 * mm, f"Emitido: {emitido}")
    c.setFont("Helvetica-Oblique", 3.8)
    for i, linea in enumerate(_lema_en_lineas(util, 3.8)):
        c.drawCentredString(cx, arriba - (80 + 2.3 * i) * mm, linea)

    # Borde inferior azul.
    c.setFillColor(AZUL)
    c.rect(x, y, ANCHO, 1.2 * mm, stroke=0, fill=1)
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
