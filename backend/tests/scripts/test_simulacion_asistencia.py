"""Generador de asistencia simulada (F18-B1): calendario, perfiles, verdad y fragmento SQL."""

from collections import defaultdict
from collections.abc import Callable
from datetime import date
from pathlib import Path

import pytest

from scripts.simulacion_asistencia import (
    SEMILLA_DEMO,
    Registro,
    Simulacion,
    aulas_extra,
    calendario_demo,
    main,
    poblacion_aleatoria,
    poblacion_demo,
    simular,
    sql_demo,
)

FECHA = date(2026, 12, 7)


@pytest.fixture(scope="module")
def sim() -> Simulacion:
    return simular(poblacion_demo(), calendario_demo(FECHA), SEMILLA_DEMO)


def _por_estudiante(sim: Simulacion) -> dict[str, list[Registro]]:
    por: dict[str, list[Registro]] = defaultdict(list)
    for r in sim.registros:
        por[r.clave].append(r)
    return por


def _clave(sim: Simulacion, perfil: str, intensidad: str | None = None) -> list[str]:
    return [
        e.clave
        for e in sim.estudiantes
        if e.perfil == perfil and (intensidad is None or e.intensidad == intensidad)
    ]


def _tasa(
    rs: list[Registro], clasif: tuple[str, ...], cond: Callable[[Registro], bool] = lambda r: True
) -> float:
    elegidos = [r for r in rs if cond(r)]
    return sum(r.clasificacion in clasif for r in elegidos) / len(elegidos)


def _cae_en(dia: int) -> Callable[[Registro], bool]:
    return lambda r: r.fecha.isoweekday() == dia


def _no_cae_en(dia: int) -> Callable[[Registro], bool]:
    return lambda r: r.fecha.isoweekday() != dia


def test_calendario_de_la_demo() -> None:
    cal = calendario_demo(FECHA)
    assert cal.inicio == date(2026, 3, 16)
    assert cal.fin == date(2026, 12, 18)
    assert cal.dias[-1] == date(2026, 12, 4)  # víspera lectiva del lunes 7
    assert all(d.isoweekday() <= 5 and d < FECHA for d in cal.dias)
    cerrados = {d for d, _, _ in cal.no_lectivos}
    assert not cerrados & set(cal.dias)
    assert {date(2026, 4, 2), date(2026, 10, 8), date(2026, 12, 8)} <= cerrados
    # Vacaciones de medio año: del 27-07 al 07-08 (con los feriados del 28 y 29).
    assert {d for d, c, _ in cal.no_lectivos if c == "VACACIONES"} == {
        date(2026, 7, 27),
        date(2026, 7, 30),
        date(2026, 7, 31),
        *(date(2026, 8, k) for k in (3, 4, 5, 6, 7)),
    }
    assert len(cal.dias) == 175
    # Puentes: el viernes 9 de octubre (tras el feriado del jueves) y el lunes 10 de agosto.
    assert {date(2026, 10, 9), date(2026, 8, 10)} <= cal.puentes()


def test_demo_temprana_tiene_historia() -> None:
    cal = calendario_demo(date(2026, 4, 20))
    assert cal.inicio == date(2026, 2, 4)
    assert len(cal.dias) > 40


def test_reproducible_y_sensible_a_la_semilla(sim: Simulacion) -> None:
    otra = simular(poblacion_demo(), calendario_demo(FECHA), SEMILLA_DEMO)
    assert otra.registros == sim.registros
    distinta = simular(poblacion_demo(SEMILLA_DEMO + 1), calendario_demo(FECHA), SEMILLA_DEMO + 1)
    assert distinta.registros != sim.registros


def test_un_registro_por_estudiante_y_dia(sim: Simulacion) -> None:
    claves = {(r.clave, r.fecha) for r in sim.registros}
    assert len(claves) == len(sim.registros) == len(sim.estudiantes) * len(sim.calendario.dias)
    assert {r.clasificacion for r in sim.registros} == {
        "PUNTUAL",
        "TARDANZA",
        "FALTA",
        "FALTA_JUSTIFICADA",
    }
    for r in sim.registros:
        assert (r.hora is None) == r.clasificacion.startswith("FALTA")


def test_tasas_globales_creibles(sim: Simulacion) -> None:
    faltas = _tasa(list(sim.registros), ("FALTA", "FALTA_JUSTIFICADA"))
    tardanzas = _tasa(list(sim.registros), ("TARDANZA",))
    assert 0.03 < faltas < 0.08
    assert 0.03 < tardanzas < 0.10


