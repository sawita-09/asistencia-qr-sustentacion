"""Intérprete local: clasificador entrenado + reglas, sin servicios externos."""

import json
from pathlib import Path

import pytest

from app.modules.assistant.clasificador import MODELO, Clasificador, cargar, preparar, rasgos
from app.modules.assistant.intenciones import Indicador, Intencion, Interpretacion
from app.modules.assistant.interprete_local import InterpreteLocal

CARPETA = Path(__file__).parent


@pytest.fixture(scope="module")
def interprete() -> InterpreteLocal:
    return InterpreteLocal()


def test_el_modelo_exportado_conoce_todas_las_intenciones() -> None:
    clasificador = cargar()
    assert sorted(clasificador.clases) == sorted(i.value for i in Intencion)
    assert clasificador.version


def test_preparar_tapa_estudiante_aula_y_numeros() -> None:
    assert preparar("¿Vino [ESTUDIANTE] el 23 al 5to A?") == "vino xestudiante el 0 al xaula"
    assert preparar("cuantas faltas tiene", con_estudiante=True).startswith("xestudiante ")


def test_rasgos_incluyen_fragmentos_palabras_y_pares() -> None:
    cuenta = rasgos("faltaron hoy")
    assert cuenta["w:faltaron"] == 1
    assert cuenta["b:faltaron hoy"] == 1
    assert cuenta["c: fa"] == 1  # fragmento al inicio de la palabra (tolera errores al final)


def test_probabilidades_suman_uno() -> None:
    probabilidades = cargar().probabilidades(preparar("cuantos faltaron hoy"))
    assert sum(probabilidades.values()) == pytest.approx(1.0)


def test_clasificador_minimo_calcula_softmax_a_mano() -> None:
    # Dos clases, un rasgo: sin el rasgo decide el intercepto; con él, el coeficiente.
    modelo = Clasificador(
        {
            "clases": ["saludo", "ayuda"],
            "intercepto": [1.0, 0.0],
            "rasgos": {"w:como": [1.0, [-5.0, 5.0]]},
        }
    )
    assert modelo.predecir("hola").intencion == "saludo"
    assert modelo.predecir("como").intencion == "ayuda"


@pytest.mark.parametrize(
    ("frase", "esperada"),
    [
        ("cuantos alumnos faltaron hoy en 3B", Intencion.FALTAS_CUANTAS),
        ("q chicos no vinieron ayer", Intencion.FALTAS_QUIENES),
        ("quienes llegaron tarde", Intencion.TARDANZAS_QUIENES),
        ("vino [ESTUDIANTE] hoy?", Intencion.ESTUDIANTE_DIA),
        ("cuantas faltas tiene [ESTUDIANTE] en noviembre", Intencion.ESTUDIANTE_MES),
        ("como justifico una falta", Intencion.AYUDA),
        ("hola", Intencion.SALUDO),
        ("cual es el dni de [ESTUDIANTE]", Intencion.NO_PERMITIDA),
        ("cuentame un chiste", Intencion.NO_ENTENDIDA),
    ],
)
def test_intenciones_frecuentes(
    interprete: InterpreteLocal, frase: str, esperada: Intencion
) -> None:
    resultado = interprete.interpretar_sincrono(frase)
    assert resultado is not None
    assert resultado.intencion is esperada


def test_parametros_los_ponen_las_reglas(interprete: InterpreteLocal) -> None:
    resultado = interprete.interpretar_sincrono("q alumnos faltaron en el 4B el jueves")
    assert resultado == Interpretacion(
        intencion=Intencion.FALTAS_QUIENES, aula="4B", cuando="dia:jueves"
    )


def test_parametros_que_no_corresponden_se_descartan(interprete: InterpreteLocal) -> None:
    # El saludo no lleva fecha aunque la frase diga «hoy».
    resultado = interprete.interpretar_sincrono("hola, buenos dias hoy")
    assert resultado == Interpretacion(intencion=Intencion.SALUDO)


def test_con_la_ficha_abierta_la_pregunta_es_sobre_el_estudiante(
    interprete: InterpreteLocal,
) -> None:
    resultado = interprete.interpretar_sincrono("cuantas tardanzas tiene", con_estudiante=True)
    assert resultado is not None
    assert resultado.intencion is Intencion.ESTUDIANTE_MES
    assert resultado.indicador is Indicador.TARDANZAS


def test_con_la_ficha_abierta_un_aula_sigue_siendo_general(interprete: InterpreteLocal) -> None:
    resultado = interprete.interpretar_sincrono("cuantos faltaron hoy en 2C", con_estudiante=True)
    assert resultado is not None
    assert resultado.intencion is Intencion.FALTAS_CUANTAS
    assert resultado.aula == "2C"


