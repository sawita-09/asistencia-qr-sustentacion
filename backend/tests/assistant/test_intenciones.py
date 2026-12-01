"""Intenciones del asistente (Base §6.17): validación de lo que devuelve el modelo."""

import json
import re
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.modules.assistant.intenciones import INSTRUCCIONES, Intencion, Interpretacion

FRASES = json.loads((Path(__file__).parent / "frases_prueba.json").read_text(encoding="utf-8"))


def test_las_frases_de_prueba_usan_intenciones_y_parametros_validos() -> None:
    assert len(FRASES) >= 50
    for caso in FRASES:
        assert caso["acepta"], caso["frase"]
        for intencion in caso["acepta"]:
            esperado = Interpretacion.model_validate({"intencion": intencion, **caso["parametros"]})
            assert esperado.model_dump(include=set(caso["parametros"])) == caso["parametros"]


def test_las_frases_de_prueba_no_traen_documentos() -> None:
    # Los nombres van como [ESTUDIANTE], igual que los deja el filtro (RF-ASE-02).
    for caso in FRASES:
        assert re.search(r"\d{8,}", caso["frase"]) is None, caso["frase"]


def test_las_instrucciones_nombran_todas_las_intenciones() -> None:
    for intencion in Intencion:
        assert f"- {intencion.value}:" in INSTRUCCIONES


@pytest.mark.parametrize(
    ("escrito", "normalizado"),
    [
        ("5A", "5A"),
        ("5 a", "5A"),
        ("5to A", "5A"),
        ("5.º A", "5A"),
        ("3ro c", "3C"),
        ("1° B", "1B"),
    ],
)
def test_el_aula_se_normaliza(escrito: str, normalizado: str) -> None:
    interpretacion = Interpretacion.model_validate({"intencion": "faltas_cuantas", "aula": escrito})
    assert interpretacion.aula == normalizado


@pytest.mark.parametrize(
    "malo",
    [
        {"intencion": "borrar_todo"},
        {"intencion": "faltas_cuantas", "aula": "7A"},
        {"intencion": "faltas_cuantas", "grado": 6},
        {"intencion": "faltas_cuantas", "cuando": "el año que viene"},
        {"intencion": "faltas_cuantas", "estudiante_id": "x"},
        {"intencion": "ayuda", "tema": "hackear"},
    ],
)
def test_lo_que_no_esta_en_la_lista_no_valida(malo: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        Interpretacion.model_validate(malo)


@pytest.mark.parametrize("cuando", ["hoy", "dia:jueves", "mes:11", "fecha:26", "fecha:26-11"])
def test_cuando_simbolico_valido(cuando: str) -> None:
    assert Interpretacion.model_validate({"intencion": "faltas_cuantas", "cuando": cuando}).cuando


def test_tolera_errores_de_forma_del_modelo() -> None:
    interpretacion = Interpretacion.model_validate(
        {"intencion": "calendario", "cuando": "mañana", "aula": "null", "grado": "", "tema": None}
    )
    assert interpretacion.cuando == "manana"
    assert interpretacion.aula is None
    assert interpretacion.grado is None
    espaciado = Interpretacion.model_validate({"intencion": "calendario", "cuando": "dia : Jueves"})
    assert espaciado.cuando == "dia:jueves"
