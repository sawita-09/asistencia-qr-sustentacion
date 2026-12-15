"""Características de la predicción del riesgo de inasistencia (F19), en Python puro.

La misma definición vive en SQL (`app.riesgo_caracteristicas`, migración 20261209100000): este
módulo es la referencia para entrenar (`entrenar_riesgo.py`) y para comprobar que la puntuación
en SQL coincide con la de Python sobre los mismos días (`comprobar_riesgo_sql.py`).

Entrada: por estudiante, la lista de sus **días evaluables** ordenada por fecha, cada uno con
su clasificación (`FALTA`, `TARDANZA`, `PUNTUAL`, `JUSTIFICADA`, `TARDANZA_JUSTIFICADA`…). Solo
`FALTA` cuenta como falta sin justificar y solo `TARDANZA` como tardanza. Las ventanas se miden
en días evaluables del propio estudiante (los últimos 10, 20 y 40), no en días de calendario.

Objetivo que se predice: **3 o más faltas sin justificar en sus próximos 20 días evaluables**.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date

MINIMO_DIAS = 40
HORIZONTE = 20
UMBRAL_OBJETIVO = 3

# Orden fijo de las características: el mismo en el JSON del modelo y en SQL. No hay «tendencia»
# (2·f20 - f40): sería una combinación lineal exacta de otras dos y sus pesos no se podrían leer.
NOMBRES: tuple[str, ...] = (
    "f10",
    "f20",
    "f40",
    "racha",
    "t20",
    "dias_ultima",
    "max_dia",
    "tasa_aula",
)

ETIQUETAS: dict[str, str] = {
    "f10": "faltas sin justificar en sus últimos 10 días",
    "f20": "faltas sin justificar en sus últimos 20 días",
    "f40": "faltas sin justificar en sus últimos 40 días",
    "racha": "días seguidos con falta sin justificar",
    "t20": "tardanzas en sus últimos 20 días",
    "dias_ultima": "días desde su última falta sin justificar",
    "max_dia": "faltas concentradas en un mismo día de la semana",
    "tasa_aula": "faltas del resto de su aula en los últimos 20 días",
}


@dataclass(frozen=True)
class Dia:
    fecha: date
    clasificacion: str


def _faltas(dias: Sequence[Dia]) -> int:
    return sum(1 for d in dias if d.clasificacion == "FALTA")


def caracteristicas(dias: Sequence[Dia], tasa_aula: float) -> dict[str, float] | None:
    """Características al cierre del último día de `dias` (ordenados). None si hay menos de 40."""
    if len(dias) < MINIMO_DIAS:
        return None
    u10, u20, u40 = dias[-10:], dias[-20:], dias[-40:]
    f20 = _faltas(u20)
    f40 = _faltas(u40)
    racha = 0
    for d in reversed(dias):
        if d.clasificacion != "FALTA":
            break
        racha += 1
    dias_ultima = MINIMO_DIAS
    for k, d in enumerate(reversed(u40)):
        if d.clasificacion == "FALTA":
            dias_ultima = k
            break
    por_dia: dict[int, int] = {}
    for d in u40:
        if d.clasificacion == "FALTA":
            por_dia[d.fecha.isoweekday()] = por_dia.get(d.fecha.isoweekday(), 0) + 1
    return {
        "f10": float(_faltas(u10)),
        "f20": float(f20),
        "f40": float(f40),
        "racha": float(racha),
        "t20": float(sum(1 for d in u20 if d.clasificacion == "TARDANZA")),
        "dias_ultima": float(dias_ultima),
        "max_dia": float(max(por_dia.values(), default=0)),
        "tasa_aula": round(tasa_aula, 4),
    }


def objetivo(futuro: Sequence[Dia]) -> bool | None:
    """Verdad del objetivo con los 20 días evaluables siguientes; None si no están completos."""
    if len(futuro) < HORIZONTE:
        return None
    return _faltas(futuro[:HORIZONTE]) >= UMBRAL_OBJETIVO


def tasa_aula_otros(
    secuencias: Mapping[str, Sequence[Dia]],
    aula_de: Mapping[str, str],
    clave: str,
    hasta: date,
    aula_vigente: Mapping[str, str] | None = None,
) -> float:
    """Faltas de los demás estudiantes del aula en sus últimos 20 días evaluables hasta `hasta`,
    por estudiante-día. Cero si no hay nadie más.

    `aula_de[clave]` es el aula del estudiante (la de su último día evaluable). Solo cuentan los
    que **siguen** en esa aula en `hasta`: `aula_vigente` da el aula de la asignación vigente de
    cada estudiante en esa fecha, y quien no aparece (retirado) no cuenta en ninguna (hallazgo 43,
    igual que en SQL). Con `None` se supone que todos siguen en `aula_de` (la simulación, que no
    tiene retiros ni cambios de aula)."""
    vigente = aula_de if aula_vigente is None else aula_vigente
    n = 0
    f = 0
    for otro, dias in secuencias.items():
        if otro == clave or vigente.get(otro) != aula_de[clave]:
            continue
        ventana = [d for d in dias if d.fecha <= hasta][-20:]
        n += len(ventana)
        f += _faltas(ventana)
    return f / n if n else 0.0


def probabilidad(x: dict[str, float], intercepto: float, coeficientes: dict[str, float]) -> float:
    """Regresión logística sobre las características crudas (coeficientes ya desescalados)."""
    import math

    z = intercepto + sum(coeficientes[n] * x[n] for n in NOMBRES)
    return 1 / (1 + math.exp(-z))


def regla_simple(x: dict[str, float]) -> bool:
    """La comparación obligatoria (D6): «faltó 2 o más en las últimas 4 semanas»."""
    return x["f20"] >= 2
