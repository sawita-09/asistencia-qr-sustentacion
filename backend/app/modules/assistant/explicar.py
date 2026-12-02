"""Explicación detallada de una alerta pegada en el asistente (pedido de la responsable,
02-12-2026: «¿qué significa esto?» con el texto de una alerta).

Las explicaciones de las alertas salen de una plantilla fija (app.alerta_explicacion, F14), así
que se reconocen aquí, dentro del sistema, sin enviarlas al modelo ni gastar cupo, y se explican
cifra por cifra en palabras sencillas. No se inventa nada: solo se reordenan los números que ya
trae el texto.
"""

import re
from dataclasses import dataclass
from datetime import date

from app.modules.assistant.filtro import normalizar

_RAYA = "\u2013"  # la raya de «25/11-01/12» en app.alerta_explicacion


def _periodo(p: str) -> str:
    return (
        rf"(?P<{p}d1>\d{{2}})/(?P<{p}m1>\d{{2}})\s*[{_RAYA}-]\s*"
        rf"(?P<{p}d2>\d{{2}})/(?P<{p}m2>\d{{2}})"
    )


_AULA = re.compile(
    r"en (?P<aula>[1-5]\S*\s*[a-z]) falto en promedio el (?P<reciente>\d+(?:[.,]\d+)?) ?% de "
    r"los estudiantes en sus ultimos (?P<dias>\d+) dias cerrados \(" + _periodo("r") + r"\);? lo "
    r"habitual en el aula es (?P<habitual>\d+(?:[.,]\d+)?) ?% \(± (?P<variacion>\d+(?:[.,]\d+)?)"
    r"\) en los (?P<base>\d+) dias anteriores"
)
_ATIPICOS = re.compile(r"dias atipicos: (?P<lista>[^.]+(?:\.\d[^.]*)*)\.?")
_FALTAS = re.compile(
    r"falto (?P<x>\d+) de sus ultimos (?P<n>\d+) dias evaluables \(" + _periodo("r") + r"\)"
)
_TARDANZAS = re.compile(
    r"llego tarde (?P<x>\d+) de los (?P<n>\d+) dias que asistio \(" + _periodo("r") + r"\)"
)
_RACHA = re.compile(
    r"lleva (?P<r>\d+) dias evaluables seguidos con falta sin justificar \((?P<rd1>\d{2})/"
    r"(?P<rm1>\d{2}) a (?P<rd2>\d{2})/(?P<rm2>\d{2})\)"
)
_HABITUAL_PROPIO = re.compile(r"lo habitual en este estudiante es (?P<texto>.+?) \(\d{2}/\d{2}")
_EN_SU_AULA = re.compile(r"en su aula, (?P<texto>.+?\)|ninguna[^.]*|todos[^.]*|sin datos)\.")
_SIN_BASE = re.compile(
    r"todavia no tiene linea base propia \((?P<n>\d+) dias (?:evaluables|asistidos)\): se "
    r"compara con su aula, donde lo habitual es "
    r"(?P<texto>.+?\)|ninguna[^.]*|todos[^.]*|sin datos)\."
)
_AZAR = re.compile(r"pasarian por azar (?P<texto>[^.]+)\.")
_SOLO_AULA = "frente a su propio ritmo no se sale de lo normal; frente a su aula, si"

QUE_HACER = (
    "Qué hacer: revisa la situación (ficha, justificaciones, familia) y marca la alerta como "
    "revisada con una nota, o descártala con un motivo. La alerta no cambia la asistencia, no "
    "es una sanción y la familia no la ve."
)


@dataclass
class Explicacion:
    texto: str
    lineas: list[str]
    aula: str | None = None  # «3A», para el atajo a estadísticas
    desde: date | None = None
    hasta: date | None = None


def _numero(texto: str) -> float:
    return float(texto.replace(",", "."))


def _cifra(valor: float) -> str:
    return f"{valor:.1f}".rstrip("0").rstrip(".")


def _fecha(dia: str, mes: str, hoy: date) -> date | None:
    try:
        fecha = date(hoy.year, int(mes), int(dia))
    except ValueError:
        return None
    # Una alerta de diciembre leída en enero es del año anterior.
    return fecha if fecha <= hoy else fecha.replace(year=hoy.year - 1)


def explicar_alerta(frase: str, hoy: date) -> Explicacion | None:
    """La explicación si la frase trae el texto de una alerta; si no, None (va al modelo)."""
    original = " ".join(frase.split())
    # Se busca sin tildes ni mayúsculas, letra por letra (mismas posiciones), y las cifras y
    # frases se copian del texto original, con sus tildes.
    texto = "".join((normalizar(letra) or " ")[0] for letra in original)
    if (encontrada := _AULA.search(texto)) is not None:
        return _de_aula(encontrada, texto, original, hoy)
    if (encontrada := _RACHA.search(texto)) is not None:
        return _de_racha(encontrada)
    for patron, que in ((_FALTAS, "faltas"), (_TARDANZAS, "tardanzas")):
        if (encontrada := patron.search(texto)) is not None:
            return _de_estudiante(encontrada, texto, original, que)
    return None


def _copia(m: re.Match[str], original: str, grupo: str = "texto") -> str:
    return original[m.start(grupo) : m.end(grupo)]


def _periodo_de(m: re.Match[str]) -> str:
    return f"{m.group('rd1')}/{m.group('rm1')} al {m.group('rd2')}/{m.group('rm2')}"


