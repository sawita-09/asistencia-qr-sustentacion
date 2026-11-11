"""Tokens, huellas y PDF de los carnets (RF-QR-01 a RF-QR-03)."""

import re
from datetime import UTC, datetime
from io import BytesIO

import pdfplumber

from app.modules.credentials.pdf import Carnet, generar_pdf
from app.modules.credentials.service import (
    ALFABETO_TOKEN,
    LONGITUD_TOKEN,
    generar_token,
    huella_lote,
    huella_token,
)


def _carnet(n: int) -> Carnet:
    return Carnet(
        codigo=f"EST-{n:06d}",
        apellidos="QUISPE ROJAS",
        nombres="ANA LUCÍA",
        token="A" * LONGITUD_TOKEN,
        emitido_en=datetime(2026, 10, 20, 15, 0, tzinfo=UTC),
        institucion="ALFONSO UGARTE",
        numero_ie="88021",
    )


def test_token_solo_mayusculas_y_digitos_con_128_bits_o_mas() -> None:
    tokens = {generar_token() for _ in range(200)}
    assert len(tokens) == 200
    assert all(re.fullmatch(r"[A-Z0-9]{25}", t) for t in tokens)
    assert set(ALFABETO_TOKEN) == set("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
    # 36^25 > 2^128
    assert 36**LONGITUD_TOKEN > 2**128


def test_huellas_deterministas_y_sin_token_en_claro() -> None:
    assert huella_token("TOKEN") == huella_token("TOKEN")
    assert huella_token("TOKEN") != huella_token("TOKEM")
    assert re.fullmatch(r"[0-9a-f]{64}", huella_token("X"))
    # La huella del lote no depende del orden.
    assert huella_lote(["b", "a"]) == huella_lote(["a", "b"])
    assert huella_lote(["a"]) != huella_lote(["a", "b"])


def test_pdf_diez_por_hoja_con_nombre_codigo_y_sin_datos_prohibidos() -> None:
    pdf = generar_pdf([_carnet(i) for i in range(1, 12)])
    assert pdf.startswith(b"%PDF")
    with pdfplumber.open(BytesIO(pdf)) as doc:
        assert len(doc.pages) == 2
        pagina = doc.pages[0]
        texto = pagina.extract_text() or ""
        # N-211: horizontal, 86 x 54 mm (en puntos, 1 mm = 72 / 25,4).
        tarjetas = [r for r in pagina.curves if abs(r["width"] - 243.78) < 1]
        assert len(tarjetas) == 10
        assert all(abs(r["height"] - 153.07) < 1 for r in tarjetas)
    assert texto.count("EST-0000") == 10
    assert "QUISPE ROJAS" in texto
    assert "ANA LUCÍA" in texto
    assert "ALFONSO" in texto
    assert "20/10/2026" in texto
    # N-211: diseño de la tutora del 11-11-2026.
    assert "CARNET" in texto
    assert "ESTUDIANTIL" in texto
    assert "INSTITUCIÓN EDUCATIVA" in texto
    assert "I.E. N.º 88021" in texto
    assert "CÓDIGO DE ESTUDIANTE" in texto
    assert "VERIFICACIÓN DEL CARNET" in texto
    # RF-QR-02: ni grado, ni sección, ni DNI; el token no va impreso en texto, solo en el QR.
    assert "DNI" not in texto
    assert "A" * LONGITUD_TOKEN not in texto


def test_pdf_vacio_no_falla() -> None:
    assert generar_pdf([]).startswith(b"%PDF")
