"""Rangos con el año escrito (revisión del 12-12-2026, hallazgos menores): «del 03-05-2025 al
09-11-2025» se leía como el rango del año en curso. Datos ficticios."""

from datetime import date

import pytest

from app.modules.assistant import extraer
from app.modules.assistant.fechas import FechaInvalidaError, resolver
from app.modules.assistant.filtro import filtrar
from app.modules.assistant.frecuentes import frase_de
from app.modules.assistant.intenciones import Interpretacion
from app.modules.assistant.interprete_local import InterpreteLocal
from tests.assistant.test_servicio import HOY, contexto, preguntar


@pytest.mark.parametrize(
    ("frase", "cuando"),
    [
        ("faltas del 03-05-2025 al 09-11-2025", "rango:3-5-2025:9-11-2025"),
        ("desde el 03-05-2026 hasta el 09-11-2026", "rango:3-5-2026:9-11-2026"),
        ("del 3/5/25 al 9/11/25", "rango:3-5-2025:9-11-2025"),
        ("del 3 de mayo de 2025 al 9 de noviembre de 2025", "rango:3-5-2025:9-11-2025"),
        # El año en una sola punta vale para las dos.
        ("del 3 al 9 de noviembre de 2025", "rango:3-11-2025:9-11-2025"),
        ("del 15-12 al 10-01-2026", "rango:15-12-2025:10-1-2026"),
        ("del 03-05-2025 al 09-11", "rango:3-5-2025:9-11-2025"),
        # Sin año, como antes.
        ("desde el 03-05 hasta el 09-11", "rango:3-5:9-11"),
        ("desde el 1-10-2026 hasta hoy", "rango:1-10-2026:h"),
    ],
)
def test_el_rango_conserva_el_anio(frase: str, cuando: str) -> None:
    assert extraer.cuando(extraer.normalizar(frase)) == cuando
    assert Interpretacion.model_validate({"intencion": "estadisticas", "cuando": cuando})


def test_el_interprete_entrega_el_rango_con_anio() -> None:
    resultado = InterpreteLocal().interpretar_sincrono(
        filtrar("estadisticas de 5A del 03-05-2025 al 09-11-2025", contexto().indice).texto
    )
    assert resultado is not None and resultado.cuando == "rango:3-5-2025:9-11-2025"


def test_resolver_usa_el_anio_del_rango() -> None:
    periodo = resolver("rango:3-5-2025:9-11-2025", HOY)
    assert (periodo.desde, periodo.hasta) == (date(2025, 5, 3), date(2025, 11, 9))
    assert periodo.texto == "del sábado 3 de mayo de 2025 al domingo 9 de noviembre de 2025"
    # Sin año, el mismo rango es del año en curso.
    assert resolver("rango:3-5:9-11", HOY).desde == date(2026, 5, 3)
    # En enero, con el año escrito no se corre al año anterior.
    assert resolver("rango:3-5-2026:9-11-2026", date(2027, 1, 10)).desde == date(2026, 5, 3)
    with pytest.raises(FechaInvalidaError, match="31 de febrero de 2025"):
        resolver("rango:31-2-2025:9-11-2025", HOY)


def test_la_frecuente_dice_el_anio_del_rango() -> None:
    frase = frase_de("estadisticas", {"cuando": "rango:3-5-2025:9-11-2025"})
    assert frase is not None and "del 3 de mayo de 2025 al 9 de noviembre de 2025" in frase


async def test_un_rango_fuera_del_anio_escolar_lo_dice_y_no_consulta() -> None:
    r, _, consultas = await preguntar(
        "estadisticas del 03-05-2025 al 09-11-2025",
        {"intencion": "estadisticas", "cuando": "rango:3-5-2025:9-11-2025"},
    )
    assert r.texto.startswith("Solo se consulta el año escolar actual")
    assert "del 3 de mayo de 2025 al 9 de noviembre de 2025 queda fuera." in r.texto
    assert consultas.llamadas == []


async def test_un_rango_en_parte_fuera_lo_dice() -> None:
    r, _, consultas = await preguntar(
        "estadisticas del 01-01-2026 al 09-11-2026",
        {"intencion": "estadisticas", "cuando": "rango:1-1-2026:9-11-2026"},
    )
    assert "queda fuera en parte" in r.texto
    assert "entre el 9 de marzo de 2026 y el 18 de diciembre de 2026" in r.texto
    assert consultas.llamadas == []


async def test_un_rango_con_anio_dentro_del_anio_escolar_consulta_ese_rango() -> None:
    _, _, consultas = await preguntar(
        "estadisticas desde el 03-05-2026 hasta el 09-11-2026",
        {"intencion": "estadisticas", "cuando": "rango:3-5-2026:9-11-2026"},
    )
    assert consultas.llamadas
    assert all(
        date(2026, 5, 3) <= ll[1] and ll[2] <= date(2026, 11, 9)
        for ll in consultas.llamadas
        if ll[0] == "estadisticas"
    )
    assert any(ll[0] == "estadisticas" for ll in consultas.llamadas)