def _de_aula(m: re.Match[str], texto: str, original: str, hoy: date) -> Explicacion:
    reciente = _numero(m.group("reciente"))
    dias = int(m.group("dias"))
    desde = _fecha(m.group("rd1"), m.group("rm1"), hoy)
    hasta = _fecha(m.group("rd2"), m.group("rm2"), hoy)
    habitual = _numero(m.group("habitual"))
    variacion = _numero(m.group("variacion"))
    base = int(m.group("base"))
    aula = re.sub(r"[^1-5a-z]", "", m.group("aula")).upper()
    nombre = f"{aula[0]}.º {aula[1:]}"
    periodo = _periodo_de(m)
    lineas = [
        f"Lo reciente: del {periodo} (los últimos {dias} días con la asistencia cerrada), "
        f"en {nombre} faltó cada día, en promedio, el {_cifra(reciente)} % de los estudiantes "
        f"(unos {round(reciente)} de cada 100).",
        f"Lo habitual: en los {base} días anteriores, esa aula faltaba en promedio el "
        f"{_cifra(habitual)} % por día.",
        f"El «± {_cifra(variacion)}» es cuánto suele cambiar de un día a otro: un día normal de "
        f"esa aula está más o menos entre {_cifra(max(0.0, habitual - variacion))} % y "
        f"{_cifra(habitual + variacion)} %.",
    ]
    if habitual > 0 and reciente >= 2 * habitual:
        veces = f"{_cifra(reciente / habitual)} veces lo habitual"
        lineas.append(
            f"Por qué es una alerta: {_cifra(reciente)} % es {veces} y se mantuvo varios días, "
            "no fue un solo día malo. Por eso el sistema la abrió (y con nivel Alta)."
        )
    else:
        lineas.append(
            f"Por qué es una alerta: {_cifra(reciente)} % está claramente por encima de lo "
            "habitual y se mantuvo varios días, no fue un solo día malo."
        )
    if (atipicos := _ATIPICOS.search(texto)) is not None:
        lista = _copia(atipicos, original, "lista").strip()
        lineas.append(
            f"Días atípicos ({lista}): días en que faltó una gran parte "
            "del aula a la vez. Conviene ver si hubo una causa común (una actividad, el clima, "
            "un paro) antes de pensar en estudiantes en particular."
        )
    lineas.append(
        "Qué hacer: revisa la relación diaria de esos días (quiénes faltaron y si fue el mismo "
        "grupo) y marca la alerta como revisada con una nota, o descártala con un motivo. La "
        "alerta no cambia la asistencia y la familia no la ve."
    )
    return Explicacion(
        texto=f"Es una alerta de «Caída del aula»: {nombre} está faltando más que de costumbre.",
        lineas=lineas,
        aula=aula,
        desde=desde,
        hasta=hasta,
    )


def _de_racha(m: re.Match[str]) -> Explicacion:
    racha = int(m.group("r"))
    periodo = _periodo_de(m)
    return Explicacion(
        texto="Es una alerta de «Racha de faltas».",
        lineas=[
            f"El estudiante faltó {racha} días de clase seguidos (del {periodo}) y ninguno está "
            "justificado.",
            "Solo cuentan los días lectivos con el día cerrado y sin suspensión; los feriados y "
            "los días en que faltó gran parte del aula no cortan ni suman a la racha.",
            "Por qué es una alerta: varios días seguidos sin venir ni avisar es una señal para "
            "averiguar qué pasa (llamar a la familia o ver si hay una justificación pendiente).",
            QUE_HACER,
        ],
    )


def _de_estudiante(m: re.Match[str], texto: str, original: str, que: str) -> Explicacion:
    x, n = int(m.group("x")), int(m.group("n"))
    periodo = _periodo_de(m)
    unidad = "faltas" if que == "faltas" else "tardanzas"
    if que == "faltas":
        lineas = [
            f"Lo reciente: faltó {x} de sus últimos {n} días evaluables (del {periodo}). "
            "«Evaluables» son los días de clase con el día cerrado, sin suspensión y sin "
            "justificación."
        ]
    else:
        lineas = [
            f"Lo reciente: de los {n} días que vino (del {periodo}), llegó tarde {x}. Las "
            "tardanzas se cuentan sobre los días que asistió, no sobre todos los días."
        ]
    if (propio := _HABITUAL_PROPIO.search(texto)) is not None:
        lineas.append(
            f"Lo habitual en él o ella, antes de ese periodo: {_copia(propio, original)}."
        )
        if (aula := _EN_SU_AULA.search(texto)) is not None:
            lineas.append(f"Lo habitual en su aula: {_copia(aula, original)}.")
    elif (sin_base := _SIN_BASE.search(texto)) is not None:
        lineas.append(
            f"Todavía tiene pocos días registrados ({sin_base.group('n')}) para compararlo "
            f"consigo mismo, así que se compara con su aula, donde lo habitual es "
            f"{_copia(sin_base, original)}."
        )
    if (azar := _AZAR.search(texto)) is not None:
        veces = _copia(azar, original)
        lineas.append(
            f"«Pasarían por azar {veces}» quiere decir: si siguiera con su ritmo de "
            f"siempre, tener {x} {unidad} o más en {n} días pasaría solo por casualidad "
            f"{veces.replace('alrededor de ', 'más o menos ')}. Mientras más grande "
            "ese número, menos probable es que sea casualidad. Es una señal para revisar, no una "
            "prueba de que algo malo pase."
        )
    if _SOLO_AULA in texto:
        lineas.append(
            f"Para este estudiante, tener esas {unidad} es lo normal; pero son bastantes más que "
            "las de sus compañeros de aula. Por eso igual se avisa."
        )
    lineas.append(QUE_HACER)
    tipo = "Más faltas de lo habitual" if que == "faltas" else "Más tardanzas de lo habitual"
    return Explicacion(texto=f"Es una alerta de «{tipo}».", lineas=lineas)
