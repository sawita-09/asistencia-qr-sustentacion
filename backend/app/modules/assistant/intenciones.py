"""Intenciones del asistente de consultas (Base §6.17, ADR-18, N-231).

El modelo de lenguaje solo clasifica la frase (ya filtrada: sin nombres ni documentos) en una
de estas intenciones y extrae sus parámetros. Nunca ve datos. Lo que devuelve se valida aquí;
lo que no valide se trata como «no entendí».
"""

import re
import unicodedata
from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class Intencion(StrEnum):
    FALTAS_CUANTAS = "faltas_cuantas"
    FALTAS_QUIENES = "faltas_quienes"
    TARDANZAS_QUIENES = "tardanzas_quienes"
    SIN_REGISTRO = "sin_registro"
    JUSTIFICACIONES = "justificaciones"
    RANKING_FALTAS = "ranking_faltas"
    FALTAS_POR_MES = "faltas_por_mes"
    ESTADISTICAS = "estadisticas"
    ESTUDIANTE_MES = "estudiante_mes"
    ESTUDIANTE_DIA = "estudiante_dia"
    ESTUDIANTE_SITUACION = "estudiante_situacion"
    ESTUDIANTE_FICHA = "estudiante_ficha"
    ESTUDIANTE_DIAS = "estudiante_dias"
    ESTUDIANTE_ULTIMA = "estudiante_ultima"
    SIN_APODERADO = "sin_apoderado"
    QUIEN_CAMBIO = "quien_cambio"
    COMPARAR_PERIODOS = "comparar_periodos"
    ALERTAS = "alertas"
    PATRONES = "patrones"
    RIESGO = "riesgo"
    SALIDAS_FUERA = "salidas_fuera"
    CIERRES_PENDIENTES = "cierres_pendientes"
    CASOS_REVISION = "casos_revision"
    SOLICITUDES_FAMILIA = "solicitudes_familia"
    INCIDENCIAS = "incidencias"
    SUSPENSIONES = "suspensiones"
    PERMANENCIAS = "permanencias"
    MESES_ABIERTOS = "meses_abiertos"
    MIS_AULAS = "mis_aulas"
    CARNETS_PENDIENTES = "carnets_pendientes"
    PERSONAL = "personal"
    DOCENTES_AULA = "docentes_aula"
    AULAS_DOCENTE = "aulas_docente"
    ACTIVIDAD_PERSONAL = "actividad_personal"
    SIN_AULA = "sin_aula"
    LISTA_ESTUDIANTES = "lista_estudiantes"
    CALENDARIO = "calendario"
    HORARIO = "horario"
    REPORTE_MENSUAL = "reporte_mensual"
    AYUDA = "ayuda"
    SALUDO = "saludo"
    AGRADECIMIENTO = "agradecimiento"
    NO_PERMITIDA = "no_permitida"
    NO_ENTENDIDA = "no_entendida"


class Indicador(StrEnum):
    FALTAS = "faltas"
    TARDANZAS = "tardanzas"
    JUSTIFICADAS = "justificadas"
    ASISTENCIA = "asistencia"


class TemaAyuda(StrEnum):
    JUSTIFICAR = "justificar"
    CORREGIR = "corregir"
    REGISTRO_MANUAL = "registro_manual"
    SIN_INTERNET = "sin_internet"
    CODIGOS = "codigos"
    CARNETS = "carnets"
    APODERADOS = "apoderados"
    CIERRE = "cierre"
    IMPORTAR = "importar"
    ALERTAS = "alertas"
    INCIDENCIAS = "incidencias"
    SUSPENSIONES = "suspensiones"
    ESTADISTICAS = "estadisticas"
    OTRO = "otro"


