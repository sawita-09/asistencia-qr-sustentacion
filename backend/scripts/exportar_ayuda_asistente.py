"""Exporta los capítulos de la ayuda (frontend) para que el asistente explique el sistema.

El asistente responde «¿para qué sirve…?» y «¿cómo uso…?» con lo que YA dice la ayuda: nada se
inventa. Lee frontend/src/ayuda/capitulos/*.md (secciones «Para qué sirve», «Quién puede usarla»
y «Paso a paso»), frontend/src/ayuda/indice.ts (título, roles y rutas) y
recorridosPantalla.ts (qué pantallas tienen recorrido guiado) y escribe
app/modules/assistant/ayuda_capitulos.json. Una prueba avisa si quedó desactualizado.

Uso, desde backend/:  uv run python scripts/exportar_ayuda_asistente.py
"""

import json
import re
import sys
from pathlib import Path
from typing import Any

RAIZ = Path(__file__).resolve().parents[2]
AYUDA = RAIZ / "frontend" / "src" / "ayuda"
SALIDA = (
    Path(__file__).resolve().parents[1] / "app" / "modules" / "assistant" / "ayuda_capitulos.json"
)

_ROLES = {
    "AA": ["ADMIN", "AUXILIAR"],
    "AAD": ["ADMIN", "AUXILIAR", "DOCENTE"],
    "ADMIN": ["ADMIN"],
    "null": None,
    "[]": [],
}


def _limpiar(texto: str) -> str:
    """Sin Markdown: negritas, enlaces y saltos de línea dentro de un párrafo."""
    texto = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", texto)
    texto = re.sub(r"(?m)^\s*>\s?", "", texto)  # citas («> Modelo entrenado…»)
    texto = texto.replace("**", "").replace("`", "")
    return re.sub(r"\s+", " ", texto).strip()


def _secciones(markdown: str) -> dict[str, str]:
    partes: dict[str, str] = {}
    actual = None
    for linea in markdown.splitlines():
        if linea.startswith("## "):
            actual = linea[3:].strip().lower()
            partes[actual] = ""
        elif actual is not None:
            partes[actual] += linea + "\n"
    return partes


def _pasos(texto: str) -> list[str]:
    """Los elementos de la lista numerada (con sus líneas de continuación)."""
    pasos: list[str] = []
    for linea in texto.splitlines():
        if re.match(r"^\d+\.\s", linea):
            pasos.append(re.sub(r"^\d+\.\s+", "", linea))
        elif pasos and linea.startswith(("  ", "\t")) and linea.strip():
            pasos[-1] += " " + linea.strip()
    return [_limpiar(p) for p in pasos]


def _preguntas(texto: str) -> list[str]:
    """Las preguntas de «Preguntas frecuentes» (el texto en negrita al inicio de cada punto)."""
    # La negrita puede seguir en la línea siguiente (preguntas largas).
    return [_limpiar(p) for p in re.findall(r"^- \*\*(.+?)\*\*", texto, re.MULTILINE | re.DOTALL)]


def _respuestas(texto: str) -> list[str]:
    """La respuesta de cada pregunta frecuente (lo que sigue a la negrita), en el mismo orden que
    `_preguntas`: cada punto va hasta el siguiente que empieza con negrita."""
    partes = re.split(r"^- \*\*.+?\*\*", texto, flags=re.MULTILINE | re.DOTALL)[1:]
    return [_limpiar(p).lstrip(":.— ").strip() for p in partes]


def _indice() -> list[dict[str, Any]]:
    fuente = (AYUDA / "indice.ts").read_text(encoding="utf-8")
    cuerpo = fuente[fuente.index("export const CAPITULOS") :]
    entradas = []
    for bloque in re.findall(r"\{\s*\n(.*?)\n\s*\},", cuerpo, re.DOTALL):
        campos = dict(re.findall(r"^\s*(\w+):\s*(.+?),?\s*$", bloque, re.MULTILINE))
        if "id" not in campos:
            continue
        entradas.append(
            {
                "id": campos["id"].strip("'"),
                "titulo": campos["titulo"].strip("'"),
                "roles": _ROLES[campos["roles"]],
                "rutas": re.findall(r"'([^']+)'", campos.get("rutas", "")),
                "familia": campos.get("familia") == "true",
            }
        )
    return entradas


def exportar() -> list[dict[str, Any]]:
    con_recorrido = set(
        re.findall(
            r"^  '?([a-z-]+)'?: \[",
            (AYUDA / "recorridosPantalla.ts").read_text(encoding="utf-8"),
            re.MULTILINE,
        )
    )
    capitulos = []
    for entrada in _indice():
        markdown = (AYUDA / "capitulos" / f"{entrada['id']}.md").read_text(encoding="utf-8")
        secciones = _secciones(markdown)
        capitulos.append(
            {
                **entrada,
                "para_que": _limpiar(secciones.get("para qué sirve", "")),
                "quien": _limpiar(secciones.get("quién puede usarla", "")),
                "pasos": _pasos(secciones.get("paso a paso", "")),
                "preguntas": _preguntas(secciones.get("preguntas frecuentes", "")),
                "respuestas": _respuestas(secciones.get("preguntas frecuentes", "")),
                "recorrido": entrada["id"] in con_recorrido,
            }
        )
    return capitulos


def main() -> None:
    capitulos = exportar()
    if not capitulos:
        sys.exit("No se encontraron capítulos.")
    SALIDA.write_text(json.dumps(capitulos, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(capitulos)} capítulos en {SALIDA.name}")


if __name__ == "__main__":
    main()
