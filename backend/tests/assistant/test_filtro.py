"""Filtro de nombres y documentos antes de enviar la frase (RF-ASE-01 y 02). Nombres ficticios."""

from uuid import UUID

import pytest

from app.modules.assistant.filtro import (
    MARCA_DOCUMENTO,
    EstudianteNombre,
    IndiceNombres,
    filtrar,
)

ANA = EstudianteNombre(UUID(int=1), "Quispe Rojas", "Ana Lucía")
LUIS = EstudianteNombre(UUID(int=2), "Mamani Flores", "Luis Ángel")
JUAN = EstudianteNombre(UUID(int=3), "García Torres", "Juan")
ROSA = EstudianteNombre(UUID(int=4), "García Paz", "Rosa")
PEDRO = EstudianteNombre(UUID(int=5), "De la Cruz Vega", "Pedro")
MARCO = EstudianteNombre(UUID(int=6), "Huamán Mayo", "Marco Antonio")
INDICE = IndiceNombres([ANA, LUIS, JUAN, ROSA, PEDRO, MARCO])


@pytest.mark.parametrize(
    ("frase", "esperado", "candidatos"),
    [
        # Frases de la responsable, con un nombre ficticio.
        (
            "Se encuentra Ana Quispe en el colegio?",
            "Se encuentra [ESTUDIANTE] en el colegio?",
            [ANA],
        ),
        (
            "El estudiante Luis Mamani marco asistencia?",
            "El estudiante [ESTUDIANTE] marco asistencia?",
            [LUIS],
        ),
        # Sin tildes, en minúsculas, con errores de tipeo.
        ("ana lucia quipse vino hoy", "[ESTUDIANTE] vino hoy", [ANA]),
        ("a q hora llego luis mamaní", "a q hora llego [ESTUDIANTE]", [LUIS]),
        (
            "cuantas faltas tiene Rojaz este mes",
            "cuantas faltas tiene [ESTUDIANTE] este mes",
            [ANA],
        ),
        # Nombre compuesto con partículas.
        ("el alumno Pedro de la Cruz falto?", "el alumno [ESTUDIANTE] falto?", [PEDRO]),
        # Ambiguo: dos estudiantes García → pedir elegir.
        ("garcia llego tarde?", "[ESTUDIANTE] llego tarde?", [JUAN, ROSA]),
        ("Rosa Garcia llego tarde?", "[ESTUDIANTE] llego tarde?", [ROSA]),
    ],
)
def test_reconoce_al_estudiante_y_lo_tapa(
    frase: str, esperado: str, candidatos: list[EstudianteNombre]
) -> None:
    filtrada = filtrar(frase, INDICE)
    assert filtrada.texto == esperado
    assert set(filtrada.candidatos) == {c.id for c in candidatos}
    assert filtrada.menciona_estudiante


@pytest.mark.parametrize(
    "frase",
    [
        "Cuantos alumnos faltaron hoy?",
        "cuantos faltaron en quinto A",
        "quienes llegaron tarde",
        "kien esta fuera del colegio ahorita",
        "q alumnos fatlaron en el 4B ayer",  # error de tipeo en una palabra común
        "hay alertas nuevas en mayo?",  # «mayo» es apellido de Marco, pero aquí es el mes
    ],
)
def test_no_tapa_palabras_comunes(frase: str) -> None:
    filtrada = filtrar(frase, INDICE)
    assert filtrada.texto == frase
    assert filtrada.candidatos == ()


def test_un_nombre_que_es_palabra_comun_se_tapa_junto_a_otro_nombre() -> None:
    # «Marco» solo es «marcó»; junto a su apellido, es el estudiante.
    assert filtrar("marco asistencia hoy?", INDICE).texto == "marco asistencia hoy?"
    filtrada = filtrar("Marco Huaman marco asistencia?", INDICE)
    assert filtrada.texto == "[ESTUDIANTE] marco asistencia?"
    assert filtrada.candidatos == (MARCO.id,)
    assert filtrar("Huaman Mayo vino?", INDICE).texto == "[ESTUDIANTE] vino?"


@pytest.mark.parametrize(
    ("frase", "esperado"),
    [
        ("dame el dni 70123456", f"dame el dni {MARCA_DOCUMENTO}"),
        ("el 7012 3456 es de quien", f"el {MARCA_DOCUMENTO} es de quien"),
        ("cuantos faltaron en 5A", "cuantos faltaron en 5A"),
        ("el 26 de noviembre", "el 26 de noviembre"),
    ],
)
def test_tapa_documentos_y_respeta_numeros_cortos(frase: str, esperado: str) -> None:
    assert filtrar(frase, INDICE).texto == esperado


def test_tapa_tambien_a_quien_la_persona_no_puede_ver() -> None:
    # El docente solo ve a Luis: el nombre de Ana se tapa igual (no sale), pero no es candidata.
    filtrada = filtrar("Ana Quispe vino?", INDICE, visibles=frozenset({LUIS.id}))
    assert filtrada.texto == "[ESTUDIANTE] vino?"
    assert filtrada.candidatos == ()
    garcia = filtrar("garcia vino?", INDICE, visibles=frozenset({ROSA.id}))
    assert garcia.candidatos == (ROSA.id,)


def test_el_nombre_completo_manda_sobre_las_coincidencias_sueltas() -> None:
    # «Rosa Garcia» es Rosa: no se elige a Juan García en su lugar. Si Rosa no es visible, a
    # Juan solo se le ofrece como parecido, igual que si no existiera ninguna Rosa (hallazgo 12).
    filtrada = filtrar("Rosa Garcia vino?", INDICE, visibles=frozenset({JUAN.id}))
    assert filtrada.candidatos == (JUAN.id,)
    assert not filtrada.completo


def test_sabe_si_alguien_reune_el_nombre_completo() -> None:
    completo = filtrar("Juan Garcia vino?", INDICE)
    assert completo.candidatos == (JUAN.id,) and completo.completo
    # Nadie se llama Juan Mamani: los dos son solo parecidos.
    parecidos = filtrar("Juan Mamani vino?", INDICE)
    assert parecidos.texto == "[ESTUDIANTE] vino?"
    assert set(parecidos.candidatos) == {JUAN.id, LUIS.id}
    assert not parecidos.completo
    # Un solo nombre con varios que lo llevan sigue siendo «elegir entre homónimos».
    assert filtrar("Garcia vino?", INDICE).completo


@pytest.mark.parametrize(
    ("frase", "desconocido"),
    [
        # Informe de la IA (10-12-2026): un nombre que no es de nadie se trataba como si no
        # hubiera nombre y la respuesta era de toda la secundaria.
        ("faltas de Pedro Ramírez", False),  # Pedro existe: se tapa, no es desconocido
        ("cuantas faltas tiene Kevin Ramírez", True),
        ("el alumno kevin ramirez falto?", True),
        ("cuantos faltaron hoy", False),
        ("aulas del profe Kevin Ramírez", False),  # personal, no estudiante
        ("Cuantos Faltaron Hoy En Quinto", False),
    ],
)
def test_avisa_si_parece_un_nombre_que_no_es_de_nadie(frase: str, desconocido: bool) -> None:
    assert filtrar(frase, INDICE).nombre_desconocido is desconocido