# «cuando» es simbólico; el backend lo convierte en fechas con app.fecha_escolar(): así el
# modelo no calcula fechas (se equivoca) ni necesita saber qué día es.
_CUANDO = re.compile(
    r"^(hoy|ayer|anteayer|manana|esta_semana|semana_pasada|este_mes|mes_pasado|este_anio"
    r"|dia:(lunes|martes|miercoles|jueves|viernes|sabado|domingo)"
    r"|mes:(1[0-2]|[1-9])"
    r"|fecha:([1-9]|[12][0-9]|3[01])(-(1[0-2]|[1-9])(-([0-9]{4}))?)?"
    # Un rango «desde… hasta…»: rango:3-5:9-11 (la «u» es el último día del mes; «h», hoy), con
    # el año si se escribió: rango:3-5-2025:9-11-2025.
    r"|rango:([1-9]|[12][0-9]|3[01])-(1[0-2]|[1-9])(-[0-9]{4})?"
    r":(h|([1-9]|[12][0-9]|3[01]|u)-(1[0-2]|[1-9])(-[0-9]{4})?))$"
)
# «5A», «5 a», «5to A», «5.º A», «5° a», «quinto A», «5-'A'» → "5A".
_AULA = re.compile(r"^([1-5])[^A-Z0-9]*(?:RO|DO|ER|TO|VO|NO)?[^A-Z0-9]*([A-Z])$")
_DIAS = ("lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo")
_MESES = (
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
)
_GRADO_EN_PALABRAS = {
    "PRIMERO": "1",
    "PRIMER": "1",
    "SEGUNDO": "2",
    "TERCERO": "3",
    "TERCER": "3",
    "CUARTO": "4",
    "QUINTO": "5",
}
_GRADO_PALABRA = re.compile(r"^(" + "|".join(_GRADO_EN_PALABRAS) + r")")


def _sin_tildes(texto: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn"
    )


# Qué parámetros usa cada intención. Los demás se descartan antes de validar: si el modelo
# agrega uno que no corresponde (aunque tenga un valor raro), no estropea una intención correcta.
RELEVANTES: dict[Intencion, frozenset[str]] = {
    Intencion.FALTAS_CUANTAS: frozenset({"cuando", "aula", "grado"}),
    Intencion.FALTAS_QUIENES: frozenset({"cuando", "aula", "grado"}),
    Intencion.TARDANZAS_QUIENES: frozenset({"cuando", "aula", "grado"}),
    Intencion.SIN_REGISTRO: frozenset({"aula", "grado"}),
    Intencion.JUSTIFICACIONES: frozenset({"cuando", "aula", "grado"}),
    Intencion.RANKING_FALTAS: frozenset({"cuando", "aula", "grado"}),
    Intencion.FALTAS_POR_MES: frozenset({"aula", "grado", "indicador"}),
    Intencion.ESTADISTICAS: frozenset({"cuando", "aula", "grado", "indicador"}),
    Intencion.ESTUDIANTE_MES: frozenset({"cuando", "indicador"}),
    Intencion.ESTUDIANTE_DIA: frozenset({"cuando"}),
    Intencion.ESTUDIANTE_SITUACION: frozenset(),
    Intencion.ESTUDIANTE_FICHA: frozenset(),
    Intencion.ESTUDIANTE_DIAS: frozenset({"cuando", "indicador"}),
    Intencion.ESTUDIANTE_ULTIMA: frozenset({"indicador"}),
    Intencion.SIN_APODERADO: frozenset({"aula", "grado"}),
    Intencion.QUIEN_CAMBIO: frozenset({"cuando"}),
    Intencion.COMPARAR_PERIODOS: frozenset({"cuando", "aula", "grado", "indicador"}),
    Intencion.ALERTAS: frozenset({"aula", "grado"}),
    Intencion.PATRONES: frozenset({"aula", "grado"}),
    Intencion.RIESGO: frozenset({"aula", "grado"}),
    Intencion.SALIDAS_FUERA: frozenset({"cuando", "aula", "grado"}),
    Intencion.CIERRES_PENDIENTES: frozenset({"cuando", "aula", "grado"}),
    Intencion.CASOS_REVISION: frozenset(),
    Intencion.SOLICITUDES_FAMILIA: frozenset(),
    Intencion.INCIDENCIAS: frozenset({"aula", "grado"}),
    Intencion.SUSPENSIONES: frozenset({"cuando", "aula", "grado"}),
    Intencion.PERMANENCIAS: frozenset({"cuando", "aula", "grado"}),
    Intencion.MESES_ABIERTOS: frozenset({"cuando", "aula", "grado"}),
    Intencion.MIS_AULAS: frozenset(),
    Intencion.CARNETS_PENDIENTES: frozenset({"aula", "grado"}),
    Intencion.PERSONAL: frozenset(),
    Intencion.DOCENTES_AULA: frozenset({"aula", "grado"}),
    Intencion.AULAS_DOCENTE: frozenset(),
    Intencion.ACTIVIDAD_PERSONAL: frozenset({"cuando"}),
    Intencion.SIN_AULA: frozenset(),
    Intencion.LISTA_ESTUDIANTES: frozenset({"aula", "grado"}),
    Intencion.CALENDARIO: frozenset({"cuando"}),
    Intencion.HORARIO: frozenset({"cuando"}),
    Intencion.REPORTE_MENSUAL: frozenset({"cuando", "aula"}),
    Intencion.AYUDA: frozenset({"tema"}),
    Intencion.SALUDO: frozenset(),
    Intencion.AGRADECIMIENTO: frozenset(),
    Intencion.NO_PERMITIDA: frozenset(),
    Intencion.NO_ENTENDIDA: frozenset(),
}
_ALIAS: dict[str, Intencion] = {
    "estudiante_anio": Intencion.ESTUDIANTE_MES,
    "estudiante_ano": Intencion.ESTUDIANTE_MES,
    "estudiante_año": Intencion.ESTUDIANTE_MES,
}
_PARAMETROS = frozenset({"cuando", "aula", "grado", "indicador", "tema"})