def test_pregunta_corta_continua_la_anterior(interprete: InterpreteLocal) -> None:
    anterior = Interpretacion(intencion=Intencion.FALTAS_CUANTAS, cuando="hoy", aula="5A")
    resultado = interprete.interpretar_sincrono("y en 2B?", anterior)
    assert resultado == Interpretacion(intencion=Intencion.FALTAS_CUANTAS, cuando="hoy", aula="2B")


def test_otra_aula_reemplaza_al_grado_anterior(interprete: InterpreteLocal) -> None:
    anterior = Interpretacion(intencion=Intencion.FALTAS_CUANTAS, cuando="hoy", grado=3)
    resultado = interprete.interpretar_sincrono("y en 2B?", anterior)
    assert resultado is not None
    assert (resultado.aula, resultado.grado) == ("2B", None)


def test_pregunta_nueva_tras_otra_conserva_aula_y_fecha(interprete: InterpreteLocal) -> None:
    anterior = Interpretacion(intencion=Intencion.FALTAS_QUIENES, cuando="ayer", aula="5A")
    resultado = interprete.interpretar_sincrono("y quienes llegaron tarde?", anterior)
    assert resultado == Interpretacion(
        intencion=Intencion.TARDANZAS_QUIENES, cuando="ayer", aula="5A"
    )


def test_bajo_el_umbral_no_adivina() -> None:
    exigente = InterpreteLocal(umbral=1.01)  # ninguna probabilidad llega
    resultado = exigente.interpretar_sincrono("cuantos faltaron hoy")
    assert resultado == Interpretacion(intencion=Intencion.NO_ENTENDIDA)


async def test_cumple_el_contrato_asincrono_del_servicio(interprete: InterpreteLocal) -> None:
    resultado = await interprete.interpretar("cuantos faltaron hoy")
    assert resultado is not None
    assert resultado.intencion is Intencion.FALTAS_CUANTAS


def test_no_usa_la_red() -> None:
    # El modelo es un archivo del repositorio: nada que configurar ni enviar afuera.
    assert MODELO.is_file()
    assert "http" not in MODELO.read_text(encoding="utf-8")[:2000]


def test_rendimiento_minimo_en_las_frases_de_prueba(interprete: InterpreteLocal) -> None:
    """Si un reentrenamiento o un cambio de reglas baja de 97 % en las 150 frases ficticias,
    esta prueba lo detecta (al 04-12-2026 acierta 149)."""
    total = completas = 0
    for nombre in ("frases_prueba.json", "frases_variantes.json", "frases_seguimiento.json"):
        for caso in json.loads((CARPETA / nombre).read_text(encoding="utf-8")):
            previa = caso.get("anterior")
            resultado = interprete.interpretar_sincrono(
                caso["frase"],
                Interpretacion.model_validate(previa) if previa else None,
                bool(caso.get("con_estudiante")),
            )
            total += 1
            if resultado is None or resultado.intencion.value not in caso["acepta"]:
                continue
            obtenidos = resultado.model_dump(mode="json")
            if all(obtenidos.get(k) == v for k, v in caso["parametros"].items()):
                completas += 1
    assert completas / total >= 0.97, f"{completas}/{total}"


def test_una_frase_corregida_gana_al_modelo_solo_si_se_parece() -> None:
    interprete = InterpreteLocal()
    rara = "plim plam zzz"
    assert interprete.usar_ejemplos([(rara, "horario")]) is True
    assert interprete.usar_ejemplos([(rara, "horario")]) is False  # sin cambios
    corregida = interprete.interpretar_sincrono("plim plam zzz?")
    assert corregida is not None
    assert corregida.intencion is Intencion.HORARIO
    # Una pregunta distinta sigue con el modelo.
    otra = interprete.interpretar_sincrono("cuantos faltaron hoy en 3B")
    assert otra is not None
    assert (otra.intencion, otra.aula) == (Intencion.FALTAS_CUANTAS, "3B")


def test_una_correccion_con_intencion_desconocida_se_ignora() -> None:
    interprete = InterpreteLocal()
    interprete.usar_ejemplos([("cuantos faltaron hoy", "intencion_que_ya_no_existe")])
    resultado = interprete.interpretar_sincrono("cuantos faltaron hoy")
    assert resultado is not None
    assert resultado.intencion is Intencion.FALTAS_CUANTAS


