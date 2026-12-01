"""Intenciones del asistente (Base §6.17): validación de lo que devuelve el modelo."""

import json
import re
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.modules.assistant.intenciones import (
    INSTRUCCIONES,
    RELEVANTES,
    Intencion,
    Interpretacion,
    instrucciones,
)

FRASES = [
    caso
    for archivo in ("frases_prueba.json", "frases_variantes.json", "frases_seguimiento.json")
    for caso in json.loads((Path(__file__).parent / archivo).read_text(encoding="utf-8"))
]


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
        ("5a", "5A"),
        ("quinto A", "5A"),
        ("Quinto 'a'", "5A"),
        ("primero b", "1B"),
        ("tercer C", "3C"),
        ("5-A", "5A"),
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


@pytest.mark.parametrize(("escrito", "numero"), [("quinto", 5), ("5to", 5), ("1ro", 1), ("2", 2)])
def test_el_grado_en_palabras(escrito: str, numero: int) -> None:
    assert Interpretacion.model_validate({"intencion": "sin_registro", "grado": escrito}).grado == (
        numero
    )


def test_un_parametro_que_no_corresponde_se_descarta() -> None:
    # Caso real de la prueba: «tiene el carnet activo?» → indicador «carnets» (no existe).
    interpretacion = Interpretacion.model_validate(
        {"intencion": "estudiante_situacion", "indicador": "carnets", "aula": "9Z"}
    )
    assert interpretacion.indicador is None
    assert interpretacion.aula is None


def test_cada_intencion_declara_sus_parametros() -> None:
    assert set(RELEVANTES) == set(Intencion)
    for caso in FRASES:
        for intencion in caso["acepta"]:
            assert set(caso["parametros"]) <= RELEVANTES[Intencion(intencion)], caso["frase"]


@pytest.mark.parametrize(
    ("escrito", "normalizado"),
    [("fecha:5-viernes", "dia:viernes"), ("el viernes", "dia:viernes"), ("noviembre", "mes:11")],
)
def test_rescata_el_dia_o_el_mes(escrito: str, normalizado: str) -> None:
    # Caso real (01-12-2026): el modelo devolvió «fecha:5-viernes».
    assert Interpretacion.model_validate(
        {"intencion": "estudiante_dia", "cuando": escrito}
    ).cuando == (normalizado)


def test_no_inventa_si_hay_dos_dias() -> None:
    with pytest.raises(ValidationError):
        Interpretacion.model_validate({"intencion": "estudiante_dia", "cuando": "lunes o martes"})


def test_las_instrucciones_llevan_la_pregunta_anterior_sin_frase() -> None:
    assert instrucciones() == INSTRUCCIONES
    anterior = Interpretacion.model_validate({"intencion": "estudiante_mes", "cuando": "este_mes"})
    texto = instrucciones(anterior)
    assert texto.startswith(INSTRUCCIONES)
    assert '{"intencion":"estudiante_mes","cuando":"este_mes"}' in texto


def test_el_alias_inventado_se_traduce() -> None:
    # Caso real: «cuantas faltas tiene durante todo el año» → «estudiante_anio».
    interpretacion = Interpretacion.model_validate(
        {"intencion": "estudiante_anio", "cuando": "este_anio", "indicador": "faltas"}
    )
    assert interpretacion.intencion is Intencion.ESTUDIANTE_MES
    assert interpretacion.cuando == "este_anio"
