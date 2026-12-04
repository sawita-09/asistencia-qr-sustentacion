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
from app.modules.assistant.ayuda import (
    MINIMO_AYUDA,
    MINIMO_SIN_PREGUNTA,
    buscador,
    letra_preguntada,
    pantalla_probable,
)
from app.modules.assistant.intenciones import Intencion, Interpretacion
from app.modules.assistant.interprete_local import InterpreteLocal
from app.modules.assistant.servicio import CAPITULOS

CARPETA = Path(__file__).resolve().parents[1] / "tests" / "assistant"
TODAS = ["frases_prueba.json", "frases_variantes.json", "frases_seguimiento.json"]


def evaluar(
    interprete: InterpreteLocal, frases: list[dict[str, Any]], nombre: str
) -> tuple[int, int]:
    intencion_ok = completo_ok = capitulos_ok = con_capitulo = 0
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
        if "capitulo" in caso:
            # Las de ayuda: además, ¿explica la pantalla correcta? (como servicio._ayuda)
            capitulo = _capitulo(caso["frase"], resultado)
            if capitulo in caso["capitulo"]:
                capitulos_ok += 1
            else:
                fallos.append(
                    f"  PANTALLA · {caso['frase']!r} → {capitulo}"
                    f" (esperada {'/'.join(caso['capitulo'])})"
                )
            con_capitulo += 1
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
            for clave, esperado in caso.get("parametros", {}).items()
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
    if con_capitulo:
        print(f"   pantalla correcta en las de ayuda: {capitulos_ok}/{con_capitulo}")
    for fallo in fallos:
        print(fallo)
    return intencion_ok, completo_ok


def _capitulo(frase: str, resultado: Interpretacion) -> str | None:
    """La pantalla que explicaría el asistente, con las mismas reglas que servicio.py."""
    if resultado.intencion is Intencion.AYUDA:
        if letra_preguntada(frase) is not None:
            return "reporte-mensual"
        encontrado, _ = pantalla_probable(frase)
        if encontrado is None:
            encontrado = buscador().buscar(frase, MINIMO_AYUDA)
        if encontrado is None and resultado.tema in CAPITULOS:
            return CAPITULOS[resultado.tema][0]
        return encontrado.id if encontrado else None
    if resultado.intencion is Intencion.NO_ENTENDIDA:
        encontrado = buscador().buscar(frase, MINIMO_SIN_PREGUNTA)
        return encontrado.id if encontrado else None
    return None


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