class Interpretacion(BaseModel):
    """Lo único que el modelo puede devolver. Campos de más o con otro formato: no valida."""

    model_config = ConfigDict(extra="forbid")

    intencion: Intencion
    cuando: str | None = None
    aula: str | None = None
    grado: Annotated[int | None, Field(ge=1, le=5)] = None
    indicador: Indicador | None = None
    tema: TemaAyuda | None = None

    @model_validator(mode="before")
    @classmethod
    def _preparar(cls, datos: object) -> object:
        if not isinstance(datos, dict):
            return datos
        # Algunos modelos escriben "null" o "" en lugar de null: es lo mismo.
        limpio = {
            clave: None
            if isinstance(valor, str) and valor.strip().lower() in ("", "null")
            else valor
            for clave, valor in datos.items()
        }
        # Nombres que el modelo inventa con un sentido inequívoco (visto el 01-12-2026).
        alias = _ALIAS.get(str(limpio.get("intencion")))
        if alias is not None:
            limpio["intencion"] = alias.value
        try:
            relevantes = RELEVANTES[Intencion(str(limpio.get("intencion")))]
        except ValueError:
            return limpio  # intención desconocida: la validación la rechaza
        return {
            clave: valor
            for clave, valor in limpio.items()
            if clave not in _PARAMETROS or clave in relevantes
        }

    @field_validator("cuando")
    @classmethod
    def _cuando(cls, valor: str | None) -> str | None:
        if valor is None:
            return None
        valor = re.sub(r"\s*:\s*", ":", valor.strip().lower())
        valor = valor.translate(str.maketrans("áéíóúñ", "aeioun"))
        if _CUANDO.match(valor):
            return valor
        # El modelo a veces escribe «fecha:5-viernes», «el viernes» o «noviembre»: se rescata el
        # día de la semana o el mes; si no hay ninguno, no valida.
        palabras = re.findall(r"[a-z]+", valor)
        dias = [p for p in palabras if p in _DIAS]
        meses = [p for p in palabras if p in _MESES]
        if len(dias) == 1 and not meses:
            return f"dia:{dias[0]}"
        if len(meses) == 1 and not dias:
            return f"mes:{_MESES.index(meses[0]) + 1}"
        raise ValueError("cuando con formato desconocido")

    @field_validator("aula")
    @classmethod
    def _aula(cls, valor: str | None) -> str | None:
        if valor is None:
            return None
        compacto = re.sub(r"[\s\"']", "", _sin_tildes(valor).upper())
        compacto = _GRADO_PALABRA.sub(lambda m: _GRADO_EN_PALABRAS[m.group(1)], compacto)
        coincide = _AULA.match(compacto)
        if not coincide:
            raise ValueError("aula con formato desconocido")
        return coincide.group(1) + coincide.group(2)

    @field_validator("grado", mode="before")
    @classmethod
    def _grado(cls, valor: object) -> object:
        # «quinto», «5to», «5.º» → 5. Un número ya viene bien.
        if not isinstance(valor, str):
            return valor
        compacto = re.sub(r"[^A-Z0-9]", "", _sin_tildes(valor).upper())
        compacto = _GRADO_PALABRA.sub(lambda m: _GRADO_EN_PALABRAS[m.group(1)], compacto)
        coincide = re.match(r"^([1-5])(?:RO|DO|ER|TO|VO|NO|O)?$", compacto)
        return int(coincide.group(1)) if coincide else valor


