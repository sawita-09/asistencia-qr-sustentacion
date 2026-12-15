"""Características y objetivo de la predicción del riesgo (F19): la referencia que SQL reproduce."""

from datetime import date, timedelta

import pytest

from scripts.riesgo_caracteristicas import (
    NOMBRES,
    Dia,
    caracteristicas,
    objetivo,
    probabilidad,
    regla_simple,
    tasa_aula_otros,
)


def _dias(patron: str, inicio: date = date(2026, 3, 16)) -> list[Dia]:
    """Un día lectivo (lunes a viernes) por letra: P puntual, T tardanza, F falta, J justificada."""
    letras = {"P": "PUNTUAL", "T": "TARDANZA", "F": "FALTA", "J": "JUSTIFICADA"}
    dias, d = [], inicio
    for letra in patron:
        while d.isoweekday() > 5:
            d += timedelta(days=1)
        dias.append(Dia(d, letras[letra]))
        d += timedelta(days=1)
    return dias


def test_menos_de_40_dias_no_da_caracteristicas() -> None:
    assert caracteristicas(_dias("P" * 39), 0.0) is None
    assert caracteristicas(_dias("P" * 40), 0.0) is not None


def test_ventanas_racha_ultima_falta_y_dia_concentrado() -> None:
    # 40 días: 20 antiguos con 2 faltas; 20 recientes con 4 faltas, las dos últimas seguidas.
    antiguos = "PFPPPPPPPPFPPPPPPPPP"
    recientes = "PPPPFPPPPPPPTPFPPPFF"
    x = caracteristicas(_dias(antiguos + recientes), 0.05)
    assert x is not None
    assert x["f10"] == 3 and x["f20"] == 4 and x["f40"] == 6
    assert x["racha"] == 2
    assert x["t20"] == 1
    assert x["dias_ultima"] == 0
    assert x["max_dia"] >= 2
    assert x["tasa_aula"] == 0.05
    assert set(x) == set(NOMBRES)


def test_sin_faltas_en_40_dias() -> None:
    x = caracteristicas(_dias("F" * 5 + "P" * 40), 0.0)
    assert x is not None
    assert x["f40"] == 0 and x["racha"] == 0 and x["dias_ultima"] == 40 and x["max_dia"] == 0


def test_la_justificada_no_cuenta_como_falta() -> None:
    x = caracteristicas(_dias("P" * 37 + "JJJ"), 0.0)
    assert x is not None
    assert x["f10"] == 0 and x["racha"] == 0


def test_objetivo_tres_faltas_en_los_siguientes_20() -> None:
    assert objetivo(_dias("FPFPPPPPPPPPPPPPPPFP")) is True
    assert objetivo(_dias("FPFPPPPPPPPPPPPPPPPP")) is False
    assert objetivo(_dias("FFF" + "P" * 16)) is None  # solo 19 días: incompleto
    assert objetivo(_dias("P" * 20 + "FFF")) is False  # las faltas del día 21 ya no cuentan


def test_tasa_del_aula_sin_contarse() -> None:
    hasta = date(2026, 6, 1)
    secuencias = {
        "1A-01": _dias("F" * 30),
        "1A-02": _dias("P" * 10 + "F" * 20),
        "1A-03": _dias("P" * 30),
        "1B-01": _dias("F" * 30),
    }
    aula_de = {k: k[:2] for k in secuencias}
    assert tasa_aula_otros(secuencias, aula_de, "1A-01", hasta) == pytest.approx(20 / 40)
    assert tasa_aula_otros(secuencias, aula_de, "1B-01", hasta) == 0.0


def test_tasa_del_aula_solo_con_quienes_siguen() -> None:
    """Hallazgo 43: el retirado y el trasladado no cuentan en el aula que dejaron."""
    hasta = date(2026, 6, 1)
    secuencias = {
        "base": _dias("P" * 30),
        "compa": _dias("P" * 28 + "FF"),
        "retirado": _dias("F" * 30),
        "trasladado": _dias("F" * 30),
        "be": _dias("P" * 30),
    }
    aula_de = {"base": "1A", "compa": "1A", "retirado": "1A", "trasladado": "1A", "be": "1B"}
    vigente = {"base": "1A", "compa": "1A", "trasladado": "1B", "be": "1B"}  # sin el retirado
    assert tasa_aula_otros(secuencias, aula_de, "base", hasta, vigente) == pytest.approx(2 / 20)
    assert tasa_aula_otros(secuencias, aula_de, "be", hasta, vigente) == pytest.approx(20 / 20)
    # Sin asignaciones (la simulación): todos siguen en su aula.
    assert tasa_aula_otros(secuencias, aula_de, "base", hasta) == pytest.approx(42 / 60)


def test_probabilidad_y_regla_simple() -> None:
    x = dict.fromkeys(NOMBRES, 0.0)
    assert probabilidad(x, 0.0, dict.fromkeys(NOMBRES, 0.0)) == 0.5
    x["f20"] = 2
    assert probabilidad(x, -1.0, {**dict.fromkeys(NOMBRES, 0.0), "f20": 0.5}) == 0.5
    assert regla_simple(x) is True
    x["f20"] = 1
    assert regla_simple(x) is False
