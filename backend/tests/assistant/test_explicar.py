# ruff: noqa: RUF001
# (los textos imitan las alertas, que usan la raya del periodo)
"""Explicación de las alertas pegadas en el asistente (textos de app.alerta_explicacion)."""

from datetime import date

from app.modules.assistant.explicar import explicar_alerta

HOY = date(2026, 12, 2)
AULA = (
    'que significa esto? "En 3.º A faltó en promedio el 10.0 % de los estudiantes en sus últimos '
    "5 días cerrados (25/11–01/12); lo habitual en el aula es 3.0 % (± 4.3) en los 30 días "
    'anteriores."'
)
FALTAS_PROPIA = (
    "Faltó 4 de sus últimos 10 días evaluables (17/11–28/11). Lo habitual en este estudiante es "
    "1 de cada 20 (2 de 40 días) (01/10–14/11); en su aula, 1 de cada 25 (40 de 1000 "
    "estudiante-días). Con su ritmo habitual, 4 faltas o más en 10 días pasarían por azar "
    "alrededor de 1 vez de cada 1250."
)
FALTAS_SIN_BASE = (
    "Faltó 3 de sus últimos 10 días evaluables (17/11–28/11). Todavía no tiene línea base propia "
    "(8 días evaluables): se compara con su aula, donde lo habitual es 1 de cada 25 (40 de 1000 "
    "estudiante-días). Con el ritmo de su aula, 3 faltas o más en 10 días pasarían por azar "
    "alrededor de 1 vez de cada 120. Frente a su propio ritmo no se sale de lo normal; frente a "
    "su aula, sí."
)
TARDANZAS = (
    "Llegó tarde 5 de los 9 días que asistió (17/11–28/11). Lo habitual en este estudiante es "
    "1 de cada 9 (4 de 36 días asistidos) (01/10–14/11); en su aula, 1 de cada 10 (90 de 900 "
    "asistencias). Con su ritmo habitual, 5 tardanzas o más en 9 días pasarían por azar "
    "alrededor de 1 vez de cada 300."
)
RACHA = "Lleva 3 días evaluables seguidos con falta sin justificar (26/11 a 30/11)."


def test_caida_del_aula_explicada_cifra_por_cifra() -> None:
    e = explicar_alerta(AULA, HOY)
    assert e is not None
    assert e.texto.startswith("Es una alerta de «Caída del aula»: 3.º A")
    assert (e.aula, e.desde, e.hasta) == ("3A", date(2026, 11, 25), date(2026, 12, 1))
    todo = "\n".join(e.lineas)
    assert "del 25/11 al 01/12 (los últimos 5 días" in todo
    assert "faltaba en promedio el 3 % por día" in todo
    assert "entre 0 % y 7.3 %" in todo
    assert "3.3 veces lo habitual" in todo
    assert "el 10 % de los estudiantes (unos 10 de cada 100)" in todo
    assert "revisa la relación diaria de esos días" in todo


def test_dias_atipicos() -> None:
    e = explicar_alerta(AULA[:-2] + " Días atípicos: 26/11 (45.0 %), 27/11 (50.0 %).", HOY)
    assert e is not None
    assert any("Días atípicos (26/11 (45.0 %), 27/11 (50.0 %))" in linea for linea in e.lineas)


def test_mas_faltas_con_su_propio_ritmo() -> None:
    e = explicar_alerta(FALTAS_PROPIA, HOY)
    assert e is not None and e.texto == "Es una alerta de «Más faltas de lo habitual»."
    todo = "\n".join(e.lineas)
    assert "faltó 4 de sus últimos 10 días evaluables (del 17/11 al 28/11)" in todo
    assert "Lo habitual en él o ella, antes de ese periodo: 1 de cada 20 (2 de 40 días)." in todo
    assert "Lo habitual en su aula: 1 de cada 25 (40 de 1000 estudiante-días)." in todo
    assert "pasaría solo por casualidad más o menos 1 vez de cada 1250" in todo


def test_sin_linea_base_y_solo_frente_al_aula() -> None:
    e = explicar_alerta(FALTAS_SIN_BASE, HOY)
    assert e is not None
    todo = "\n".join(e.lineas)
    assert "pocos días registrados (8)" in todo
    assert "son bastantes más que las de sus compañeros" in todo


def test_tardanzas_y_racha() -> None:
    e = explicar_alerta(TARDANZAS, HOY)
    assert e is not None and "Más tardanzas" in e.texto
    assert "de los 9 días que vino (del 17/11 al 28/11), llegó tarde 5" in e.lineas[0]
    e = explicar_alerta(RACHA, HOY)
    assert e is not None and e.texto == "Es una alerta de «Racha de faltas»."
    assert "faltó 3 días de clase seguidos (del 26/11 al 30/11)" in e.lineas[0]


def test_una_pregunta_comun_no_es_una_alerta() -> None:
    assert explicar_alerta("cuantos faltaron en promedio en 3A?", HOY) is None
    assert explicar_alerta("que significa la letra J?", HOY) is None


def test_un_periodo_de_diciembre_leido_en_enero_es_del_anio_anterior() -> None:
    e = explicar_alerta(AULA.replace("25/11–01/12", "22/12–29/12"), date(2027, 1, 5))
    assert e is not None and e.desde == date(2026, 12, 22)