INSTRUCCIONES = """Eres el clasificador de preguntas del sistema de asistencia de un colegio \
secundario de Perú (grados 1.º a 5.º, secciones A, B, C…). No respondes la pregunta: solo la \
clasificas. Responde ÚNICAMENTE un objeto JSON, sin texto antes ni después, con estas claves:
{"intencion": …, "cuando": …, "aula": …, "grado": …, "indicador": …, "tema": …}
Usa null en las claves que no apliquen.

intencion (una):
- faltas_cuantas: cuántos faltaron (o vinieron) en un día, un aula, un grado o toda la secundaria.
- faltas_quienes: qué estudiantes faltaron (lista).
- tardanzas_quienes: qué estudiantes llegaron tarde.
- sin_registro: quiénes no han marcado todavía hoy.
- justificaciones: qué estudiantes tienen justificación.
- ranking_faltas: qué ESTUDIANTE o estudiantes faltan más (personas, no aulas).
- faltas_por_mes: en qué MES se faltó (o se llegó tarde) más, de la secundaria, un aula, un \
grado o UN estudiante («¿qué mes faltó más?», «mes con más faltas»).
- estadisticas: porcentajes y comparaciones entre aulas, salones o grados en un periodo \
(«qué aula o qué grado falta más»).
- estudiante_mes: faltas, tardanzas, justificaciones o porcentaje de UN estudiante en un mes o \
en el año (para el año entero usa cuando = este_anio; no existe «estudiante_anio»).
- estudiante_dia: si UN estudiante vino, a qué hora llegó, si marcó, si está en el colegio, o \
justificar/corregir un día suyo.
- estudiante_situacion: si UN estudiante está suspendido, si su carnet está activo o si tiene \
apoderado vinculado.
- estudiante_ficha: abrir, ver o buscar la ficha de UN estudiante («¿cuál es la ficha de…?», \
«busca a la alumna…»).
- estudiante_dias: QUÉ DÍAS (las fechas) faltó, llegó tarde o justificó UN estudiante.
- estudiante_ultima: cuándo faltó por última vez UN estudiante o cuántos días seguidos lleva \
sin venir.
- sin_apoderado: qué estudiantes (de un aula o grado) no tienen apoderado vinculado o tienen \
una solicitud pendiente.
- quien_cambio: quién corrigió, justificó, anuló o registró la asistencia de UN estudiante.
- comparar_periodos: si se faltó más o menos en un periodo que en otro (este mes contra el \
anterior, octubre contra noviembre), de un aula, un grado, la secundaria o UN estudiante.
- permanencias: quiénes se quedan después de clases con permiso (permanencia) hoy o un día.
- meses_abiertos: qué meses faltan cerrar (cierre mensual) o si un mes está cerrado.
- suspensiones: qué o cuántos estudiantes están suspendidos (en general, sin nombrar a uno).
- mis_aulas: de qué aula es tutor quien pregunta, qué aulas o cuántas tiene asignadas.
- carnets_pendientes: qué o cuántos estudiantes no tienen carnet (o no lo tienen activo), \
de un aula, un grado o todos.
- personal: cuántos docentes, auxiliares o administradores (el personal de la institución) \
hay registrados o con cuenta.
- docentes_aula: quién es el tutor o qué docentes enseñan en un aula.
- aulas_docente: qué aulas tiene (o de cuál es tutor) un docente nombrado.
- actividad_personal: cuánto registró cada persona del personal (ingresos, salidas, correcciones) \
en un periodo, o quién registró más.
- alertas: alertas de asistencia (de todos o de un estudiante); también qué o cuántos \
estudiantes necesitan seguimiento.
- patrones: patrones de asistencia: quién falta o llega tarde siempre un mismo día de la \
semana y quiénes faltan juntos (de todos, de un aula o de un estudiante).
- riesgo: riesgo estimado de inasistencia (predicción): quiénes están en riesgo alto o medio, \
cuántos, o el riesgo de UN estudiante y por qué.
- salidas_fuera: quiénes salieron antes o están fuera del colegio ahora.
- cierres_pendientes: si falta cerrar algún día o algún mes.
- casos_revision: casos de asistencia en revisión (lecturas dudosas del escáner).
- solicitudes_familia: solicitudes de padres o apoderados para vincularse con un estudiante: \
cuántas hay pendientes, aprobadas o rechazadas.
- incidencias: incidencias que reportan los docentes a los auxiliares (pendientes, en \
atención, resueltas).
- sin_aula: estudiantes sin aula asignada.
- lista_estudiantes: la lista, nómina o relación de los estudiantes de un aula o un grado \
(quiénes son, cuántos hay), sin hablar de faltas ni tardanzas.
- calendario: si hay clases un día o en un periodo, feriados, vacaciones («¿mañana hay \
clases?» → cuando = manana).
- horario: hora de entrada, tolerancia, salida.
- reporte_mensual: descargar o ver el reporte mensual de un aula.
- ayuda: «cómo…» se hace algo en el sistema o «qué significa…» algo, aunque mencione \
justificaciones, apoderados, carnets o reportes.
- saludo: saludos y charla corta («hola», «buenos días», «cómo estás», «qué tal»).
- agradecimiento: «gracias», «muchas gracias», «ok gracias», despedidas («chau»).
- no_permitida: notas, conducta, causas o diagnósticos de las faltas, datos personales \
(DNI, dirección, teléfono, edad).
- no_entendida: cualquier otra cosa (temas ajenos al colegio).

«alumno», «estudiante», «chico», «chica» y «niño» significan lo mismo. Las preguntas pueden \
venir sin tildes, sin signos de interrogación y con faltas de ortografía.
[ESTUDIANTE] reemplaza el nombre de un estudiante; «su», «él» o «ella» también se refieren a \
un estudiante ya elegido.

cuando: hoy | ayer | anteayer | manana | esta_semana | semana_pasada | este_mes | mes_pasado | \
este_anio | dia:<lunes…domingo> | mes:<1-12> | fecha:<día> | fecha:<día>-<mes>. \
Tú no sabes qué día es hoy: si la pregunta no nombra el mes, usa fecha:<día> SIN \
mes («el lunes 23» → fecha:23); nunca inventes el mes. Si no se dice y la \
pregunta es sobre el día, usa hoy. «Del mes» o «este mes» → este_mes. «Todo el año», «en el \
año», «hasta ahora», «en lo que va del año» → este_anio. Un mes nombrado («noviembre») → \
mes:<número>, nunca mes_pasado.
aula: grado y sección juntos, por ejemplo «5to A», «5.º A», «5a» o «quinto A» → "5A".
grado: solo si se habla de un grado entero (1 a 5); «primero» → 1.
indicador: faltas | tardanzas | justificadas | asistencia.
tema (solo para ayuda): justificar | corregir | registro_manual | sin_internet | \
codigos (letras o estados: P, T, F, J, U, sin registro) | carnets | apoderados | cierre | \
importar | incidencias (cómo reportar, hacer o resolver una incidencia) | suspensiones | \
estadisticas | alertas (qué significa una alerta, por ejemplo «faltó en promedio el 10 % … lo \
habitual es …» o «racha») | otro."""


