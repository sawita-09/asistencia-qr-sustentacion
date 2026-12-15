"""Lector de nóminas con PDF sintéticos (E-07, RF-IMP-03, 08 y 11; datos ficticios)."""

from datetime import date

import pytest
from fpdf import FPDF

from app.modules.imports.lector import (
    MAX_DESCOMPRIMIDO,
    NominaRechazadaError,
    _presupuesto,
    fuentes_desplazadas,
    leer_nomina,
    normalizar_caracteres,
)
from tests.imports.nomina_sintetica import ANA, IVAN, LUIS, Alumno, generar


def _rechazo(contenido: bytes) -> str:
    with pytest.raises(NominaRechazadaError) as exc:
        leer_nomina(contenido)
    return exc.value.codigo


def test_lee_encabezado_y_filas_excluyendo_filas_vacias() -> None:
    nomina = leer_nomina(generar([ANA, LUIS, IVAN], filas_vacias=5))

    e = nomina.encabezado
    assert (e.anio, e.numero_ie, e.nombre_ie, e.codigo_modular) == (
        2026,
        "88021",
        "ALFONSO UGARTE",
        "1002096",
    )
    assert (e.nivel, e.modalidad, e.grado, e.seccion) == ("SEC", "EBR", "5", "A")
    assert (e.inicio, e.fin) == (date(2026, 3, 16), date(2026, 12, 18))
    assert [f.orden for f in nomina.filas] == [1, 2, 3]
    assert (nomina.resumen.total, len(nomina.filas)) == (3, 3)


def test_documentos_por_casillas_y_cero_inicial() -> None:
    ana, _, ivan = leer_nomina(generar([ANA, LUIS, IVAN])).filas

    assert (ana.tipo_documento, ana.numero_documento) == ("DNI", "01234567")
    assert (ivan.tipo_documento, ivan.numero_documento) == ("CODIGO_ESTUDIANTE", "00000000000777")


def test_separa_apellidos_y_nombres_y_lee_la_fecha() -> None:
    ana = leer_nomina(generar([ANA])).filas[0]

    assert (ana.apellidos, ana.nombres) == ("QUISPE ROJAS", "Ana Lucía")
    assert ana.fecha_nacimiento == date(2012, 5, 1)
    assert (ana.sexo, ana.situacion, ana.problemas) == ("M", "P", [])


def test_varias_paginas() -> None:
    alumnos = [
        Alumno(f"APELLIDO{i} PRUEBA", "Nombre", f"{i:08d}", "01/01/2012", "H" if i % 2 else "M")
        for i in range(1, 31)
    ]

    nomina = leer_nomina(generar(alumnos, filas_por_pagina=12))

    assert nomina.paginas == 3
    assert [f.orden for f in nomina.filas] == list(range(1, 31))


def test_fuente_desplazada_29_posiciones() -> None:
    filas = leer_nomina(generar([ANA, LUIS, IVAN], desplazada=True)).filas

    assert [(f.apellidos, f.nombres) for f in filas] == [
        ("QUISPE ROJAS", "Ana Lucía"),
        ("MAMANI TORRES", "Luis"),
        ("TORRES VEGA", "Iván"),
    ]
    assert all(f.problemas == [] for f in filas)


def test_fila_identica_repetida_se_cuenta_una_vez() -> None:
    nomina = leer_nomina(generar([ANA, ANA, LUIS]))

    assert [f.orden for f in nomina.filas] == [1, 3]
    assert nomina.filas[0].repetida_en == [2]
    assert nomina.filas_repetidas == 1


def test_mismo_documento_con_otros_datos_rechaza_la_nomina() -> None:
    otra = Alumno("OTRO APELLIDO", "Ana", ANA.documento, "01/05/2012")
    assert _rechazo(generar([ANA, otra], resumen=(0, 1, 1))) == "documento_repetido"


@pytest.mark.parametrize("resumen", [(1, 2, 4), (2, 0, 2), (0, 3, 3)])
def test_el_conteo_debe_coincidir_con_el_resumen(resumen: tuple[int, int, int]) -> None:
    # (1, 2, 4) no suma; (2, 0, 2) cuenta distinto; (0, 3, 3) no coincide con los sexos leídos.
    assert _rechazo(generar([ANA, LUIS, IVAN], resumen=resumen)) == "conteo_no_coincide"


