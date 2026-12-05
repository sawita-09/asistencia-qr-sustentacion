"""Del «cuando» simbólico a fechas (RF-ASE-02). Hoy fijo: martes 1 de diciembre de 2026."""

from datetime import date

import pytest

from app.modules.assistant.fechas import FechaInvalidaError, resolver

HOY = date(2026, 12, 1)  # martes


@pytest.mark.parametrize(
    ("cuando", "desde", "hasta"),
    [
        (None, date(2026, 12, 1), date(2026, 12, 1)),
        ("hoy", date(2026, 12, 1), date(2026, 12, 1)),
        ("ayer", date(2026, 11, 30), date(2026, 11, 30)),
        ("manana", date(2026, 12, 2), date(2026, 12, 2)),
        ("esta_semana", date(2026, 11, 30), date(2026, 12, 1)),
        ("semana_pasada", date(2026, 11, 23), date(2026, 11, 27)),
        ("este_mes", date(2026, 12, 1), date(2026, 12, 1)),
        ("mes_pasado", date(2026, 11, 1), date(2026, 11, 30)),
        ("mes:11", date(2026, 11, 1), date(2026, 11, 30)),
        ("mes:12", date(2026, 12, 1), date(2026, 12, 1)),
        ("dia:jueves", date(2026, 11, 26), date(2026, 11, 26)),
        ("dia:martes", date(2026, 12, 1), date(2026, 12, 1)),
        ("dia:lunes", date(2026, 11, 30), date(2026, 11, 30)),
        ("fecha:26", date(2026, 11, 26), date(2026, 11, 26)),  # sin mes: el 26 ya pasado
        ("fecha:1", date(2026, 12, 1), date(2026, 12, 1)),
        ("fecha:26-11", date(2026, 11, 26), date(2026, 11, 26)),
    ],
)
def test_resuelve_hacia_el_pasado(cuando: str | None, desde: date, hasta: date) -> None:
    periodo = resolver(cuando, HOY)
    assert (periodo.desde, periodo.hasta) == (desde, hasta)


def test_en_el_calendario_el_dia_es_el_proximo() -> None:
    assert resolver("dia:lunes", HOY, futuro=True).desde == date(2026, 12, 7)
    assert resolver("dia:jueves", HOY, futuro=True).desde == date(2026, 12, 3)


def test_un_mes_posterior_a_hoy_es_del_anio_pasado() -> None:
    # En marzo, «noviembre» es el del año anterior (el año escolar no cruza diciembre).
    assert resolver("mes:11", date(2027, 3, 15)).desde == date(2026, 11, 1)


def test_el_texto_dice_que_periodo_se_uso() -> None:
    assert resolver(None, HOY).texto == "hoy, martes 1 de diciembre"
    assert resolver("dia:jueves", HOY).texto == "jueves 26 de noviembre"
    assert resolver("mes:11", HOY).texto == "noviembre de 2026"


def test_una_fecha_que_no_existe_se_dice() -> None:
    with pytest.raises(FechaInvalidaError, match="El 31 de febrero no existe"):
        resolver("fecha:31-2", HOY)


@pytest.mark.parametrize(
    ("cuando", "esperado"),
    [
        (
            "fecha:23-10",
            date(2026, 11, 23),
        ),  # el modelo inventó octubre: el lunes 23 es de noviembre
        ("fecha:23", date(2026, 11, 23)),
        ("fecha:23-11", date(2026, 11, 23)),
    ],
)
def test_el_dia_de_la_semana_nombrado_manda_sobre_el_mes(cuando: str, esperado: date) -> None:
    assert resolver(cuando, HOY, dia_semana=0).desde == esperado


def test_un_dia_sin_mes_hacia_el_futuro_es_el_proximo() -> None:
    assert resolver("fecha:26", HOY, futuro=True).desde == date(2026, 12, 26)
    assert resolver("fecha:23", HOY, futuro=True, dia_semana=2).desde == date(2026, 12, 23)


def test_en_el_calendario_la_semana_y_el_mes_van_hasta_el_final() -> None:
    semana = resolver("esta_semana", HOY, futuro=True)
    assert (semana.desde, semana.hasta) == (date(2026, 11, 30), date(2026, 12, 4))
    mes = resolver("este_mes", HOY, futuro=True)
    assert (mes.desde, mes.hasta, mes.texto) == (
        date(2026, 12, 1),
        date(2026, 12, 31),
        "diciembre de 2026",
    )


def test_anteayer_son_dos_dias_antes() -> None:
    from datetime import date

    from app.modules.assistant.fechas import resolver

    periodo = resolver("anteayer", date(2026, 12, 4))
    assert (periodo.desde, periodo.hasta) == (date(2026, 12, 2), date(2026, 12, 2))
    assert periodo.texto.startswith("anteayer")


# Rangos «desde… hasta…» (prueba de la responsable, 05-12-2026).
@pytest.mark.parametrize(
    ("cuando", "desde", "hasta", "texto"),
    [
        (
            "rango:3-5:9-11",
            date(2026, 5, 3),
            date(2026, 11, 9),
            "del domingo 3 de mayo al lunes 9 de noviembre",
        ),
        ("rango:1-5:u-11", date(2026, 5, 1), date(2026, 11, 30), "de mayo a noviembre de 2026"),
        ("rango:1-10:h", date(2026, 10, 1), HOY, "del jueves 1 de octubre hasta hoy"),
        # Termina después de hoy: se corta en hoy.
        ("rango:20-11:20-12", date(2026, 11, 20), HOY, "del viernes 20 de noviembre hasta hoy"),
    ],
)
def test_rango_de_fechas(cuando: str, desde: date, hasta: date, texto: str) -> None:
    periodo = resolver(cuando, HOY)
    assert (periodo.desde, periodo.hasta, periodo.texto) == (desde, hasta, texto)


@pytest.mark.parametrize("cuando", ["rango:9-11:3-5", "rango:31-11:3-12"])
def test_un_rango_al_reves_o_con_un_dia_que_no_existe(cuando: str) -> None:
    with pytest.raises(FechaInvalidaError):
        resolver(cuando, HOY)
