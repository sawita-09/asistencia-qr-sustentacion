"""Medición de los patrones de F18 contra la verdad del generador (datos SIMULADOS).

Entrada, por cada simulación: el CSV de supabase/demo/colas_patrones.sql (todas las colas,
sin umbral) y el JSON de la verdad (entorno_demo.sh lo deja en /tmp/asistencia-qr-demo.verdad.json).
Cuenta, para cada umbral, los patrones plantados que se detectan (aciertos), los que no
(omitidos) y los detectados que no se plantaron (falsas alarmas). P3 cuenta cada pareja una vez.

    uv run python scripts/medir_patrones.py --umbrales 0.02,0.01 colas.csv:verdad.json [...]
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

# Ejecutable desde backend/ como script suelto o como módulo (`python -m scripts.medir_patrones`).
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from scripts.simulacion_asistencia import DIAS

Clave = tuple[str, str]


def plantados(verdad: list[dict[str, object]]) -> dict[str, set[Clave]]:
    resultado: dict[str, set[Clave]] = {"P1": set(), "P3": set()}
    for v in verdad:
        clave = str(v["clave"])
        for e in v["esperado"]:  # type: ignore[attr-defined]
            if e.startswith("P1_"):
                resultado["P1"].add((clave, e))
            elif e == "P3_JUNTOS":
                for otro in v["parametros"]["companeros"]:  # type: ignore[index]
                    a, b = sorted((clave, otro))
                    resultado["P3"].add((a, b))
    return resultado


def detectados(filas: list[dict[str, str]], umbral: float) -> dict[str, set[Clave]]:
    resultado: dict[str, set[Clave]] = {"P1": set(), "P3": set()}
    for f in filas:
        if float(f["cola"]) > umbral:
            continue
        if f["patron"] == "P1":
            tipo, dia = f["que"].split(":")
            resultado["P1"].add((f["clave"], f"P1_{tipo.removeprefix('DIA_')}_{DIAS[int(dia)]}"))
        else:
            a, b = sorted((f["clave"], f["que"]))
            resultado["P3"].add((a, b))
    return resultado


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--umbrales", default="0.02,0.01,0.005")
    ap.add_argument("simulaciones", nargs="+", help="colas.csv:verdad.json")
    args = ap.parse_args()
    umbrales = [float(u) for u in args.umbrales.split(",")]
    total = {(p, u): [0, 0, 0] for p in ("P1", "P3") for u in umbrales}
    for par in args.simulaciones:
        ruta_colas, ruta_verdad = par.split(":")
        with Path(ruta_colas).open(encoding="utf-8") as f:
            filas = list(csv.DictReader(f))
        esperado = plantados(json.loads(Path(ruta_verdad).read_text(encoding="utf-8")))
        for u in umbrales:
            hallado = detectados(filas, u)
            for p in ("P1", "P3"):
                t = total[(p, u)]
                t[0] += len(hallado[p] & esperado[p])
                t[1] += len(esperado[p] - hallado[p])
                t[2] += len(hallado[p] - esperado[p])
                falsas = sorted(hallado[p] - esperado[p])
                print(f"{ruta_colas} {p} {u}: falsas alarmas {falsas}")
    print(
        "\n| Patrón | Umbral | Aciertos | Omitidos | Falsas alarmas | Exhaustividad | Precisión |"
    )
    print("|---|---|---|---|---|---|---|")
    for (p, u), (a, o, fa) in total.items():
        exh = a / (a + o) if a + o else 0
        pre = a / (a + fa) if a + fa else 0
        print(f"| {p} | {u} | {a} | {o} | {fa} | {exh:.0%} | {pre:.0%} |")


if __name__ == "__main__":
    main()