def test_posiciones_del_guion_quedan_estables(sim: Simulacion) -> None:
    perfil = {e.clave: e.perfil for e in sim.estudiantes}
    for i in range(1, 8):
        assert perfil[f"1A-{i:02d}"] == "ESTABLE"
    assert perfil["1B-01"] == perfil["2A-01"] == perfil["2B-05"] == "ESTABLE"
    assert [perfil[f"3A-0{i}"] for i in (1, 2, 3)] == ["F14_SUBE", "F14_RACHA", "F14_TARDANZAS"]
    ultimo = sim.calendario.dias[-1]
    assert (
        next(r for r in _por_estudiante(sim)["1A-04"] if r.fecha == ultimo).clasificacion
        == "PUNTUAL"
    )


def test_falta_un_dia_fijo(sim: Simulacion) -> None:
    por = _por_estudiante(sim)
    for e in sim.estudiantes:
        if e.perfil != "FALTA_DIA":
            continue
        dia = e.parametros["dia"]
        en_dia = _tasa(por[e.clave], ("FALTA",), _cae_en(dia))
        otros = _tasa(por[e.clave], ("FALTA",), _no_cae_en(dia))
        minimo = 0.35 if e.intensidad == "FUERTE" else 0.15
        assert en_dia > minimo and en_dia > 3 * otros, e.clave
        assert e.esperado == (f"P1_FALTAS_{'LUNES' if dia == 1 else 'VIERNES'}",)


def test_tarde_un_dia_fijo(sim: Simulacion) -> None:
    por = _por_estudiante(sim)
    for clave in _clave(sim, "TARDE_DIA"):
        e = next(x for x in sim.estudiantes if x.clave == clave)
        dia = e.parametros["dia"]
        en_dia = _tasa(por[clave], ("TARDANZA",), _cae_en(dia))
        otros = _tasa(por[clave], ("TARDANZA",), _no_cae_en(dia))
        assert en_dia > 0.3 and en_dia > 3 * otros, clave


def test_pareja_falta_junta(sim: Simulacion) -> None:
    por = _por_estudiante(sim)
    grupos: dict[str, list[str]] = defaultdict(list)
    fuerte: dict[str, bool] = {}
    for e in sim.estudiantes:
        if e.perfil == "PAREJA":
            grupos[str(e.parametros["grupo"])].append(e.clave)
            fuerte[str(e.parametros["grupo"])] = e.intensidad == "FUERTE"
            assert e.esperado == ("P3_JUNTOS",)
    assert len(grupos) == 2
    for grupo, (a, b) in grupos.items():
        fa = {r.fecha for r in por[a] if r.clasificacion == "FALTA"}
        fb = {r.fecha for r in por[b] if r.clasificacion == "FALTA"}
        # Por azar (bases de 0,5 % a 3,5 %) coincidirían menos de una vez en el año.
        assert len(fa & fb) >= (10 if fuerte[grupo] else 5)
        assert len(fa & fb) >= (0.6 if fuerte[grupo] else 0.4) * min(len(fa), len(fb))


def test_controles_negativos_no_coinciden(sim: Simulacion) -> None:
    """Dos faltones de la misma aula casi nunca faltan juntos por azar."""
    por = _por_estudiante(sim)
    a, b = _clave(sim, "FALTON_OCASIONAL")[:2]
    assert a[:2] == b[:2]
    fa = {r.fecha for r in por[a] if r.clasificacion == "FALTA"}
    fb = {r.fecha for r in por[b] if r.clasificacion == "FALTA"}
    assert len(fa & fb) <= 4


def test_justificadas_solo_en_sus_perfiles(sim: Simulacion) -> None:
    por = _por_estudiante(sim)
    perfil = {e.clave: e.perfil for e in sim.estudiantes}
    for clave, rs in por.items():
        if any(r.clasificacion == "FALTA_JUSTIFICADA" for r in rs):
            assert perfil[clave] in ("ENFERMEDAD", "CITA_LUNES_JUSTIFICADA"), clave
    for clave in _clave(sim, "CITA_LUNES_JUSTIFICADA"):
        just = [r for r in por[clave] if r.clasificacion == "FALTA_JUSTIFICADA"]
        assert len(just) >= 15 and all(r.fecha.isoweekday() == 1 for r in just)
    dias = sim.calendario.dias
    for clave in _clave(sim, "ENFERMEDAD"):
        indices = [
            dias.index(r.fecha) for r in por[clave] if r.clasificacion == "FALTA_JUSTIFICADA"
        ]
        assert len(indices) >= 3 and max(indices) < len(dias) - 10


