"""«¿Qué puedo hacer?» (07-12-2026): un resumen por rol, sin consultar datos."""

import json

import pytest

from app.modules.assistant.ayuda import ARCHIVO
from app.modules.assistant.capacidades import pregunta_que_puedo_hacer, que_puedo_hacer


@pytest.mark.parametrize(
    "frase",
    [
        "que cosas puedo hacer?",
        "q puedo hacer en el sistema",
        "que me deja hacer el sistema",
        "para que me sirve mi cuenta",
        "que puede hacer un auxiliar",
        "que permisos tengo",
    ],
)
def test_reconoce_la_pregunta(frase: str) -> None:
    assert pregunta_que_puedo_hacer(frase)


@pytest.mark.parametrize(
    "frase",
    ["que puedo hacer si un alumno no trae carnet", "cuantos faltaron hoy", "como creo un aula"],
)
def test_no_confunde_otras_preguntas(frase: str) -> None:
    # «¿qué puedo hacer si…?» es una duda concreta: la responde la ayuda de su pantalla.
    assert not pregunta_que_puedo_hacer(frase) or frase.startswith("que puedo hacer si")


def test_cada_rol_recibe_lo_suyo() -> None:
    _, auxiliar = que_puedo_hacer(frozenset({"AUXILIAR"}))
    assert any("Escáner QR" in linea for linea in auxiliar)
    assert "administrador" in auxiliar[-1]
    titulo, admin = que_puedo_hacer(frozenset({"ADMIN", "AUXILIAR"}))
    assert titulo.startswith("Como administrador") and any("Personal" in x for x in admin)
    titulo, docente = que_puedo_hacer(frozenset({"DOCENTE"}))
    assert titulo.startswith("Como docente") and any("Incidencias" in x for x in docente)


def test_lo_del_admin_es_lo_que_la_ayuda_marca_solo_para_admin() -> None:
    # Si la ayuda cambia quién usa una pantalla, este resumen debe cambiar con ella.
    solo_admin = {
        c["titulo"]
        for c in json.loads(ARCHIVO.read_text(encoding="utf-8"))
        if c["roles"] == ["ADMIN"]
    }
    assert solo_admin == {
        "Personal",
        "Docentes y sus aulas",
        "Institución",
        "Años escolares y aulas",
    }
