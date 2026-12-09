"""Generador de asistencia SIMULADA con perfiles de estudiante (F18-B1, sirve también a F19).

Datos 100 % ficticios y reproducibles (semilla fija). Para cada estudiante simulado se guarda
la **verdad**: su perfil, sus parámetros y los patrones que debería detectar el sistema. Con
esa verdad se mide después si los patrones (F18) y la predicción (F19) aciertan y cuántas
falsas alarmas dan.

Usos:
    # Fragmento SQL que la semilla de la demostración lee primero (supabase/demo/entorno_demo.sh)
    uv run python scripts/simulacion_asistencia.py demo --fecha 2026-12-07 > fragmento.sql
    # Población más grande, en CSV, para entrenar y evaluar la predicción (F19)
    uv run python scripts/simulacion_asistencia.py csv --aulas 24 --salida /tmp/simulacion

Solo usa la biblioteca estándar: corre con cualquier Python 3.13 o posterior.

Cómo se decide cada día de un estudiante (en este orden):
1. falta justificada por un episodio de enfermedad o por una cita fija (perfiles ENFERMEDAD y
   CITA_LUNES_JUSTIFICADA);
2. falta junto con su pareja (perfil PAREJA: un mismo evento al azar para los dos);
3. falta por «puente» (día lectivo pegado a un feriado o a las vacaciones; perfil PUENTE);
4. falta con la probabilidad del día: la base del perfil, por el día de la semana (todos faltan
   algo más los viernes), por la estación (más en invierno), por un «día difícil» del aula y
   por un paro de transporte (dos días del año en toda la institución);
5. si asistió, tardanza con su probabilidad; si no, puntual.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import random
import sys
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import TypedDict
from zoneinfo import ZoneInfo

SEMILLA_DEMO = 20261207
VERSION = "1"

DIAS = {1: "LUNES", 2: "MARTES", 3: "MIERCOLES", 4: "JUEVES", 5: "VIERNES"}

# Factores que afectan a TODOS los estudiantes (realismo; no son patrones de nadie).
FACTOR_FALTA_DIA_SEMANA = {1: 1.1, 2: 1.0, 3: 0.95, 4: 1.0, 5: 1.25}
FACTOR_TARDANZA_DIA_SEMANA = {1: 1.2, 2: 1.0, 3: 1.0, 4: 1.0, 5: 1.05}
PROBABILIDAD_DIA_DIFICIL = 0.04  # por aula y día: lluvia, evento del barrio…
FACTOR_DIA_DIFICIL = 2.5
PROBABILIDAD_FALTA_PARO = 0.5  # paro de transporte: aula «atípica» (F14 no lo cuenta)


# ---------------------------------------------------------------------------------------------
# Calendario
# ---------------------------------------------------------------------------------------------
@dataclass(frozen=True)
class Calendario:
    """Año escolar simulado. `dias` son los días lectivos de la historia (antes de `fecha`)."""

    anio: int
    inicio: date
    fin: date
    fecha: date
    no_lectivos: tuple[tuple[date, str, str], ...]  # (fecha, categoría, motivo)
    dias: tuple[date, ...]

    def puentes(self) -> frozenset[date]:
        """Días lectivos pegados (antes o después) a un día de semana no lectivo."""
        cerrados = {d for d, _, _ in self.no_lectivos}
        dias = set(self.dias)
        resultado = set()
        for d in dias:
            antes = _dia_habil_anterior(d)
            despues = _dia_habil_siguiente(d)
            if antes in cerrados or despues in cerrados:
                resultado.add(d)
        return frozenset(resultado)


def _dia_habil_anterior(d: date) -> date:
    d -= timedelta(days=1)
    while d.isoweekday() > 5:
        d -= timedelta(days=1)
    return d


def _dia_habil_siguiente(d: date) -> date:
    d += timedelta(days=1)
    while d.isoweekday() > 5:
        d += timedelta(days=1)
    return d


def calendario_demo(fecha: date, fin_anio: date | None = None) -> Calendario:
    """El calendario de la semilla de demostración (misma regla que tenía semilla_demo.sql).

    fin_anio: último día del año escolar si no es el 18-12 (la demostración en la nube para la
    sustentación del 21-12 alarga el año para que ese día sea lectivo)."""
    anio = fecha.year
    inicio = date(anio, 3, 16)
    fin = fin_anio or date(anio, 12, 18)
    # Una demo temprana en el año: que haya al menos dos meses y medio de historia.
    if fecha < inicio + timedelta(days=75):
        inicio = max(date(anio, 1, 5), fecha - timedelta(days=75))
    if fecha > fin:
        fin = date(anio, 12, 31)
    feriados = [
        (date(anio, 4, 2), "Jueves Santo"),
        (date(anio, 4, 3), "Viernes Santo"),
        (date(anio, 5, 1), "Día del Trabajo"),
        (date(anio, 6, 29), "San Pedro y San Pablo"),
        (date(anio, 7, 28), "Fiestas Patrias"),
        (date(anio, 7, 29), "Fiestas Patrias"),
        (date(anio, 8, 30), "Santa Rosa de Lima"),
        (date(anio, 10, 8), "Combate de Angamos"),
        (date(anio, 11, 1), "Día de Todos los Santos"),
        (date(anio, 12, 8), "Inmaculada Concepción"),
        (date(anio, 12, 9), "Batalla de Ayacucho"),
    ]
    no_lectivos: list[tuple[date, str, str]] = []
    for d, motivo in feriados:
        # Semana Santa solo cae en esas fechas en 2026.
        if d.month == 4 and anio != 2026:
            continue
        if inicio <= d <= fin and d.isoweekday() <= 5 and d != fecha:
            no_lectivos.append((d, "FERIADO", motivo))
    # Vacaciones de medio año: dos semanas desde el lunes de la semana del 27 de julio.
    lunes = date(anio, 7, 27)
    lunes -= timedelta(days=lunes.isoweekday() - 1)
    ya = {d for d, _, _ in no_lectivos}
    for k in range(12):
        d = lunes + timedelta(days=k)
        if d.isoweekday() <= 5 and inicio <= d <= fin and d != fecha and d not in ya:
            no_lectivos.append((d, "VACACIONES", "Vacaciones de medio año"))
    no_lectivos.sort()
    cerrados = {d for d, _, _ in no_lectivos}
    dias = []
    d = inicio
    while d < fecha:
        if d.isoweekday() <= 5 and d not in cerrados:
            dias.append(d)
        d += timedelta(days=1)
    return Calendario(anio, inicio, fin, fecha, tuple(no_lectivos), tuple(dias))


# ---------------------------------------------------------------------------------------------
# Perfiles y población
# ---------------------------------------------------------------------------------------------
PERFILES = {
    "ESTABLE": "Asiste casi siempre; alguna falta o tardanza suelta",
    "FALTON_OCASIONAL": "Falta más que el resto, pero repartido en todos los días",
    "TARDON": "Llega tarde a menudo, cualquier día",
    "FALTA_DIA": "Falta mucho un día fijo de la semana",
    "TARDE_DIA": "Llega tarde un día fijo de la semana",
    "PUENTE": "Falta los días pegados a feriados y vacaciones",
    "PAREJA": "Falta los mismos días que un compañero de su aula",
    "EMPEORA": "Asistía bien y empeora desde fines de agosto o septiembre",
    "MEJORA": "Faltaba bastante y mejora desde mediados de año",
    "ABANDONO": "Empieza a faltar más y deja de venir en octubre o noviembre",
    "ENFERMEDAD": "Uno o dos episodios de varios días seguidos, justificados",
    "CITA_LUNES_JUSTIFICADA": "Falta muchos lunes por una terapia, siempre justificada",
    "F14_SUBE": "Alerta de F14: 4 faltas en sus últimos 10 días",
    "F14_RACHA": "Alerta de F14: faltó los 3 últimos días",
    "F14_TARDANZAS": "Alerta de F14: 6 tardanzas en sus últimos 10 días",
}


class Parametros(TypedDict, total=False):
    """Parámetros de un estudiante simulado (la verdad); cada perfil usa los suyos."""

    p_falta: float
    p_tarde: float
    dia: int  # día ISO del patrón (1 = lunes)
    p_dia: float
    p_puente: float
    grupo: str
    companeros: list[str]
    q_juntos: float
    cambio_mes_dia: str  # «mm-dd»; el año lo pone el calendario
    p_falta_despues: float
    p_falta_antes: float
    episodios: int
    presente_ultimo_dia: bool


class Extra(TypedDict, total=False):
    """Lo que la composición de un aula fija de antemano para un perfil."""

    dia: int
    grupo: str
    companeros: list[str]
    presente_ultimo_dia: bool


@dataclass(frozen=True)
class Estudiante:
    grado: int
    seccion: str
    idx: int
    perfil: str
    intensidad: str | None = None
    parametros: Parametros = field(default_factory=lambda: Parametros())
    esperado: tuple[str, ...] = ()

    @property
    def clave(self) -> str:
        return f"{self.grado}{self.seccion}-{self.idx:02d}"

    @property
    def aula(self) -> str:
        return f"{self.grado}{self.seccion}"


@dataclass(frozen=True)
class Registro:
    clave: str
    fecha: date
    clasificacion: str  # PUNTUAL, TARDANZA, FALTA o FALTA_JUSTIFICADA
    hora: time | None


@dataclass(frozen=True)
class Simulacion:
    semilla: int
    calendario: Calendario
    estudiantes: tuple[Estudiante, ...]
    registros: tuple[Registro, ...]
    paros: tuple[date, ...]
    aulas: tuple[tuple[int, str, int], ...]  # (grado, sección, cantidad)


def _rng(semilla: int, *partes: object) -> random.Random:
    # Una semilla de texto es determinista en Python (se convierte con SHA-512): cambiar a un
    # estudiante no cambia la historia de los demás.
    return random.Random("-".join([str(semilla), *map(str, partes)]))  # noqa: S311


def _base(rng: random.Random, perfil: str) -> tuple[float, float]:
    """Probabilidad base de faltar y de llegar tarde, según el perfil."""
    if perfil == "FALTON_OCASIONAL":
        return rng.uniform(0.07, 0.11), rng.uniform(0.03, 0.09)
    if perfil == "TARDON":
        return rng.uniform(0.01, 0.035), rng.uniform(0.18, 0.30)
    if perfil.startswith("F14_"):
        return 0.01, 0.03
    return rng.uniform(0.005, 0.035), rng.uniform(0.02, 0.09)


def _mes_dia(rng: random.Random, mes: int, dia: int, holgura: int) -> str:
    """«mm-dd» al azar entre una fecha y `holgura` días después (el año lo pone el calendario)."""
    # Un año no bisiesto cualquiera sirve solo para sumar días.
    return (date(2026, mes, dia) + timedelta(days=rng.randint(0, holgura))).strftime("%m-%d")


def _estudiante(
    semilla: int,
    grado: int,
    seccion: str,
    idx: int,
    perfil: str,
    intensidad: str | None,
    extra: Extra | None = None,
) -> Estudiante:
    """Arma un estudiante con sus parámetros al azar (reproducibles) y lo que se espera ver."""
    extra = extra or Extra()
    rng = _rng(semilla, "perfil", grado, seccion, idx)
    p_falta, p_tarde = _base(rng, perfil)
    par = Parametros(p_falta=round(p_falta, 4), p_tarde=round(p_tarde, 4))
    esperado: list[str] = []
    fuerte = intensidad != "DEBIL"
    if perfil == "FALTA_DIA":
        par["dia"] = extra.get("dia", 1)
        par["p_dia"] = round(rng.uniform(0.42, 0.55) if fuerte else rng.uniform(0.22, 0.28), 4)
        esperado.append(f"P1_FALTAS_{DIAS[par['dia']]}")
    elif perfil == "TARDE_DIA":
        par["dia"] = extra.get("dia", 1)
        par["p_dia"] = round(rng.uniform(0.5, 0.65) if fuerte else rng.uniform(0.3, 0.38), 4)
        esperado.append(f"P1_TARDANZAS_{DIAS[par['dia']]}")
    elif perfil == "PUENTE":
        par["p_puente"] = round(rng.uniform(0.6, 0.75), 4)
        esperado.append("P2_PUENTES")
    elif perfil == "PAREJA":
        par["grupo"] = extra["grupo"]
        par["companeros"] = list(extra["companeros"])
        par["q_juntos"] = 0.09 if fuerte else 0.045
        esperado.append("P3_JUNTOS")
    elif perfil == "EMPEORA":
        par["cambio_mes_dia"] = _mes_dia(rng, 8, 24, 28)
        par["p_falta_despues"] = round(rng.uniform(0.15, 0.22), 4)
        esperado.append("EMPEORA")
    elif perfil == "MEJORA":
        par["cambio_mes_dia"] = _mes_dia(rng, 6, 15, 30)
        par["p_falta_antes"] = round(rng.uniform(0.12, 0.16), 4)
        esperado.append("MEJORA")
    elif perfil == "ABANDONO":
        par["cambio_mes_dia"] = _mes_dia(rng, 10, 15, 31)
        par["p_falta_despues"] = 0.92
        esperado.append("ABANDONO")
    elif perfil == "ENFERMEDAD":
        par["episodios"] = rng.choice([1, 1, 2])
    elif perfil == "CITA_LUNES_JUSTIFICADA":
        par["dia"] = 1
        par["p_dia"] = round(rng.uniform(0.55, 0.7), 4)
    elif perfil == "F14_SUBE":
        esperado.append("F14_FALTAS")
    elif perfil == "F14_RACHA":
        esperado.append("F14_RACHA_FALTAS")
    elif perfil == "F14_TARDANZAS":
        esperado.append("F14_TARDANZAS")
    if extra.get("presente_ultimo_dia"):
        par["presente_ultimo_dia"] = True
    return Estudiante(grado, seccion, idx, perfil, intensidad, par, tuple(esperado))


# Composición de cada aula de la demostración: (perfil, intensidad, extra). Lo que falta para
# completar el aula son estudiantes ESTABLE. Las posiciones se reparten al azar (con la semilla),
# salvo las que el guion de la demo ya usa (ver PROTEGIDOS).
COMPOSICION_DEMO: dict[tuple[int, str], tuple[int, list[tuple[str, str | None, Extra]]]] = {
    (1, "A"): (
        28,
        [
            ("FALTA_DIA", "FUERTE", {"dia": 1}),
            ("PAREJA", "FUERTE", {"grupo": "1A-p1"}),
            ("PAREJA", "FUERTE", {"grupo": "1A-p1"}),
            ("EMPEORA", None, {}),
            ("ENFERMEDAD", None, {}),
            ("PUENTE", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("TARDON", None, {}),
            ("TARDON", None, {}),
        ],
    ),
    (1, "B"): (
        27,
        [
            ("FALTA_DIA", "FUERTE", {"dia": 5}),
            ("TARDE_DIA", "FUERTE", {"dia": 1}),
            ("MEJORA", None, {}),
            ("ABANDONO", None, {}),
            ("CITA_LUNES_JUSTIFICADA", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("TARDON", None, {}),
            ("TARDON", None, {}),
        ],
    ),
    (2, "A"): (
        29,
        [
            ("FALTA_DIA", "DEBIL", {"dia": 1}),
            ("PAREJA", "DEBIL", {"grupo": "2A-p1"}),
            ("PAREJA", "DEBIL", {"grupo": "2A-p1"}),
            ("EMPEORA", None, {}),
            ("ENFERMEDAD", None, {}),
            ("PUENTE", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("TARDON", None, {}),
            ("TARDON", None, {}),
        ],
    ),
    (2, "B"): (
        26,
        [
            ("FALTA_DIA", "DEBIL", {"dia": 5}),
            ("TARDE_DIA", "FUERTE", {"dia": 3}),
            ("EMPEORA", None, {}),
            ("MEJORA", None, {}),
            ("ABANDONO", None, {}),
            ("ENFERMEDAD", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("TARDON", None, {}),
            ("TARDON", None, {}),
        ],
    ),
    (3, "A"): (
        27,
        [
            ("FALTA_DIA", "FUERTE", {"dia": 1}),
            ("CITA_LUNES_JUSTIFICADA", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("FALTON_OCASIONAL", None, {}),
            ("TARDON", None, {}),
        ],
    ),
}
# Posiciones que usa el guion de la demo (carnets impresos y tecleables, familia, salida
# temporal, permanencia, incidencia): quedan ESTABLE. En 3.º A, los n.º 1 a 3 son los de F14.
PROTEGIDOS: dict[tuple[int, str], dict[int, str]] = {
    (1, "A"): dict.fromkeys(range(1, 8), "ESTABLE"),
    (1, "B"): {1: "ESTABLE"},
    (2, "A"): {1: "ESTABLE"},
    (2, "B"): {5: "ESTABLE"},
    (3, "A"): {1: "F14_SUBE", 2: "F14_RACHA", 3: "F14_TARDANZAS"},
}


def poblacion_demo(semilla: int = SEMILLA_DEMO) -> list[Estudiante]:
    """Los estudiantes de la demostración, con su perfil y la verdad de cada uno."""
    estudiantes: list[Estudiante] = []
    for (grado, seccion), (n, perfiles) in COMPOSICION_DEMO.items():
        protegidos = PROTEGIDOS.get((grado, seccion), {})
        libres = [i for i in range(1, n + 1) if i not in protegidos]
        _rng(semilla, "posiciones", grado, seccion).shuffle(libres)
        if len(perfiles) > len(libres):
            raise ValueError(f"{grado}.º {seccion}: más perfiles que posiciones libres")
        asignados: dict[int, tuple[str, str | None, Extra]] = {
            i: (p, None, Extra()) for i, p in protegidos.items()
        }
        for posicion, definicion in zip(libres, perfiles, strict=False):
            asignados[posicion] = definicion
        grupos: dict[str, list[int]] = {}
        for i, (perfil, _, extra) in asignados.items():
            if perfil == "PAREJA":
                grupos.setdefault(extra["grupo"], []).append(i)
        for i in range(1, n + 1):
            perfil, intensidad, extra = asignados.get(i, ("ESTABLE", None, Extra()))
            extra = Extra(**extra)
            if perfil == "PAREJA":
                otros = [j for j in grupos[extra["grupo"]] if j != i]
                extra["companeros"] = [f"{grado}{seccion}-{j:02d}" for j in otros]
            if grado == 1 and seccion == "A" and i == 4:
                # Tiene una salida temporal el último día lectivo: ese día asistió.
                extra["presente_ultimo_dia"] = True
            estudiantes.append(_estudiante(semilla, grado, seccion, i, perfil, intensidad, extra))
    return estudiantes


# Prevalencias para una población grande al azar (entrenamiento de F19). Suman 1.
PREVALENCIAS: tuple[tuple[str, float], ...] = (
    ("ESTABLE", 0.50),
    ("FALTON_OCASIONAL", 0.12),
    ("TARDON", 0.08),
    ("FALTA_DIA", 0.05),
    ("TARDE_DIA", 0.03),
    ("PUENTE", 0.03),
    ("PAREJA", 0.04),
    ("EMPEORA", 0.05),
    ("MEJORA", 0.03),
    ("ABANDONO", 0.02),
    ("ENFERMEDAD", 0.04),
    ("CITA_LUNES_JUSTIFICADA", 0.01),
)


def poblacion_aleatoria(semilla: int, aulas: int, por_aula: int = 28) -> list[Estudiante]:
    """Población de `aulas` aulas (1.º a 5.º, secciones A, B, C…) con perfiles al azar."""
    rng = _rng(semilla, "poblacion")
    estudiantes: list[Estudiante] = []
    for k in range(aulas):
        grado, seccion = 1 + k % 5, chr(ord("A") + k // 5)
        estudiantes += _aula_al_azar(rng, semilla, grado, seccion, por_aula)
    return estudiantes


def _aula_al_azar(
    rng: random.Random, semilla: int, grado: int, seccion: str, n: int
) -> list[Estudiante]:
    """Un aula de `n` estudiantes con perfiles según PREVALENCIAS."""
    nombres, pesos = zip(*PREVALENCIAS, strict=True)
    perfiles = rng.choices(nombres, weights=pesos, k=n)
    # Las parejas van de a dos: si queda una sola, pasa a ESTABLE.
    idx_pareja = [i for i, p in enumerate(perfiles) if p == "PAREJA"]
    if len(idx_pareja) % 2:
        perfiles[idx_pareja.pop()] = "ESTABLE"
    companero = {}
    for a, b in zip(idx_pareja[::2], idx_pareja[1::2], strict=True):
        companero[a], companero[b] = b, a
    estudiantes: list[Estudiante] = []
    for i, perfil in enumerate(perfiles):
        intensidad = (
            rng.choice(["FUERTE", "DEBIL"])
            if perfil in ("FALTA_DIA", "TARDE_DIA", "PAREJA")
            else None
        )
        extra = Extra()
        if perfil in ("FALTA_DIA", "TARDE_DIA"):
            extra["dia"] = rng.choice([1, 1, 5, 5, 3])
        if perfil == "PAREJA":
            j = companero[i]
            extra["grupo"] = f"{grado}{seccion}-p{min(i, j) + 1}"
            extra["companeros"] = [f"{grado}{seccion}-{j + 1:02d}"]
        estudiantes.append(_estudiante(semilla, grado, seccion, i + 1, perfil, intensidad, extra))
    return estudiantes


def aulas_extra(semilla: int, secciones: int) -> list[Estudiante]:
    """Para la demo de la sustentación (09-12-2026, ~650 estudiantes): completa 1.º a 5.º hasta
    `secciones` secciones por grado con aulas de 31 a 37 estudiantes al azar. Las 5 aulas del
    guion no cambian y van primero (sus nombres y carnets siguen iguales)."""
    rng = _rng(semilla, "aulas_extra")
    estudiantes: list[Estudiante] = []
    for grado in range(1, 6):
        for k in range(secciones):
            seccion = chr(ord("A") + k)
            if (grado, seccion) in COMPOSICION_DEMO:
                continue
            estudiantes += _aula_al_azar(rng, semilla, grado, seccion, rng.randint(31, 37))
    return estudiantes


# ---------------------------------------------------------------------------------------------
# Simulación día por día
# ---------------------------------------------------------------------------------------------
def _factor_estacion(d: date) -> float:
    # Invierno en la costa (junio a agosto): más enfermedades respiratorias.
    return 1.3 if d.month in (6, 7, 8) else 1.0


def _cambio(est: Estudiante, anio: int) -> date:
    mes, dia = est.parametros["cambio_mes_dia"].split("-")
    return date(anio, int(mes), int(dia))


def _paros(semilla: int, cal: Calendario) -> tuple[date, ...]:
    """Dos paros de transporte: uno en mayo y otro en octubre (si están en la historia)."""
    rng = _rng(semilla, "paros")
    paros = []
    ultimos = set(cal.dias[-12:])  # lejos de los últimos días (patrones de F14 de la demo)
    for mes in (5, 10):
        candidatos = [d for d in cal.dias if d.month == mes and d not in ultimos]
        if candidatos:
            paros.append(rng.choice(candidatos))
    return tuple(sorted(paros))


def _hora(rng: random.Random, tarde: bool) -> time:
    # Tarde: 07:41 a 08:25. Puntual: 07:00 a 07:38 (entrada 07:30 y 10 minutos de tolerancia).
    minutos = 7 * 60 + 41 + rng.randint(0, 44) if tarde else 7 * 60 + rng.randint(0, 38)
    return time(minutos // 60, minutos % 60)


def _episodios_enfermedad(rng: random.Random, est: Estudiante, dias: Sequence[date]) -> set[date]:
    """Bloques de 3 a 7 días lectivos seguidos, lejos de los últimos 10 días."""
    fechas: set[date] = set()
    utiles = len(dias) - 12
    if utiles <= 10:
        return fechas
    for _ in range(est.parametros.get("episodios", 1)):
        largo = rng.randint(3, 7)
        inicio = rng.randint(0, utiles - largo)
        fechas.update(dias[inicio : inicio + largo])
    return fechas


def simular(estudiantes: Sequence[Estudiante], cal: Calendario, semilla: int) -> Simulacion:
    dias = cal.dias
    n_dias = len(dias)
    puentes = cal.puentes()
    paros = set(_paros(semilla, cal))
    aulas: dict[str, tuple[int, str, int]] = {}
    for e in estudiantes:
        g, s, n = aulas.get(e.aula, (e.grado, e.seccion, 0))
        aulas[e.aula] = (g, s, max(n, e.idx))
    # «Días difíciles» por aula y eventos compartidos de cada pareja.
    dificiles = {
        aula: {
            d for d in dias if _rng(semilla, "dificil", aula, d).random() < PROBABILIDAD_DIA_DIFICIL
        }
        for aula in aulas
    }
    juntos: dict[str, set[date]] = {}
    for e in estudiantes:
        if e.perfil == "PAREJA":
            grupo = e.parametros["grupo"]
            if grupo not in juntos:
                q = e.parametros["q_juntos"]
                r = _rng(semilla, "juntos", grupo)
                juntos[grupo] = {d for d in dias if r.random() < q}

    registros: list[Registro] = []
    for e in estudiantes:
        rng = _rng(semilla, "dias", e.clave)
        par = e.parametros
        p_falta0 = par["p_falta"]
        p_tarde0 = par["p_tarde"]
        enfermo = (
            _episodios_enfermedad(_rng(semilla, "episodios", e.clave), e, dias)
            if e.perfil == "ENFERMEDAD"
            else set()
        )
        cambio = _cambio(e, cal.anio) if "cambio_mes_dia" in par else None
        for i, d in enumerate(dias, start=1):
            u_falta, u_tarde, u_extra = rng.random(), rng.random(), rng.random()
            dow = d.isoweekday()
            p_falta = p_falta0
            p_tarde = p_tarde0
            if e.perfil == "EMPEORA" and cambio and d >= cambio:
                p_falta = par["p_falta_despues"]
                p_tarde = min(0.5, p_tarde0 * 2)
            elif e.perfil == "MEJORA" and cambio and d < cambio:
                p_falta = par["p_falta_antes"]
            elif e.perfil == "ABANDONO" and cambio:
                if d >= cambio:
                    p_falta = par["p_falta_despues"]
                elif d >= cambio - timedelta(days=28):
                    # Cuatro semanas antes empieza a faltar más (de su base a ~30 %).
                    avance = 1 - (cambio - d).days / 28
                    p_falta = p_falta0 + (0.30 - p_falta0) * avance
            p_falta *= FACTOR_FALTA_DIA_SEMANA[dow] * _factor_estacion(d)
            if d in dificiles[e.aula]:
                p_falta *= FACTOR_DIA_DIFICIL
            if d in paros:
                p_falta = max(p_falta, PROBABILIDAD_FALTA_PARO)
            p_tarde *= FACTOR_TARDANZA_DIA_SEMANA[dow]
            if e.perfil == "TARDE_DIA" and dow == par["dia"]:
                p_tarde = par["p_dia"]

            clasificacion: str
            p_dia = par.get("p_dia", 0.0)
            p_puente = par.get("p_puente", 0.0)
            justificada = d in enfermo or (
                e.perfil == "CITA_LUNES_JUSTIFICADA" and dow == par["dia"] and u_extra < p_dia
            )
            por_perfil = (
                (e.perfil == "PAREJA" and d in juntos[str(par["grupo"])])
                or (e.perfil == "PUENTE" and d in puentes and u_extra < p_puente)
                or (e.perfil == "FALTA_DIA" and dow == par["dia"] and u_extra < p_dia)
            )
            if justificada:
                clasificacion = "FALTA_JUSTIFICADA"
            elif por_perfil or u_falta < p_falta:
                clasificacion = "FALTA"
            elif u_tarde < p_tarde:
                clasificacion = "TARDANZA"
            else:
                clasificacion = "PUNTUAL"

            # Los patrones de F14 de la demo, exactos en los últimos 10 días (como antes).
            if e.perfil.startswith("F14_") and i > n_dias - 10:
                atras = n_dias - i  # 0 = último día lectivo
                if (e.perfil == "F14_SUBE" and atras in (1, 3, 5, 8)) or (
                    e.perfil == "F14_RACHA" and atras <= 2
                ):
                    clasificacion = "FALTA"
                elif e.perfil == "F14_TARDANZAS" and atras in (0, 1, 3, 4, 6, 8):
                    clasificacion = "TARDANZA"
                else:
                    clasificacion = "PUNTUAL"
            if par.get("presente_ultimo_dia") and i == n_dias and clasificacion.startswith("FALTA"):
                clasificacion = "PUNTUAL"

            hora = (
                None
                if clasificacion.startswith("FALTA")
                else _hora(rng, clasificacion == "TARDANZA")
            )
            registros.append(Registro(e.clave, d, clasificacion, hora))
    return Simulacion(
        semilla,
        cal,
        tuple(estudiantes),
        tuple(registros),
        tuple(sorted(paros)),
        # En el orden de la población: las 5 aulas del guion primero (`orden` de demo_aula).
        tuple(aulas.values()),
    )


# ---------------------------------------------------------------------------------------------
# Salidas
# ---------------------------------------------------------------------------------------------
def _csv(filas: Iterable[Sequence[object]]) -> str:
    buf = io.StringIO()
    escritor = csv.writer(buf, lineterminator="\n")
    for fila in filas:
        escritor.writerow(["" if v is None else v for v in fila])
    return buf.getvalue()


def _copy(tabla: str, columnas: str, filas: Iterable[Sequence[object]]) -> str:
    return f"copy {tabla} ({columnas}) from stdin with (format csv);\n{_csv(filas)}\\.\n"


def _arreglo(valores: Sequence[str]) -> str:
    return "{" + ",".join(valores) + "}"


def verdad(sim: Simulacion) -> list[dict[str, object]]:
    return [
        {
            "clave": e.clave,
            "grado": e.grado,
            "seccion": e.seccion,
            "idx": e.idx,
            "perfil": e.perfil,
            "intensidad": e.intensidad,
            "parametros": e.parametros,
            "esperado": list(e.esperado),
        }
        for e in sim.estudiantes
    ]


def sql_demo(sim: Simulacion) -> str:
    """Fragmento SQL que deja tablas temporales (demo_*) y la verdad en `simulacion`."""
    cal = sim.calendario
    partes = [
        "-- Generado por backend/scripts/simulacion_asistencia.py (datos SIMULADOS, ficticios).\n",
        "create temp table demo_parametros"
        " (semilla int, version text, fecha date, inicio date, fin date);\n",
        _copy(
            "demo_parametros",
            "semilla, version, fecha, inicio, fin",
            [(sim.semilla, VERSION, cal.fecha, cal.inicio, cal.fin)],
        ),
        "create temp table demo_calendario"
        " (fecha date primary key, categoria text, motivo text);\n",
        _copy("demo_calendario", "fecha, categoria, motivo", cal.no_lectivos),
        # `orden`: las aulas del guion primero, para que sus nombres no cambien al sumar aulas.
        "create temp table demo_aula (grado int, seccion text, n int, orden int);\n",
        _copy(
            "demo_aula",
            "grado, seccion, n, orden",
            [(g, sec, n, k) for k, (g, sec, n) in enumerate(sim.aulas, start=1)],
        ),
        "create temp table demo_plan (clave text, fecha date, clasificacion text, hora time,"
        " primary key (clave, fecha));\n",
        _copy(
            "demo_plan",
            "clave, fecha, clasificacion, hora",
            [(r.clave, r.fecha, r.clasificacion, r.hora) for r in sim.registros],
        ),
        # La verdad queda en la base de la demo para medir los patrones; el esquema no se expone.
        "create schema simulacion;\n",
        "revoke all on schema simulacion from public, anon, authenticated, service_role;\n",
        "comment on schema simulacion is 'Verdad de los datos SIMULADOS de la demostración "
        "(F18-B1). No existe en producción.';\n",
        "create table simulacion.verdad (clave text primary key, grado int, seccion text, idx int,"
        " perfil text not null, intensidad text, parametros jsonb not null,"
        " esperado text[] not null, estudiante_id uuid unique);\n",
        _copy(
            "simulacion.verdad",
            "clave, grado, seccion, idx, perfil, intensidad, parametros, esperado",
            [
                (
                    e.clave,
                    e.grado,
                    e.seccion,
                    e.idx,
                    e.perfil,
                    e.intensidad,
                    json.dumps(e.parametros, ensure_ascii=False, sort_keys=True),
                    _arreglo(e.esperado),
                )
                for e in sim.estudiantes
            ],
        ),
        "create table simulacion.dia_especial (fecha date primary key, motivo text not null);\n",
        _copy(
            "simulacion.dia_especial",
            "fecha, motivo",
            [(d, "Paro de transporte (falta la mitad de cada aula)") for d in sim.paros],
        ),
        "create table simulacion.generacion"
        " (semilla int, version text, fecha date, generado_en timestamptz default now());\n",
        _copy(
            "simulacion.generacion", "semilla, version, fecha", [(sim.semilla, VERSION, cal.fecha)]
        ),
        "revoke all on all tables in schema simulacion"
        " from public, anon, authenticated, service_role;\n",
        "alter table simulacion.verdad enable row level security;\n",
        "alter table simulacion.dia_especial enable row level security;\n",
        "alter table simulacion.generacion enable row level security;\n",
    ]
    return "".join(partes)


def _hoy_lima() -> date:
    return datetime.now(ZoneInfo("America/Lima")).date()


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    sub = ap.add_subparsers(dest="orden", required=True)
    d = sub.add_parser("demo", help="fragmento SQL para la semilla de demostración")
    d.add_argument(
        "--fecha", type=date.fromisoformat, default=None, help="día de la demo (aaaa-mm-dd)"
    )
    d.add_argument("--semilla", type=int, default=SEMILLA_DEMO)
    d.add_argument("--verdad", type=Path, default=None, help="además, la verdad en JSON")
    d.add_argument("--fin-anio", type=date.fromisoformat, default=None, help="fin del año escolar")
    d.add_argument(
        "--secciones",
        type=int,
        default=0,
        help="completa 1.º a 5.º hasta N secciones por grado (sustentación: 4, ~650 estudiantes)",
    )
    c = sub.add_parser("csv", help="población al azar en CSV (entrenamiento de F19)")
    c.add_argument("--fecha", type=date.fromisoformat, default=date(2026, 12, 7))
    c.add_argument("--semilla", type=int, default=SEMILLA_DEMO + 1)
    c.add_argument("--aulas", type=int, default=24)
    c.add_argument("--por-aula", type=int, default=28)
    c.add_argument("--salida", type=Path, required=True, help="carpeta de salida")
    args = ap.parse_args(argv)

    if args.orden == "demo":
        cal = calendario_demo(args.fecha or _hoy_lima(), args.fin_anio)
        estudiantes = poblacion_demo(args.semilla)
        if args.secciones:
            estudiantes += aulas_extra(args.semilla, args.secciones)
        sim = simular(estudiantes, cal, args.semilla)
        sys.stdout.write(sql_demo(sim))
        if args.verdad:
            args.verdad.write_text(
                json.dumps(verdad(sim), ensure_ascii=False, indent=1), encoding="utf-8"
            )
        return 0

    cal = calendario_demo(args.fecha)
    sim = simular(poblacion_aleatoria(args.semilla, args.aulas, args.por_aula), cal, args.semilla)
    args.salida.mkdir(parents=True, exist_ok=True)
    (args.salida / "registros.csv").write_text(
        _csv(
            [("clave", "fecha", "clasificacion", "hora")]
            + [(r.clave, r.fecha, r.clasificacion, r.hora) for r in sim.registros]
        ),
        encoding="utf-8",
    )
    (args.salida / "verdad.json").write_text(
        json.dumps(verdad(sim), ensure_ascii=False, indent=1), encoding="utf-8"
    )
    (args.salida / "calendario.json").write_text(
        json.dumps(
            {
                "inicio": cal.inicio.isoformat(),
                "fin": cal.fin.isoformat(),
                "fecha": cal.fecha.isoformat(),
                "no_lectivos": [[f.isoformat(), c, m] for f, c, m in cal.no_lectivos],
                "paros": [p.isoformat() for p in sim.paros],
            },
            ensure_ascii=False,
            indent=1,
        ),
        encoding="utf-8",
    )
    print(
        f"{len(sim.estudiantes)} estudiantes, {len(cal.dias)} días,"
        f" {len(sim.registros)} registros → {args.salida}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
