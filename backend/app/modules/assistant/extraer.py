"""Reglas que leen los parámetros de la pregunta sin el modelo (F17, modelo propio).

El clasificador entrenado solo decide la intención; la fecha («cuando»), el aula, el grado, el
indicador y el tema de ayuda se leen aquí con reglas, porque un modelo de lenguaje se equivocaba
sobre todo con las fechas (pausa del 02-12-2026). Todo trabaja sobre el texto ya filtrado (sin
nombres) y normalizado: minúsculas y sin tildes.
"""

import re
import unicodedata
from dataclasses import dataclass

from app.modules.assistant.intenciones import Indicador, TemaAyuda

DIAS = ("lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo")
MESES = (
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
_MES_ABREV = {"set": 9, "sept": 9, "setiembre": 9, "oct": 10, "nov": 11, "dic": 12}

GRADOS_PALABRA = {
    "primero": 1,
    "primer": 1,
    "segundo": 2,
    "tercero": 3,
    "tercer": 3,
    "cuarto": 4,
    "quinto": 5,
}
# «5to», «5.º», «5°», «5 to», «5ro»… (sufijo ordinal opcional).
_ORDINAL = r"(?:\s*(?:ro|do|er|to|vo|o|°|º|\.º|\.o)\.?)?"
_NUM_GRADO = r"([1-5])" + _ORDINAL
_PAL_GRADO = r"(" + "|".join(GRADOS_PALABRA) + r")"
_SECCION = r"[\"'\-]?\s*([a-h])[\"']?"
_GRADO_INTERMEDIO = r"(?:\s*(?:grado|ano|año))?\s*(?:seccion|secc?\.?|salon)?\s*"
_AULA = re.compile(
    r"(?<![\w/])(?:" + _NUM_GRADO + r"|" + _PAL_GRADO + r")" + _GRADO_INTERMEDIO + _SECCION + r"\b"
)
# Grado entero: «quinto», «de 3ro», «3er grado», «grado 2», «2do año».
_GRADO = re.compile(
    r"\b(?:"
    + _PAL_GRADO
    + r"|([1-5])(?:ro|do|er|to|vo|°|º)(?:\s*(?:grado|ano))?"
    + r"|([1-5])\s*(?:grado|ano)\b"
    + r"|grado\s*([1-5])"
    + r")\b"
)
_GRADO_SOLO_NUMERO = re.compile(
    r"\b(?:alumnos|alumnas|estudiantes|chicos|chicas|ninos|niños|los|las)\s+de\s+([1-5])\b"
    r"(?!\s*(?:de\b|/|-|:|%|[a-h]\b))"
)
_RANGO_GRADOS = re.compile(r"\b(?:de\s+)?" + _PAL_GRADO + r"\s+a\s+" + _PAL_GRADO + r"\b")


def normalizar(texto: str) -> str:
    """Minúsculas, sin tildes (la ñ se conserva), espacios simples."""
    texto = texto.lower().replace("ñ", "\0")
    texto = "".join(
        c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn"
    )
    texto = texto.replace("\0", "ñ")
    return re.sub(r"\s+", " ", texto).strip()


@dataclass(frozen=True)
class Parametros:
    cuando: str | None = None
    aula: str | None = None
    grado: int | None = None
    indicador: Indicador | None = None
    tema: TemaAyuda | None = None


# ---------------------------------------------------------------- aula y grado


def aula_y_grado(texto: str) -> tuple[str | None, int | None]:
    """(aula «5A», grado 5): con aula no se da el grado; «de primero a quinto» no es un aula."""
    sin_rango = _RANGO_GRADOS.sub(" ", texto)
    for coincide in _AULA.finditer(sin_rango):
        numero, palabra, seccion = coincide.groups()
        if _no_es_seccion(seccion, sin_rango, coincide):
            continue
        grado = int(numero) if numero else GRADOS_PALABRA[palabra]
        return f"{grado}{seccion.upper()}", None
    solo_numero = _GRADO_SOLO_NUMERO.search(sin_rango)
    if solo_numero:
        return None, int(solo_numero.group(1))
    con_grado = _GRADO.search(sin_rango)
    if con_grado:
        palabra, n1, n2, n3 = con_grado.groups()
        if palabra:
            # «primero» también es «lo primero», «el primer día»: solo cuenta junto a un contexto
            # escolar o como complemento («de primero», «en quinto», «los de tercero»).
            if not re.search(
                r"\b(?:de|d|en|del|dl|los|las|grado|ano|año|para|a|y|todo|toda|tiene|tienen)\s+"
                + palabra
                + r"\b",
                sin_rango,
            ) and not re.search(palabra + r"\s+(?:grado|ano|año)\b", sin_rango):
                return None, None
            return None, GRADOS_PALABRA[palabra]
        return None, int(n1 or n2 or n3)
    return None, None


def _no_es_seccion(seccion: str, texto: str, coincide: re.Match[str]) -> bool:
    """La «a» de «5 a 6» es preposición; la «d» de «3 d noviembre» es «de»: no son secciones."""
    if seccion == "a":
        return _es_preposicion(texto, coincide)
    despues = texto[coincide.end() :].lstrip()
    return seccion == "d" and bool(re.match(r"^(?:" + "|".join(MESES) + r"|set)\b", despues))


def _es_preposicion(texto: str, coincide: re.Match[str]) -> bool:
    """«5 a 6», «de 3 a la», «1 a 5»: la «a» es una preposición, no la sección. Y «3 d
    noviembre» (con «d» por «de») es una fecha, no el aula 3.º D."""
    despues = texto[coincide.end() :].lstrip()
    if re.match(r"^(?:" + "|".join(MESES) + r"|set|setiembre)\b", despues):
        return True
    if re.match(r"^[0-9]", despues):
        return True
    # «1A el 4 de diciembre», «5to A la semana pasada»: pegada al número o con ordinal, la «a» es
    # la sección aunque siga un artículo (10-12-2026). Solo «5 a la…», «de 3 a los…» es preposición.
    pegada = (
        re.fullmatch(r"[1-5](?:\s*(?:ro|do|er|to|vo|o|°|º|\.º|\.o)\.?\s*)?a", coincide.group(0))
        is not None
        and re.fullmatch(r"[1-5]\s+a", coincide.group(0)) is None
    )
    if not pegada and re.match(r"^(?:la\b|las\b|los\b|el\b|un\b|una\b|que\b|ver\b)", despues):
        return True
    return bool(re.match(r"^(?:" + "|".join(GRADOS_PALABRA) + r")\b", despues))


# ---------------------------------------------------------------- cuando


def _mes_de(palabra: str) -> int | None:
    if palabra in MESES:
        return MESES.index(palabra) + 1
    return _MES_ABREV.get(palabra)


_FECHA_NUMERICA = re.compile(
    r"\b([0-3]?\d)\s*([/\-])\s*(1[0-2]|0?[1-9])(?:\s*\2\s*(\d{4}|\d{2}))?\b(?![/\-.]?\d)"
)
# Con puntos: «08.11.2026» o «8.11» (8 de noviembre; antes daba el 8 del mes en curso). No es
# fecha un decimal de porcentaje («10.5 %», «± 4.3»).
_FECHA_PUNTOS = re.compile(
    r"(?<![\d.±])(?<!± )(?<!las )([0-3]?\d)\.(1[0-2]|0?[1-9])(?:\.(\d{4}|\d{2}))?(?!\d|\.\d|\s*%)"
)
# Año primero: «2026-11-08», «2026/11/08» (antes «2026/11/08» daba el 11 de agosto).
_FECHA_ISO = re.compile(r"(?<![\d.\-/])(\d{4})([/\-.])(1[0-2]|0?[1-9])\2([0-3]?\d)(?![\d])")


def _anio(texto: str | None) -> int | None:
    """El año escrito: «2025» o «25» (= 2025)."""
    if not texto:
        return None
    return int(texto) if len(texto) == 4 else 2000 + int(texto)


def _fecha_simbolica(dia: int, mes: int, anio: int | None) -> str | None:
    if not 1 <= dia <= 31:
        return None
    return f"fecha:{dia}-{mes}" + (f"-{anio}" if anio else "")


_FECHA_CON_MES = re.compile(
    r"\b([0-3]?\d)\s+(?:de\s+|d\s+|del\s+)?(" + "|".join(list(MESES) + list(_MES_ABREV)) + r")\b"
)
_DIA_NUMERO = re.compile(
    # «el 23», «el lunes 23» y también «jueves 3» sin artículo.
    r"(?:\b(?:el|dia|del|este|al)\s+(?:(?:" + "|".join(DIAS) + r")\s+)?"
    r"|\b(?:"
    + "|".join(DIAS)
    + r")\s+)"
    + r"([0-3]?\d)\b"
    # No es un día si sigue una sección, un ordinal, un porcentaje o una hora.
    + r"(?!\s*(?:[a-h]\b|ro|do|er|to|vo|°|º|grado|ano|%|por"
    + r"|de\s+la\s+(?:manana|tarde)|am|pm|h\b|horas|:))"
)


# Palabras de fecha que se corrigen si vienen con un error de tipeo («anteiror», «noviebre»).
_PALABRAS_FECHA = frozenset(
    {
        "anterior",
        "pasado",
        "pasada",
        "semana",
        "manana",
        "ultimo",
        "ultima",
        "ahorita",
        *DIAS,
        *(m for m in MESES if len(m) >= 5),
    }
)
# Palabras reales a un error de distancia de una de fecha: no se tocan.
_NO_CORREGIR = frozenset(
    {
        "partes",
        "vienes",
        "manzana",
        "pesado",
        "pesada",
        "lunas",
        "abierto",
        # «marcó su entrada» no es marzo; «junto» no es junio; «abrir» no es abril.
        "marco",
        "marca",
        "marcos",
        "junto",
        "juntos",
        "abrir",
        "abril",
        "mayor",
        "julia",
        "jueces",
        "martes",
        "semanal",
    }
)
# «ayer» es corta: solo sus errores frecuentes, para no confundirla con otras palabras.
_AYER_MAL_ESCRITO = frozenset({"ayes", "ayr", "ayet", "aller", "ahyer", "ayerr", "ayre", "aeyr"})


def _a_un_error(a: str, b: str) -> bool:
    """Si a y b difieren en una letra: cambiada, sobrante, faltante o dos vecinas invertidas."""
    if a == b or abs(len(a) - len(b)) > 1:
        return False
    if len(a) == len(b):
        distintas = [i for i in range(len(a)) if a[i] != b[i]]
        if len(distintas) == 1:
            return True
        i = distintas[0]
        return (
            len(distintas) == 2 and distintas[1] == i + 1 and a[i] == b[i + 1] and a[i + 1] == b[i]
        )
    corta, larga = (a, b) if len(a) < len(b) else (b, a)
    return any(larga[:i] + larga[i + 1 :] == corta for i in range(len(larga)))


def corregir_fechas(texto: str) -> str:
    """Corrige los errores de tipeo de las palabras de fecha antes de leerlas."""

    def corregir(palabra: str) -> str:
        if palabra in _AYER_MAL_ESCRITO:
            return "ayer"
        if len(palabra) < 5 or palabra in _PALABRAS_FECHA or palabra in _NO_CORREGIR:
            return palabra
        for correcta in _PALABRAS_FECHA:
            if _a_un_error(palabra, correcta):
                return correcta
        return palabra

    return re.sub(r"[a-zñ]+", lambda m: corregir(m.group(0)), texto)


_MES_PALABRA = r"(" + "|".join(list(MESES) + list(_MES_ABREV)) + r")"
# Una fecha dentro de un rango: «03-05», «3/5», «3 de mayo», «3 mayo» o solo «3» (toma el mes
# de la otra punta: «del 3 al 9 de noviembre»), con el año si se escribe («03-05-2025»,
# «3 de mayo de 2025»; antes se leía y se descartaba). Grupos: día, mes, año | día, mes, año |
# día.
_PUNTA = (
    r"(?:el\s+|dia\s+|el\s+dia\s+)?"
    r"(?:([0-3]?\d)\s*[/\-]\s*(1[0-2]|0?[1-9])(?:\s*[/\-]\s*(\d{4}|\d{2})(?!\d))?"
    r"|([0-3]?\d)\s+(?:de\s+|d\s+|del\s+)?" + _MES_PALABRA + r"\b(?:\s+(?:de\s+|del\s+)?(\d{4})\b)?"
    r"|([0-3]?\d)\b(?!\s*(?:[/\-:%]|[a-h]\b|ro\b|do\b|er\b|to\b|grado|ano)))"
)
_GRUPOS_PUNTA = 7
_RANGO_FECHAS = re.compile(
    r"\b(?:desde|del|de|entre)\s+" + _PUNTA + r"\s*(?:hasta|al|a|y)\s+" + _PUNTA
)
_HASTA_HOY = r"\s*(?:hasta|al|a)\s+(?:el dia de |la fecha de )?(?:hoy|ahora|ahorita|la fecha)\b"
# «desde el 1 de octubre hasta hoy», «desde octubre hasta ahora».
_DESDE_HASTA_HOY = re.compile(
    r"\b(?:desde|del|de)\s+(?:"
    + _PUNTA
    + r"|(?:el\s+mes\s+de\s+|inicios?\s+de\s+)?"
    + _MES_PALABRA
    + r")"
    + _HASTA_HOY
)
# «de mayo a noviembre», «desde marzo hasta octubre», «entre septiembre y noviembre». Sin «y»
# salvo con «entre»: «octubre y noviembre» suele ser una comparación de dos meses.
_RANGO_MESES = re.compile(
    r"\b(?:(?:desde|de|del)\s+(?:el\s+mes\s+de\s+|inicios?\s+de\s+)?"
    + _MES_PALABRA
    + r"\s+(?:hasta|al|a)\s+(?:el\s+mes\s+de\s+|fin(?:es)?\s+de\s+)?"
    + _MES_PALABRA
    + r"|entre\s+"
    + _MES_PALABRA
    + r"\s+y\s+"
    + _MES_PALABRA
    + r")\b"
)


def _punta(grupos: tuple[str | None, ...]) -> tuple[int, int | None, int | None] | None:
    """(día, mes o None, año o None) de una punta del rango."""
    d1, m1, a1, d2, m2, a2, d3 = grupos
    if d1 and m1:
        return int(d1), int(m1), _anio(a1)
    if d2 and m2:
        return int(d2), _mes_de(m2), _anio(a2)
    if d3:
        return int(d3), None, None
    return None


def _punta_texto(dia: int, mes: int, anio: int | None) -> str:
    return f"{dia}-{mes}" + (f"-{anio}" if anio else "")


def rango(texto: str) -> str | None:
    """«desde el 03-05 hasta el 09-11» → «rango:3-5:9-11»; con año, «del 03-05-2025 al
    09-11-2025» → «rango:3-5-2025:9-11-2025»; «de mayo a noviembre» → «rango:1-5:u-11» (u =
    último día del mes). None si la frase no da un rango."""
    hasta_hoy = _DESDE_HASTA_HOY.search(texto)
    if hasta_hoy:
        grupos = hasta_hoy.groups()
        punta = _punta(grupos[:_GRUPOS_PUNTA])
        if punta is not None:
            dia, mes_punta, anio = punta
            if mes_punta is not None and 1 <= dia <= 31:
                return f"rango:{_punta_texto(dia, mes_punta, anio)}:h"
        if grupos[_GRUPOS_PUNTA] and (mes := _mes_de(grupos[_GRUPOS_PUNTA])):
            return f"rango:1-{mes}:h"
    meses = _RANGO_MESES.search(texto)
    if meses:
        nombres = [g for g in meses.groups() if g]
        inicio, fin = _mes_de(nombres[0]), _mes_de(nombres[1])
        if inicio and fin:
            return f"rango:1-{inicio}:u-{fin}"
    coincide = _RANGO_FECHAS.search(texto)
    if not coincide:
        return None
    grupos = coincide.groups()
    desde, hasta = _punta(grupos[:_GRUPOS_PUNTA]), _punta(grupos[_GRUPOS_PUNTA:])
    if desde is None or hasta is None:
        return None
    (dia_desde, mes_desde, anio_desde), (dia_hasta, mes_hasta, anio_hasta) = desde, hasta
    if mes_desde is None and mes_hasta is None:
        return None  # «del 3 al 9» sin mes: no se adivina
    mes_desde = mes_desde or mes_hasta
    mes_hasta = mes_hasta or mes_desde
    if mes_desde is None or mes_hasta is None:
        return None
    if not (1 <= dia_desde <= 31 and 1 <= dia_hasta <= 31):
        return None
    # Con el año en una sola punta («del 3 de mayo al 9 de noviembre de 2025») vale para las
    # dos; si así el inicio quedara después del fin, el inicio es del año anterior.
    if anio_desde is None and anio_hasta is not None:
        anio_desde = anio_hasta - ((mes_desde, dia_desde) > (mes_hasta, dia_hasta))
    elif anio_hasta is None and anio_desde is not None:
        anio_hasta = anio_desde + ((mes_desde, dia_desde) > (mes_hasta, dia_hasta))
    return (
        f"rango:{_punta_texto(dia_desde, mes_desde, anio_desde)}"
        f":{_punta_texto(dia_hasta, mes_hasta, anio_hasta)}"
    )


def cuando(texto: str) -> str | None:
    """El periodo simbólico que entiende fechas.resolver(): nunca una fecha calculada aquí."""
    t = corregir_fechas(texto)
    entre = rango(t)
    if entre is not None:
        return entre
    iso = _FECHA_ISO.search(t)
    if iso and (
        simbolica := _fecha_simbolica(int(iso.group(4)), int(iso.group(3)), _anio(iso.group(1)))
    ):
        return simbolica
    coincide = _FECHA_NUMERICA.search(t)
    if coincide and not re.search(r"\d\s*:\s*\d", coincide.group(0)):
        simbolica = _fecha_simbolica(
            int(coincide.group(1)), int(coincide.group(3)), _anio(coincide.group(4))
        )
        if simbolica:
            return simbolica
    puntos = _FECHA_PUNTOS.search(t)
    if puntos and (
        simbolica := _fecha_simbolica(
            int(puntos.group(1)), int(puntos.group(2)), _anio(puntos.group(3))
        )
    ):
        return simbolica
    con_mes = _FECHA_CON_MES.search(t)
    if con_mes:
        numero, nombrado = int(con_mes.group(1)), _mes_de(con_mes.group(2))
        if 1 <= numero <= 31 and nombrado:
            return f"fecha:{numero}-{nombrado}"
    solo_dia = _DIA_NUMERO.search(t)
    if solo_dia and 1 <= int(solo_dia.group(1)) <= 31:
        return f"fecha:{int(solo_dia.group(1))}"
    for nombre in DIAS:
        if re.search(r"\b" + nombre + r"\b", t):
            return f"dia:{nombre}"
    if re.search(r"\b(?:semana pasada|semana anterior|ultima semana|semana que paso)\b", t):
        return "semana_pasada"
    if re.search(r"\b(?:esta semana|en la semana|semana actual|de la semana)\b", t):
        return "esta_semana"
    relativo = re.search(
        r"\bmes (antes de|anterior a|previo a|despues de|siguiente a|posterior a)"
        r"(?: (?:el|la))?(?: mes de)? ([a-zñ]+)",
        t,
    )
    if relativo and (base := _mes_de(relativo.group(2))):
        paso = -1 if relativo.group(1) in ("antes de", "anterior a", "previo a") else 1
        return f"mes:{(base - 1 + paso) % 12 + 1}"
    if re.search(
        r"\b(?:mes pasado|mes anterior|ultimo mes|mes que paso|anterior mes|pasado mes)\b", t
    ):
        return "mes_pasado"
    for palabra in re.findall(r"[a-zñ]+", t):
        de_palabra = _mes_de(palabra)
        if de_palabra and palabra not in ("set",):
            return f"mes:{de_palabra}"
    if re.search(
        r"\b(?:este ano|este año|todo el ano|todo el año|en el ano|en el año|del ano|del año"
        r"|durante el ano|durante el año|del presente ano|del presente año"
        r"|hasta ahora|hasta hoy|lo que va del|en total|ano escolar|año escolar"
        r"|anual)\b",
        t,
    ):
        return "este_anio"
    if re.search(r"\b(?:este mes|del mes|en el mes|mes actual|en lo que va del mes|mensual)\b", t):
        return "este_mes"
    if re.search(r"\b(?:anteayer|antes de ayer|antier|antiayer)\b", t):
        return "anteayer"
    if re.search(r"\bayer\b", t):
        return "ayer"
    if re.search(r"\b(?:pasado manana|pasado mañana)\b", t):
        return None
    # «mañana» es el día siguiente, salvo «en la mañana», «esta mañana», «de la mañana».
    if re.search(r"\b(?:manana|mañana)\b", t) and not re.search(
        r"\b(?:la|esta|en la|de la|por la|toda la)\s+(?:manana|mañana)\b", t
    ):
        return "manana"
    if re.search(
        r"\b(?:ho+y+|oy+|hoi|ahora|ahorita|en este momento|actualmente|esta manana|esta mañana)\b",
        t,
    ):
        return "hoy"
    return None


def dia_semana(texto: str) -> int | None:
    """El día de la semana nombrado (0 = lunes), para fechas.resolver(dia_semana=…)."""
    for indice, dia in enumerate(DIAS):
        if re.search(r"\b" + dia + r"\b", texto):
            return indice
    return None


# ---------------------------------------------------------------- indicador y tema


def indicador(texto: str) -> Indicador | None:
    # «tarde», «tardanzas», «tardón»; no «buenas tardes».
    if re.search(
        r"\b(?:tarde\b|tardan\w*|tardn\w*|tadan\w*|tardon\w*|retras\w*|impuntual\w*)", texto
    ):
        return Indicador.TARDANZAS
    if re.search(r"\bjustific\w*", texto):
        return Indicador.JUSTIFICADAS
    if re.search(r"\b(?:falt\w*|inasist\w*|ausen\w*|no (?:vino|viene|asist\w*))", texto):
        return Indicador.FALTAS
    if re.search(r"\b(?:asist\w*|porcentaje|vino|viene|presente\w*)", texto):
        return Indicador.ASISTENCIA
    return None


_TEMAS: tuple[tuple[str, TemaAyuda], ...] = (
    (r"internet|sin conexion|sin red|offline|se cae la red|wifi", TemaAyuda.SIN_INTERNET),
    (
        r"significa (?:la |el )?(?:letra )?[ptfju]\b|letras?\b|codigos?|estados?\b"
        r"|que es (?:la )?[ptfju]\b|sin registro",
        TemaAyuda.CODIGOS,
    ),
    (r"alerta|racha|lo habitual|en promedio", TemaAyuda.ALERTAS),
    (r"incid|indicenc|incien", TemaAyuda.INCIDENCIAS),
    (r"suspen", TemaAyuda.SUSPENSIONES),
    (r"apoderad|padres|papas|familia|vincul", TemaAyuda.APODERADOS),
    (r"carnet|qr\b|credencial", TemaAyuda.CARNETS),
    (r"justific", TemaAyuda.JUSTIFICAR),
    (
        r"corrij|corig|corrig|correg|editar|modific"
        r"|cambiar (?:una|la|un) (?:asistencia|marca|registro)|me equivoque|error",
        TemaAyuda.CORREGIR,
    ),
    (
        r"manual|a mano|sin (?:el )?escaner|sin carnet|registrar (?:a mano|manualmente)",
        TemaAyuda.REGISTRO_MANUAL,
    ),
    (r"cierr|cerrar|cierre", TemaAyuda.CIERRE),
    (r"import|nomina|siagie|pdf|subir (?:la )?lista|cargar (?:la )?lista", TemaAyuda.IMPORTAR),
    (r"estadistic|porcentaje|grafic", TemaAyuda.ESTADISTICAS),
)


def tema(texto: str) -> TemaAyuda:
    for patron, valor in _TEMAS:
        if re.search(patron, texto):
            return valor
    return TemaAyuda.OTRO


def parametros(texto_normalizado: str) -> Parametros:
    aula, grado = aula_y_grado(texto_normalizado)
    return Parametros(
        cuando=cuando(tapar_aula_y_grado(texto_normalizado)),
        aula=aula,
        grado=grado,
        indicador=indicador(texto_normalizado),
        tema=tema(texto_normalizado),
    )


def tapar_aula_y_grado(texto_normalizado: str) -> str:
    """Para el clasificador, el aula concreta no importa: «5to A» y «2B» pasan a «xaula» y el
    grado a «xgrado», así aprende la forma de la pregunta y no el aula de los ejemplos."""
    t = _RANGO_GRADOS.sub(" xgrado a xgrado ", texto_normalizado)

    def _aula(coincide: re.Match[str]) -> str:
        if _no_es_seccion(coincide.groups()[2], t, coincide):
            return coincide.group(0)
        return " xaula "

    t = _AULA.sub(_aula, t)
    t = _GRADO.sub(" xgrado ", t)
    return re.sub(r"\s+", " ", t).strip()
