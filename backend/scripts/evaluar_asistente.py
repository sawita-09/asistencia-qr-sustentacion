"""Mide el intérprete local (clasificador propio + reglas) con las frases de prueba.

Mismas cuentas que probar_modelos_asistente.py (el de Workers AI), para comparar:
intención acertada y respuesta completa (intención + parámetros esperados). No usa la red.

    uv run python scripts/evaluar_asistente.py [--umbral 0.4] [--frases frases_prueba.json ...]
"""

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.modules.assistant.intenciones import Interpretacion
from app.modules.assistant.interprete_local import InterpreteLocal

CARPETA = Path(__file__).resolve().parents[1] / "tests" / "assistant"
TODAS = ["frases_prueba.json", "frases_variantes.json", "frases_seguimiento.json"]


def evaluar(
    interprete: InterpreteLocal, frases: list[dict[str, Any]], nombre: str
) -> tuple[int, int]:
    intencion_ok = completo_ok = 0
    fallos: list[str] = []
    inicio = time.monotonic()
    for caso in frases:
        previa = caso.get("anterior")
        anterior = Interpretacion.model_validate(previa) if previa else None
        resultado = interprete.interpretar_sincrono(
            caso["frase"], anterior, bool(caso.get("con_estudiante"))
        )
        if resultado is None:
            fallos.append(f"  NO VALIDA · {caso['frase']!r}")
            continue
        if resultado.intencion.value not in caso["acepta"]:
            fallos.append(
                f"  INTENCIÓN · {caso['frase']!r} → {resultado.intencion.value}"
                f" (esperada {'/'.join(caso['acepta'])})"
            )
            continue
        intencion_ok += 1
        obtenidos = resultado.model_dump(mode="json")
        distintos = {
            clave: (esperado, obtenidos.get(clave))
            for clave, esperado in caso["parametros"].items()
            if obtenidos.get(clave) != esperado
        }
        if distintos:
            fallos.append(f"  PARÁMETRO · {caso['frase']!r} → {distintos}")
        else:
            completo_ok += 1
    total = len(frases)
    ms = 1000 * (time.monotonic() - inicio) / max(total, 1)
    print(
        f"== {nombre}: intención {intencion_ok}/{total} ({100 * intencion_ok / total:.0f} %)"
        f" · completo {completo_ok}/{total} ({100 * completo_ok / total:.0f} %)"
        f" · {ms:.1f} ms por frase"
    )
    for fallo in fallos:
        print(fallo)
    return intencion_ok, completo_ok


def main() -> None:
    argumentos = argparse.ArgumentParser()
    argumentos.add_argument("--umbral", type=float)
    argumentos.add_argument("--frases", nargs="*", default=TODAS)
    opciones = argumentos.parse_args()
    interprete = InterpreteLocal(umbral=opciones.umbral)
    total = intenciones = completos = 0
    for nombre in opciones.frases:
        ruta = Path(nombre) if Path(nombre).is_absolute() else CARPETA / nombre
        frases = json.loads(ruta.read_text(encoding="utf-8"))
        i, c = evaluar(interprete, frases, ruta.name)
        total += len(frases)
        intenciones += i
        completos += c
    print(
        f"\nTOTAL: intención {intenciones}/{total} ({100 * intenciones / total:.1f} %)"
        f" · completo {completos}/{total} ({100 * completos / total:.1f} %)"
    )


if __name__ == "__main__":
    main()