def test_sin_resumen_se_rechaza() -> None:
    assert _rechazo(generar([ANA], con_resumen=False)) == "nomina_sin_resumen"


def test_otros_formatos_se_rechazan() -> None:
    assert _rechazo(b"PK\x03\x04 hoja de calculo") == "formato_no_admitido"
    assert _rechazo(b"%PDF-1.4 roto") == "pdf_danado"


def test_pdf_escaneado_sin_texto() -> None:
    pdf = FPDF()
    pdf.add_page()
    pdf.rect(10, 10, 50, 50)
    assert _rechazo(bytes(pdf.output())) == "pdf_escaneado"


def test_pdf_que_no_es_nomina() -> None:
    pdf = FPDF()
    pdf.add_page()
    pdf.set_font("helvetica", size=12)
    pdf.text(20, 20, "Informe de notas del bimestre")
    assert _rechazo(bytes(pdf.output())) == "nomina_incompatible"


def test_pdf_protegido() -> None:
    pdf = FPDF()
    pdf.set_encryption(owner_password="duena", user_password="clave")  # noqa: S106 (ficticias)
    pdf.add_page()
    pdf.set_font("helvetica", size=12)
    pdf.text(20, 20, "NÓMINA DE MATRÍCULA - 2026")
    assert _rechazo(bytes(pdf.output())) == "pdf_protegido"


def test_demasiadas_paginas() -> None:
    pdf = FPDF()
    pdf.set_font("helvetica", size=12)
    for _ in range(21):
        pdf.add_page()
        pdf.text(20, 20, "x")
    assert _rechazo(bytes(pdf.output())) == "pdf_demasiado_grande"


# --- Decodificación por carácter -----------------------------------------------------------------


def _c(texto: str, fuente: str) -> dict[str, object]:
    return {
        "text": texto,
        "fontname": fuente,
        "x0": 0.0,
        "x1": 1.0,
        "top": 0.0,
        "bottom": 1.0,
        "size": 6.0,
    }


def test_la_marca_desplazada_activa_todo_el_subconjunto_incrustado() -> None:
    caracteres = [_c(t, "ABCDEE+Arial,Bold") for t in "0,1,67(5,2"] + [
        _c("x", "ABCDEE+Arial"),
        _c("y", "Helvetica"),
    ]

    assert fuentes_desplazadas(caracteres) == {"ABCDEE+Arial,Bold", "ABCDEE+Arial"}


def test_sin_marca_desplazada_no_se_toca_nada() -> None:
    caracteres = [_c(t, "ABCDEE+Arial") for t in "MINISTERIO"]
    assert fuentes_desplazadas(caracteres) == set()


def test_glifo_sin_mapear_se_recupera_o_se_marca_ilegible() -> None:
    recuperado, ilegible = normalizar_caracteres([_c("(cid:36)", "F"), _c("(cid:158)", "F")], set())

    assert (recuperado["text"], recuperado["ilegible"]) == ("A", False)
    assert ilegible["ilegible"] is True


# --- Tope de lo descomprimido (revisión del 12-12-2026) ------------------------------------------


def _pdf_con_flujo(*flujos: bytes, filtro: str = "/FlateDecode") -> bytes:
    """Un PDF mínimo de una página cuyo contenido son los flujos dados."""
    contenidos = b" ".join(b"%d 0 R" % n for n in range(4, 4 + len(flujos)))
    objetos = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents [%s] >>" % contenidos,
        *(
            b"<< /Length %d /Filter %s >>\nstream\n" % (len(flujo), filtro.encode())
            + flujo
            + b"\nendstream"
            for flujo in flujos
        ),
    ]
    salida = bytearray(b"%PDF-1.4\n")
    posiciones = []
    for numero, cuerpo in enumerate(objetos, start=1):
        posiciones.append(len(salida))
        salida += b"%d 0 obj\n" % numero + cuerpo + b"\nendobj\n"
    inicio = len(salida)
    salida += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objetos) + 1)
    for posicion in posiciones:
        salida += b"%010d 00000 n \n" % posicion
    salida += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (
        len(objetos) + 1,
        inicio,
    )
    return bytes(salida)