def test_el_mes_de_un_estudiante_con_un_solo_dia_es_ese_dia(interprete: InterpreteLocal) -> None:
    # Prueba de la responsable (04-12-2026) con la ficha abierta.
    resultado = interprete.interpretar_sincrono("cuantas faltas tiene hoy", con_estudiante=True)
    assert resultado is not None
    assert (resultado.intencion, resultado.cuando) == (Intencion.ESTUDIANTE_DIA, "hoy")


@pytest.mark.parametrize(
    ("frase", "esperada"),
    [
        # Pruebas de la responsable (04-12-2026).
        ("que mes falto mas?", Intencion.FALTAS_POR_MES),
        ("El alumno [ESTUDIANTE] en que mes falto mas?", Intencion.FALTAS_POR_MES),
        ("que estudiantes tuvieron mas falta el mes anterior?", Intencion.RANKING_FALTAS),
        ("quien falto mas el mes de noviembre?", Intencion.RANKING_FALTAS),
        ("como realizo una excepcion de horario?", Intencion.AYUDA),
        ("como cambio el horario?", Intencion.AYUDA),
        ("cual es la ficha de [ESTUDIANTE] ?", Intencion.ESTUDIANTE_FICHA),
        ("Podrias buscar a la alumna [ESTUDIANTE]?", Intencion.ESTUDIANTE_FICHA),
        ("como abro la ficha de [ESTUDIANTE]?", Intencion.ESTUDIANTE_FICHA),
        # Banco de frases con errores (04-12-2026).
        ("en q mes [ESTUDIANTE] falto mas", Intencion.FALTAS_POR_MES),
        ("q aula falta mas", Intencion.ESTADISTICAS),
        ("oe cual salon falta mas oy", Intencion.ESTADISTICAS),
        ("como rechazo una solicitud de apoderado", Intencion.AYUDA),
        ("xq me pide motivo al corregir", Intencion.AYUDA),
        ("mañana no hay clases por el aniversario como lo pongo", Intencion.AYUDA),
    ],
)
def test_preguntas_de_la_responsable(
    interprete: InterpreteLocal, frase: str, esperada: Intencion
) -> None:
    resultado = interprete.interpretar_sincrono(frase)
    assert resultado is not None
    assert resultado.intencion is esperada


def test_y_quienes_son_tras_un_conteo_pide_la_lista(interprete: InterpreteLocal) -> None:
    anterior = Interpretacion(intencion=Intencion.FALTAS_CUANTAS, cuando="hoy", aula="3B")
    resultado = interprete.interpretar_sincrono("y quienes son?", anterior)
    assert resultado == Interpretacion(intencion=Intencion.FALTAS_QUIENES, cuando="hoy", aula="3B")


def test_bancos_de_frases_con_errores(interprete: InterpreteLocal) -> None:
    """Bancos de desarrollo (frases ficticias escritas aparte, 04-12-2026). Si un cambio baja de
    estos mínimos, esta prueba lo detecta. Al 04-12: registros 216/220, ayuda 191/206."""
    for nombre, minimo in (
        ("frases_desarrollo_registros.json", 0.95),
        ("frases_desarrollo_ayuda.json", 0.9),
    ):
        casos = json.loads((CARPETA / nombre).read_text(encoding="utf-8"))
        bien = 0
        for caso in casos:
            previa = caso.get("anterior")
            resultado = interprete.interpretar_sincrono(
                caso["frase"],
                Interpretacion.model_validate(previa) if previa else None,
                bool(caso.get("con_estudiante")),
            )
            if resultado is not None and resultado.intencion.value in caso["acepta"]:
                bien += 1
        assert bien / len(casos) >= minimo, f"{nombre}: {bien}/{len(casos)}"


def test_con_un_estudiante_nombrado_la_pregunta_es_sobre_el(interprete: InterpreteLocal) -> None:
    resultado = interprete.interpretar_sincrono(
        "el estudiante [ESTUDIANTE] del aula 2A, tiene alguna falta en el mes de octubre?"
    )
    assert resultado is not None
    assert (resultado.intencion, resultado.cuando) == (Intencion.ESTUDIANTE_MES, "mes:10")


@pytest.mark.parametrize(
    ("frase", "esperada", "cuando"),
    [
        # El modelo ve una pregunta general; la regla la vuelve sobre el estudiante nombrado.
        ("cuantas faltas hubo en octubre [ESTUDIANTE] 2A", Intencion.ESTUDIANTE_MES, "mes:10"),
        ("tardanzas de octubre en 2A [ESTUDIANTE]", Intencion.ESTUDIANTE_MES, "mes:10"),
        ("quienes faltaron ayer [ESTUDIANTE]", Intencion.ESTUDIANTE_DIA, "ayer"),
    ],
)
def test_la_regla_del_estudiante_nombrado(
    interprete: InterpreteLocal, frase: str, esperada: Intencion, cuando: str
) -> None:
    resultado = interprete.interpretar_sincrono(frase)
    assert resultado is not None
    assert (resultado.intencion, resultado.cuando) == (esperada, cuando)


