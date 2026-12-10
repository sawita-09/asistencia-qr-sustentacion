"""Reglas que leen fecha, aula, grado, indicador y tema sin el modelo (extraer.py)."""

import pytest

from app.modules.assistant import extraer
from app.modules.assistant.intenciones import Indicador, TemaAyuda


def _p(frase: str) -> extraer.Parametros:
    return extraer.parametros(extraer.normalizar(frase))


@pytest.mark.parametrize(
    ("frase", "aula"),
    [
        ("cuantos faltaron en 5A", "5A"),
        ("faltas del 3ro c", "3C"),
        ("lista del 5.º A", "5A"),
        ("tardanzas de quinto b", "5B"),
        ("reporte del 2° 'D'", "2D"),
        ("en el 4to grado seccion E", "4E"),
        ("del 1-b", "1B"),
        ("faltaron en 3 d el lunes", "3D"),
    ],
)
def test_aula_en_cualquier_forma(frase: str, aula: str) -> None:
    resultado = _p(frase)
    assert resultado.aula == aula
    assert resultado.grado is None


@pytest.mark.parametrize(
    ("frase", "grado"),
    [
        ("cuantos faltaron de primero", 1),
        ("asistencia de 3er grado", 3),
        ("los de quinto", 5),
        ("estudiantes de 1 que faltaron", 1),
        ("quienes faltaron ayer en todo segundo", 2),
        ("cuantos estudiantes tiene cuarto", 4),
        ("grado 2", 2),
    ],
)
def test_grado_entero(frase: str, grado: int) -> None:
    resultado = _p(frase)
    assert resultado.grado == grado
    assert resultado.aula is None


@pytest.mark.parametrize(
    "frase",
    [
        "de primero a quinto cuantos faltaron",  # rango, no el aula 1A
        "de 1 a 5 de la tarde",
        "lo primero que quiero saber",  # «primero» sin sentido de grado
    ],
)
def test_no_inventa_aula_ni_grado(frase: str) -> None:
    resultado = _p(frase)
    assert resultado.aula is None
    assert resultado.grado is None


@pytest.mark.parametrize(
    ("frase", "cuando"),
    [
        ("cuantos faltaron hoy", "hoy"),
        ("cuantos faltaron oy", "hoy"),  # error de tipeo frecuente
        ("y ayer?", "ayer"),
        ("mañana hay clases?", "manana"),
        ("llego en la mañana", None),  # la mañana del día, no el día siguiente
        ("faltas de esta semana", "esta_semana"),
        ("la semana pasada", "semana_pasada"),
        ("faltas del mes", "este_mes"),
        ("cuantas faltas tienen en el anterior mes", "mes_pasado"),
        ("en noviembre", "mes:11"),
        ("en setiembre", "mes:9"),
        ("en lo que va del año", "este_anio"),
        ("el jueves", "dia:jueves"),
        ("el martes de la semana pasada", "dia:martes"),
        ("el lunes 23", "fecha:23"),  # sin mes: no se inventa
        ("ayer Jueves 3 cuantos asistieron", "fecha:3"),
        ("el 5 de noviembre", "fecha:5-11"),
        ("el 3/11", "fecha:3-11"),
        ("porcentaje del 5.º A en noviembre", "mes:11"),  # «del 5» no es el día 5
        ("cuantos faltaron en 5A", None),
        ("a las 8:30", None),
        ("cuantos no asistieron ayer en todo el colegio", "ayer"),  # no es «todo el año»
        ("y anteayer?", "anteayer"),
        # «marcó su entrada» no es marzo; «junto» no es junio (banco de frases del 04-12-2026).
        ("[ESTUDIANTE] marco su entrada oy", "hoy"),
        ("vinieron junto con sus papas", None),
        ("los ausentes de hoi", "hoy"),
        # Examen con escritura muy sucia (04-12-2026).
        ("kienes llegaron tarde hoyy", "hoy"),
        ("el 3 d noviembre vino o falto", "fecha:3-11"),
        ("cuantos faltaron antier", "anteayer"),
        ("cuantos faltaron el mes antes de noviembre?", "mes:10"),
        ("el mes anterior a enero", "mes:12"),
        ("el mes despues de octubre", "mes:11"),
        # Errores de tipeo en la palabra de fecha (pruebas de la responsable, 04-12-2026).
        ("cuantos asistieron ayes?", "ayer"),
        ("que estudiantes tuvieron mas falta el mes anteiror?", "mes_pasado"),
        ("faltas de la semna pasada", "semana_pasada"),
        ("en noviebre", "mes:11"),
        ("el juevse", "dia:jueves"),
        ("vienes mañana?", "manana"),  # «vienes» no es «viernes»
    ],
)
def test_cuando_simbolico(frase: str, cuando: str | None) -> None:
    assert _p(frase).cuando == cuando