def test_cambios_de_tendencia(sim: Simulacion) -> None:
    por = _por_estudiante(sim)
    for clave in _clave(sim, "EMPEORA"):
        antes = _tasa(por[clave], ("FALTA",), lambda r: r.fecha < date(2026, 8, 20))
        despues = _tasa(por[clave], ("FALTA",), lambda r: r.fecha >= date(2026, 9, 25))
        assert despues > 0.1 and despues > 3 * antes, clave
    for clave in _clave(sim, "MEJORA"):
        antes = _tasa(por[clave], ("FALTA",), lambda r: r.fecha < date(2026, 6, 15))
        despues = _tasa(por[clave], ("FALTA",), lambda r: r.fecha >= date(2026, 8, 10))
        assert antes > 2 * despues, clave
    for clave in _clave(sim, "ABANDONO"):
        ultimos = por[clave][-10:]
        assert sum(r.clasificacion == "FALTA" for r in ultimos) >= 7, clave


def test_patrones_de_f14_exactos(sim: Simulacion) -> None:
    por = _por_estudiante(sim)

    def ultimos(clave: str) -> str:
        return "".join(r.clasificacion[0] for r in por[clave][-10:])

    assert ultimos("3A-01") == "PFPPFPFPFP"
    assert ultimos("3A-02") == "PPPPPPPFFF"
    assert ultimos("3A-03") == "PTPTPTTPTT"


def test_paros_y_dias_especiales(sim: Simulacion) -> None:
    assert [p.month for p in sim.paros] == [5, 10]
    for paro in sim.paros:
        del_dia = [r for r in sim.registros if r.fecha == paro]
        assert _tasa(del_dia, ("FALTA", "FALTA_JUSTIFICADA")) > 0.35


def test_fragmento_sql(sim: Simulacion) -> None:
    sql = sql_demo(sim)
    assert sql.count("from stdin with (format csv);") == sql.count("\n\\.\n") == 7
    assert "create schema simulacion;" in sql
    assert "revoke all on schema simulacion from public, anon, authenticated, service_role;" in sql
    bloque = sql.split("copy demo_plan")[1].split("\\.")[0]
    assert len(bloque.strip().splitlines()) - 1 == len(sim.registros)  # sin la línea del copy
    assert '""dia"": 1' in sql  # JSON con las comillas dobladas del CSV
    assert "{P1_FALTAS_LUNES}" in sql


def test_poblacion_aleatoria_para_entrenar() -> None:
    est = poblacion_aleatoria(7, aulas=10)
    assert len(est) == 280
    perfiles = {e.perfil for e in est}
    assert {"ESTABLE", "EMPEORA", "ABANDONO"} <= perfiles
    por_clave = {e.clave: e for e in est}
    for e in est:
        if e.perfil == "PAREJA":
            (otro,) = e.parametros["companeros"]
            assert por_clave[otro].perfil == "PAREJA"
            assert por_clave[otro].parametros["grupo"] == e.parametros["grupo"]
    assert poblacion_aleatoria(7, aulas=10) == est


def test_linea_de_ordenes(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["demo", "--fecha", "2026-12-07", "--verdad", str(tmp_path / "v.json")]) == 0
    assert "copy demo_plan" in capsys.readouterr().out
    assert (tmp_path / "v.json").read_text(encoding="utf-8").startswith("[")
    assert main(["csv", "--aulas", "2", "--salida", str(tmp_path / "csv")]) == 0
    lineas = (tmp_path / "csv" / "registros.csv").read_text(encoding="utf-8").splitlines()
    assert lineas[0] == "clave,fecha,clasificacion,hora" and len(lineas) == 1 + 56 * 175


def test_aulas_extra_para_la_sustentacion() -> None:
    # 09-12-2026: la demo en la nube pasa a 1.º-5.º con secciones A-D (~650 estudiantes).
    guion = poblacion_demo()
    extra = aulas_extra(SEMILLA_DEMO, 4)
    aulas = {e.aula for e in guion + extra}
    assert len(aulas) == 20
    assert 600 <= len(guion) + len(extra) <= 700
    # Las aulas del guion no se repiten ni cambian.
    assert not {e.aula for e in guion} & {e.aula for e in extra}
    assert poblacion_demo() == guion
    assert aulas_extra(SEMILLA_DEMO, 4) == extra
    sim = simular(guion + extra, calendario_demo(FECHA), SEMILLA_DEMO)
    assert sim.aulas[:5] == simular(guion, calendario_demo(FECHA), SEMILLA_DEMO).aulas