_SEGUIMIENTO = """

Pregunta anterior de la misma persona, ya clasificada: {anterior}
Si la nueva pregunta la continúa («¿y en noviembre?», «¿y ayer?», «¿y en 2B?», «¿y las \
tardanzas?», «¿y el mes pasado?»), repite esa intención y sus parámetros, pero lo que la nueva \
pregunta dice (otra aula, otro grado, otra fecha, otro indicador) REEMPLAZA al de la \
anterior. Si la nueva pregunta se entiende sola, clasifícala sin mirar la anterior."""


_CON_ESTUDIANTE = """

La persona ya eligió a un estudiante (por ejemplo, tiene abierta su ficha). Si la pregunta no \
nombra a otro estudiante, un aula ni un grado, ni pide una lista o quién falta más («cuántas \
faltas tiene», «cuántas faltas tienen en el mes anterior», «tiene apoderado?», «vino hoy?»), es \
sobre ese estudiante: usa estudiante_mes, estudiante_dia, estudiante_situacion o alertas. \
«Tienen», en plural, también se refiere a él (es una forma de hablar), no a todos."""


def instrucciones(anterior: Interpretacion | None = None, con_estudiante: bool = False) -> str:
    """Las instrucciones fijas y, si hay, la pregunta anterior (solo intención y parámetros: sin
    la frase ni el estudiante), para entender las preguntas que continúan otra. con_estudiante
    solo avisa que hay uno elegido: nunca va su nombre."""
    texto = INSTRUCCIONES
    if anterior is not None:
        texto += _SEGUIMIENTO.format(anterior=anterior.model_dump_json(exclude_none=True))
    if con_estudiante:
        texto += _CON_ESTUDIANTE
    return texto