def test_dia_de_la_semana_para_resolver_la_fecha() -> None:
    assert extraer.dia_semana("el lunes 23") == 0
    assert extraer.dia_semana("el 23") is None


@pytest.mark.parametrize(
    ("frase", "indicador"),
    [
        ("cuantas tardanzas tiene", Indicador.TARDANZAS),
        ("cuantas tardansas tiene", Indicador.TARDANZAS),
        ("cuantas tardnzas lleva", Indicador.TARDANZAS),
        ("cuantas veces llego tarde", Indicador.TARDANZAS),
        ("faltas justificadas", Indicador.JUSTIFICADAS),
        ("cuantas faltas tiene", Indicador.FALTAS),
        ("su porcentaje de asistencia", Indicador.ASISTENCIA),
        ("buenas tardes, resumen de asistencia de octubre", Indicador.ASISTENCIA),
    ],
)
def test_indicador(frase: str, indicador: Indicador) -> None:
    assert _p(frase).indicador is indicador


@pytest.mark.parametrize(
    ("frase", "tema"),
    [
        ("como justifico una falta", TemaAyuda.JUSTIFICAR),
        ("komo corrijo una asistencia", TemaAyuda.CORREGIR),
        ("como puedo hacer una incidendcia", TemaAyuda.INCIDENCIAS),
        ("que hago si no hay internet", TemaAyuda.SIN_INTERNET),
        ("que significa la T", TemaAyuda.CODIGOS),
        ("como importo la nomina del siagie", TemaAyuda.IMPORTAR),
        ("como funciona esto", TemaAyuda.OTRO),
    ],
)
def test_tema_de_ayuda(frase: str, tema: TemaAyuda) -> None:
    assert _p(frase).tema is tema


def test_tapar_aula_y_grado_para_el_clasificador() -> None:
    assert (
        extraer.tapar_aula_y_grado("faltas del 5to a y de tercero")
        == "faltas del xaula y de xgrado"
    )


def test_dekgadi_galvez_junto_a_un_apellido_reconocido() -> None:
    """Dos errores en «Delgado» se aceptan solo pegados a «Galvez» y entre esos estudiantes."""
    from uuid import uuid4

    from app.modules.assistant.filtro import EstudianteNombre, IndiceNombres, filtrar

    ian = EstudianteNombre(uuid4(), "Delgado Galvez", "Ian")
    otros = [
        EstudianteNombre(uuid4(), "Mamani Galvez", "Gabriel"),
        EstudianteNombre(uuid4(), "Ramos Galvez", "Mia"),
    ]
    indice = IndiceNombres([ian, *otros])
    filtrada = filtrar("Dekgadi Galvez tiene apoderado vinculado?", indice)
    assert filtrada.texto == "[ESTUDIANTE] tiene apoderado vinculado?"
    assert filtrada.candidatos == (ian.id,)
    # Una palabra común junto al apellido no se toma por nombre.
    assert (
        filtrar("cuantas faltas tiene Galvez", indice).texto == "cuantas faltas tiene [ESTUDIANTE]"
    )


@pytest.mark.parametrize(
    ("frase", "cuando"),
    [
        ("quisiera ver la estadistica de 1grado desde el 03-05 hasta el 09-11", "rango:3-5:9-11"),
        ("faltas de 3A del 3 al 9 de noviembre", "rango:3-11:9-11"),
        ("del 3/11 al 20/11", "rango:3-11:20-11"),
        ("asistencia del 15 de marzo al 2 de abril", "rango:15-3:2-4"),
        ("entre el 2 y el 10 de octubre", "rango:2-10:10-10"),
        ("estadisticas de mayo a noviembre", "rango:1-5:u-11"),
        ("entre septiembre y noviembre", "rango:1-9:u-11"),
        ("desde el 1 de octubre hasta hoy", "rango:1-10:h"),
        ("desde octubre hasta ahora", "rango:1-10:h"),
        # No son rangos de fechas.
        ("compara octubre y noviembre", "mes:10"),
        ("de 5 a 6 de la tarde", None),
        ("cuantos faltaron de 3 a 5", None),
        ("de primero a quinto en noviembre", "mes:11"),
    ],
)
def test_rango_de_fechas(frase: str, cuando: str | None) -> None:
    assert _p(frase).cuando == cuando


@pytest.mark.parametrize(
    ("frase", "aula"),
    [
        # Informe de la IA (10-12-2026): «en 1A el 4 de diciembre» perdía el aula.
        ("cuantos faltaron en 1A el 4 de diciembre", "1A"),
        ("quienes faltaron en 5to A el martes", "5A"),
        ("faltas del 1a la semana pasada", "1A"),
        # «a» como preposición sigue sin ser sección.
        ("de 5 a las 8", None),
        ("del 3 a la fecha", None),
    ],
)
def test_seccion_seguida_de_un_articulo(frase: str, aula: str | None) -> None:
    assert _p(frase).aula == aula
