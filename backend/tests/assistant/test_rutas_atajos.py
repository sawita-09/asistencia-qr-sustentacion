"""Cada botón del asistente lleva a una ruta que existe en la aplicación (frontend/src/App.tsx).

El 05-12-2026 «Ver alertas de asistencia» llevaba a /alertas, que no existe: la aplicación
mandaba a Inicio. Esta prueba lee las rutas escritas en el código del asistente y las compara
con las de App.tsx (las que tienen «:id» aceptan cualquier valor en ese tramo)."""

import re
from pathlib import Path

import pytest

ASISTENTE = Path(__file__).parents[2] / "app" / "modules" / "assistant"
APP = Path(__file__).parents[3] / "frontend" / "src" / "App.tsx"


def _rutas_app() -> list[re.Pattern[str]]:
    # Sin el comodín «*» (la página de «no existe»): con él, toda ruta parecería válida.
    rutas = [r for r in re.findall(r'path="([^"]+)"', APP.read_text(encoding="utf-8")) if r != "*"]
    return [
        re.compile("^" + re.sub(r":\w+", "[^/]+", re.escape(r).replace("\\:", ":")) + "$")
        for r in rutas
    ]


def _rutas_asistente() -> set[str]:
    encontradas: set[str] = set()
    # router.py declara las rutas de la API (/preguntar…), no pantallas.
    for archivo in (a for a in ASISTENTE.glob("*.py") if a.name != "router.py"):
        texto = archivo.read_text(encoding="utf-8")
        # Toda cadena que empieza como una ruta: «ruta="/…"», las tablas de pantallas, f-strings.
        for ruta in re.findall(r'f?"(/[a-z][^"\s]*)"', texto):
            # Sin la consulta (?…) y con las partes calculadas ({…}) como un valor cualquiera.
            limpia = re.sub(r"\{[^}]*\}", "x", ruta.split("?")[0]).rstrip("/") or "/"
            encontradas.add(limpia)
    return encontradas


@pytest.mark.skipif(not APP.is_file(), reason="sin el frontend al lado")
def test_los_botones_del_asistente_llevan_a_rutas_que_existen() -> None:
    patrones = _rutas_app()
    rutas = _rutas_asistente()
    assert len(rutas) > 20
    inexistentes = sorted(r for r in rutas if not any(p.match(r) for p in patrones))
    assert inexistentes == []