def test_un_pdf_pequeno_que_se_expande_demasiado_se_rechaza_sin_ocupar_la_memoria() -> None:
    import tracemalloc
    import zlib

    bomba = _pdf_con_flujo(zlib.compress(b" " * (256 * 1024 * 1024), 9))
    assert len(bomba) < 300 * 1024  # 256 MiB en menos de 300 KiB

    tracemalloc.start()
    try:
        assert _rechazo(bomba) == "pdf_demasiado_grande"
        _, pico = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    # Sin el tope el pico pasa de 256 MiB; con él queda cerca del doble del tope (64 MiB).
    assert pico < 3 * MAX_DESCOMPRIMIDO


def test_un_flujo_danado_tampoco_pasa_del_tope() -> None:
    import zlib

    # Cada flujo (20 MiB, con la suma final rota) cabe solo en el tope; los dos juntos, no.
    # pdfminer los vuelve a descomprimir por otro camino, que también debe descontar.
    comprimido = zlib.compress(b" " * (20 * 1024 * 1024), 9)
    danado = comprimido[:-4] + b"\0\0\0\0"
    assert _rechazo(_pdf_con_flujo(danado)) != "pdf_demasiado_grande"
    assert _rechazo(_pdf_con_flujo(danado, danado)) == "pdf_demasiado_grande"


@pytest.mark.parametrize("filtro", ["/LZWDecode", "/RunLengthDecode"])
def test_los_filtros_que_las_nominas_no_usan_se_rechazan(filtro: str) -> None:
    assert _rechazo(_pdf_con_flujo(b"\x80\x0b\x60\x50", filtro=filtro)) == "pdf_demasiado_grande"


def test_despues_de_un_rechazo_una_nomina_normal_se_sigue_leyendo() -> None:
    import zlib

    _rechazo(_pdf_con_flujo(zlib.compress(b" " * (64 * 1024 * 1024), 9)))
    assert _presupuesto.restante is None  # el tope no queda puesto fuera de una lectura
    assert len(leer_nomina(generar([ANA, LUIS])).filas) == 2


# --- PDF con forma rara: 422 con mensaje, nunca 500 (revisión del 12-12-2026) ----------------


def test_un_texto_suelto_junto_al_numero_de_orden_rechaza_la_nomina() -> None:
    # La «X» queda a la altura de la fila 1, en la columna del orden: «1 X» no es un número.
    with pytest.raises(NominaRechazadaError) as exc:
        leer_nomina(generar([ANA, LUIS], extras=((19, 251.0, "X"),)))
    assert exc.value.codigo == "nomina_incompatible"
    assert "número de orden" in exc.value.mensaje


def test_un_superindice_en_el_resumen_no_rompe_la_lectura() -> None:
    # «0²»: `isdigit()` lo aceptaba y `int()` fallaba.
    assert _rechazo(generar([ANA, LUIS], extras=((83, 506, "²"),))) == "nomina_sin_resumen"


def test_un_valueerror_o_indexerror_del_analisis_es_nomina_incompatible(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    from app.modules.imports import lector

    for error in (ValueError("QUISPE ROJAS"), IndexError("fuera de rango")):

        def fallar(_: object, error: Exception = error) -> None:
            raise error

        monkeypatch.setattr(lector, "_analizar", fallar)
        assert _rechazo(generar([ANA])) == "nomina_incompatible"
    # El registro no lleva el texto de la excepción (podría traer nombres de la nómina).
    assert "Nómina con forma no prevista: ValueError" in caplog.text
    assert "QUISPE" not in caplog.text


def test_un_error_del_programa_no_se_disfraza_de_nomina_rechazada(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.modules.imports import lector

    def fallar(_: object) -> None:
        raise TypeError("error del programa")

    monkeypatch.setattr(lector, "_analizar", fallar)
    with pytest.raises(TypeError):
        leer_nomina(generar([ANA]))
