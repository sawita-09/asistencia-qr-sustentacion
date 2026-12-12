"""Entrenamiento del modelo de riesgo de inasistencia (F19) con datos SIMULADOS.

Se corre una vez en la PC (scikit-learn no entra en la API):

    uv run python scripts/simulacion_asistencia.py csv --aulas 24 --salida /tmp/entrenamiento
    uv run --with scikit-learn python scripts/entrenar_riesgo.py /tmp/entrenamiento \\
        --salida scripts/riesgo_modelo.json

Qué hace: arma, para cada estudiante y cada 5 días evaluables, las características de
`riesgo_caracteristicas.py` y el objetivo (3 o más faltas sin justificar en los 20 días
evaluables siguientes); separa por TIEMPO (entrena con los puntos de marzo a agosto y evalúa con
los de septiembre a noviembre); ajusta una regresión logística; la compara con la regla simple
«faltó 2 o más en las últimas 4 semanas» (D6) y con ordenar solo por el número de faltas (la
comparación justa del AUC: la regla es un sí/no); informa AUC, precisión, exhaustividad y
calibración, y guarda los coeficientes ya desescalados (sobre las características crudas) para
que SQL puntúe con la misma fórmula. El JSON lleva la etiqueta «datos simulados» (D7).
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import defaultdict
from datetime import date, datetime
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from scripts.riesgo_caracteristicas import (
    HORIZONTE,
    MINIMO_DIAS,
    NOMBRES,
    Dia,
    caracteristicas,
    objetivo,
    probabilidad,
    regla_simple,
)

PASO = 5  # un punto cada 5 días evaluables por estudiante (menos puntos repetidos)
CORTE_ENTRENAMIENTO = date(2026, 8, 31)  # entrena hasta agosto, evalúa desde septiembre
UMBRALES_CANDIDATOS = (0.2, 0.3, 0.4, 0.5, 0.6)


def cargar(carpeta: Path) -> dict[str, list[Dia]]:
    secuencias: dict[str, list[Dia]] = defaultdict(list)
    with (carpeta / "registros.csv").open(encoding="utf-8") as f:
        for fila in csv.DictReader(f):
            clasif = (
                "JUSTIFICADA"
                if fila["clasificacion"] == "FALTA_JUSTIFICADA"
                else fila["clasificacion"]
            )
            secuencias[fila["clave"]].append(Dia(date.fromisoformat(fila["fecha"]), clasif))
    for dias in secuencias.values():
        dias.sort(key=lambda d: d.fecha)
    return dict(secuencias)


def puntos(secuencias: dict[str, list[Dia]]) -> list[dict[str, Any]]:
    """Características, objetivo, fecha y estudiante de cada punto de muestreo."""
    # Todos comparten el calendario: la tasa del aula se calcula por índice de día.
    por_aula: dict[str, list[str]] = defaultdict(list)
    for clave in secuencias:
        por_aula[clave.split("-")[0]].append(clave)
    faltas_dia: dict[str, list[int]] = {
        clave: [1 if d.clasificacion == "FALTA" else 0 for d in dias]
        for clave, dias in secuencias.items()
    }
    resultado: list[dict[str, Any]] = []
    for claves in por_aula.values():
        largo = len(secuencias[claves[0]])
        total_aula = [sum(faltas_dia[c][t] for c in claves) for t in range(largo)]
        for clave in claves:
            dias = secuencias[clave]
            for t in range(MINIMO_DIAS - 1, len(dias) - HORIZONTE, PASO):
                otros_f = sum(total_aula[t - 19 : t + 1]) - sum(faltas_dia[clave][t - 19 : t + 1])
                otros_n = (len(claves) - 1) * 20
                x = caracteristicas(dias[: t + 1], otros_f / otros_n if otros_n else 0.0)
                y = objetivo(dias[t + 1 :])
                if x is None or y is None:
                    continue
                resultado.append({"clave": clave, "fecha": dias[t].fecha, "x": x, "y": y})
    return resultado


def metricas(y: list[bool], p: list[float], umbral: float) -> dict[str, float]:
    vp = sum(1 for yi, pi in zip(y, p, strict=True) if yi and pi >= umbral)
    fp = sum(1 for yi, pi in zip(y, p, strict=True) if not yi and pi >= umbral)
    fn = sum(1 for yi, pi in zip(y, p, strict=True) if yi and pi < umbral)
    return {
        "umbral": umbral,
        "precision": round(vp / (vp + fp), 3) if vp + fp else 0.0,
        "exhaustividad": round(vp / (vp + fn), 3) if vp + fn else 0.0,
        "marcados": vp + fp,
    }


def calibracion(y: list[bool], p: list[float], tramos: int = 5) -> list[dict[str, float]]:
    filas = []
    for k in range(tramos):
        lo, hi = k / tramos, (k + 1) / tramos
        idx = [i for i, pi in enumerate(p) if lo <= pi < hi or (k == tramos - 1 and pi == 1.0)]
        if idx:
            filas.append(
                {
                    "desde": lo,
                    "hasta": hi,
                    "n": len(idx),
                    "prevista": round(sum(p[i] for i in idx) / len(idx), 3),
                    "observada": round(sum(1 for i in idx if y[i]) / len(idx), 3),
                }
            )
    return filas


def main() -> None:
    import numpy as np
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import roc_auc_score
    from sklearn.preprocessing import StandardScaler

    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("carpeta", type=Path, help="salida de `simulacion_asistencia.py csv`")
    ap.add_argument("--salida", type=Path, default=Path("scripts/riesgo_modelo.json"))
    # Los umbrales del modelo vigente (N-240): con otros valores por defecto, repetir el
    # entrenamiento no reproducía el archivo guardado.
    ap.add_argument("--umbral-alto", type=float, default=0.4)
    ap.add_argument("--umbral-medio", type=float, default=0.2)
    args = ap.parse_args()

    secuencias = cargar(args.carpeta)
    todos = puntos(secuencias)
    entreno = [q for q in todos if q["fecha"] <= CORTE_ENTRENAMIENTO]
    prueba = [q for q in todos if q["fecha"] > CORTE_ENTRENAMIENTO]
    x_tr = np.array([[q["x"][n] for n in NOMBRES] for q in entreno])
    y_tr = np.array([q["y"] for q in entreno])
    x_te = np.array([[q["x"][n] for n in NOMBRES] for q in prueba])
    y_te = [bool(q["y"]) for q in prueba]

    escala = StandardScaler().fit(x_tr)
    modelo = LogisticRegression(max_iter=2000).fit(escala.transform(x_tr), y_tr)
    # Coeficientes sobre las características crudas: SQL no escala.
    coef = modelo.coef_[0] / escala.scale_
    intercepto = float(
        modelo.intercept_[0] - np.sum(modelo.coef_[0] * escala.mean_ / escala.scale_)
    )
    coeficientes = {n: round(float(c), 6) for n, c in zip(NOMBRES, coef, strict=True)}
    medias = {n: round(float(m), 4) for n, m in zip(NOMBRES, escala.mean_, strict=True)}

    p_te = [probabilidad(q["x"], intercepto, coeficientes) for q in prueba]
    p_sk = modelo.predict_proba(escala.transform(x_te))[:, 1]
    if max(abs(a - b) for a, b in zip(p_te, p_sk, strict=True)) >= 1e-4:  # redondeo a 6 decimales
        raise SystemExit("Los coeficientes desescalados no reproducen a scikit-learn.")
    auc = float(roc_auc_score(y_te, p_te))
    regla = [regla_simple(q["x"]) for q in prueba]
    vp = sum(1 for yi, r in zip(y_te, regla, strict=True) if yi and r)
    regla_m = {
        "precision": round(vp / max(sum(regla), 1), 3),
        "exhaustividad": round(vp / max(sum(y_te), 1), 3),
        "marcados": int(sum(regla)),
        "auc": float(roc_auc_score(y_te, [1.0 if r else 0.0 for r in regla])),
    }
    # La regla simple es un sí/no y su AUC queda por debajo del de cualquier puntaje graduado:
    # la comparación justa del modelo es con el mismo dato usado como conteo (cuántas faltas
    # tuvo), que ordena a los estudiantes igual que lo haría una lista «de más a menos faltas».
    conteos = {
        nombre: round(float(roc_auc_score(y_te, [q["x"][nombre] for q in prueba])), 3)
        for nombre in ("f10", "f20", "f40")
    }
    resultado = {
        "version": "1",
        "origen_datos": "SIMULADOS",
        "descripcion": "Regresión logística entrenada con asistencia SIMULADA "
        "(backend/scripts/simulacion_asistencia.py, 24 aulas, semilla 20261208); "
        "objetivo: 3 o más faltas sin justificar en los 20 días evaluables siguientes.",
        "entrenado_en": datetime.now().isoformat(timespec="seconds"),
        "caracteristicas": list(NOMBRES),
        "medias": medias,
        "coeficientes": coeficientes,
        "intercepto": round(intercepto, 6),
        "umbral_alto": args.umbral_alto,
        "umbral_medio": args.umbral_medio,
        "metricas": {
            "entrenamiento": {
                "puntos": len(entreno),
                "positivos": int(y_tr.sum()),
                "hasta": CORTE_ENTRENAMIENTO.isoformat(),
            },
            "evaluacion": {
                "puntos": len(prueba),
                "positivos": int(sum(y_te)),
                "prevalencia": round(sum(y_te) / len(y_te), 3),
                "desde": min(q["fecha"] for q in prueba).isoformat(),
                "hasta": max(q["fecha"] for q in prueba).isoformat(),
            },
            "auc": round(auc, 3),
            "por_umbral": [metricas(y_te, p_te, u) for u in UMBRALES_CANDIDATOS],
            "umbral_alto": metricas(y_te, p_te, args.umbral_alto),
            "umbral_medio": metricas(y_te, p_te, args.umbral_medio),
            "regla_simple": regla_m,
            "auc_por_conteo": conteos,
            "calibracion": calibracion(y_te, p_te),
        },
    }
    args.salida.write_text(
        json.dumps(resultado, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )

    m = resultado["metricas"]
    print(
        f"Puntos: {len(entreno)} de entrenamiento (hasta {CORTE_ENTRENAMIENTO}),"
        f" {len(prueba)} de evaluación (prevalencia {m['evaluacion']['prevalencia']:.1%})."
    )
    print(f"AUC: {auc:.3f} (regla simple: {regla_m['auc']:.3f})")
    print(
        "AUC ordenando solo por el número de faltas:",
        ", ".join(f"{nombre} {valor:.3f}" for nombre, valor in conteos.items()),
    )
    print("| Umbral | Precisión | Exhaustividad | Marcados |")
    print("|---|---|---|---|")
    for fila in m["por_umbral"]:
        print(
            f"| {fila['umbral']} | {fila['precision']:.0%} | {fila['exhaustividad']:.0%}"
            f" | {fila['marcados']} |"
        )
    print(
        f"| regla simple (f20 ≥ 2) | {regla_m['precision']:.0%} | {regla_m['exhaustividad']:.0%}"
        f" | {regla_m['marcados']} |"
    )
    print(
        "Calibración (prevista → observada):",
        ", ".join(
            f"{c['prevista']:.2f}→{c['observada']:.2f} (n={c['n']})" for c in m["calibracion"]
        ),
    )
    print("Coeficientes:", ", ".join(f"{n}={c:+.3f}" for n, c in coeficientes.items()))
    print(f"Guardado en {args.salida}")


if __name__ == "__main__":
    main()