# Tercera prueba de la responsable (05-12-2026): reglas que deciden mejor que el modelo.
@pytest.mark.parametrize(
    ("frase", "intencion"),
    [
        ("a que estudiante reporto [ESTUDIANTE]?", "incidencias"),
        ("que alumnos reportaron los profes esta semana", "incidencias"),
        ("quiero registrar manualmente a [ESTUDIANTE]", "ayuda"),
        ("necesito justificar a [ESTUDIANTE]", "ayuda"),
        ("algun estudiante necesita corregir su asistencia?", "casos_revision"),
        # No cambian:
        ("como reporto una incidencia?", "ayuda"),
        ("quiero ver la ficha de [ESTUDIANTE]", "estudiante_ficha"),
        ("reporte mensual de 3A", "reporte_mensual"),
    ],
)
def test_reglas_de_la_tercera_prueba(
    interprete: InterpreteLocal, frase: str, intencion: str
) -> None:
    resultado = interprete.interpretar_sincrono(frase, None, False)
    assert resultado is not None and resultado.intencion.value == intencion


def test_las_reglas_corrigen_al_modelo_aunque_se_equivoque() -> None:
    from app.modules.assistant.interprete_local import _por_reglas

    # El modelo vio «a qué estudiante… [nombre]» y pensó en la ficha: es una incidencia.
    assert (
        _por_reglas("a que estudiante reporto [estudiante]?", Intencion.ESTUDIANTE_FICHA, None)
        is Intencion.INCIDENCIAS
    )
    # La pregunta de cómo se reporta sigue siendo ayuda.
    assert _por_reglas("como se reporta una incidencia", Intencion.AYUDA, None) is None
    assert (
        _por_reglas("algun alumno necesita correccion?", Intencion.ESTUDIANTE_DIA, None)
        is Intencion.CASOS_REVISION
    )
    # «¿Cómo sé si algún alumno necesita corrección?» es una duda de uso.
    assert _por_reglas("como se si algun alumno necesita correccion", Intencion.AYUDA, None) is None
    # Con un día, la respuesta con los datos (y el botón para justificarlo) es mejor.
    assert _por_reglas("quiero justificar a [estudiante]", Intencion.ESTUDIANTE_MES, None) is (
        Intencion.AYUDA
    )
    assert (
        _por_reglas(
            "quiero justificar a [estudiante] el lunes", Intencion.ESTUDIANTE_DIA, "dia:lunes"
        )
        is None
    )


@pytest.mark.parametrize(
    "frase",
    [
        "como hago que segundo entre mas tarde mañana",
        "si hoy 1ro sale antes tengo que cerrar antes?",
    ],
)
def test_cambiar_el_horario_de_un_grado_es_una_duda_de_uso(
    interprete: InterpreteLocal, frase: str
) -> None:
    # Prueba de la responsable (07-12-2026): daban estadísticas y cierres pendientes.
    resultado = interprete.interpretar_sincrono(frase)
    assert resultado is not None and resultado.intencion is Intencion.AYUDA


def test_quienes_salieron_antes_sigue_siendo_un_dato(interprete: InterpreteLocal) -> None:
    resultado = interprete.interpretar_sincrono("quienes salieron antes hoy")
    assert resultado is not None and resultado.intencion is not Intencion.AYUDA


def test_a_quien_vigilar_porque_puede_faltar_es_riesgo(interprete: InterpreteLocal) -> None:
    resultado = interprete.interpretar_sincrono(
        "a quien deberia vigilar xq puede faltar mucho las proximas semanas"
    )
    assert resultado is not None and resultado.intencion is Intencion.RIESGO


def test_la_continuacion_con_signo_de_pregunta_tambien_continua(
    interprete: InterpreteLocal,
) -> None:
    # Informe de la IA (10-12-2026): «¿y en 2B?» (con «¿») no continuaba la anterior.
    anterior = Interpretacion(intencion=Intencion.FALTAS_CUANTAS, cuando="hoy", aula="5A")
    resultado = interprete.interpretar_sincrono("¿y en 2B?", anterior)
    assert resultado == Interpretacion(intencion=Intencion.FALTAS_CUANTAS, cuando="hoy", aula="2B")
