"""Del «cuando» simbólico que entrega el modelo a fechas reales (Base §6.17, RF-ASE-02).

El modelo no calcula fechas: dice «hoy», «dia:jueves» o «mes:11», y aquí se convierten con la
fecha escolar de hoy, que da la base de datos (app.fecha_escolar), nunca el reloj del servidor.
"""

from calendar import monthrange
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta

DIAS = ("lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo")
_DIAS_CON_TILDE = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo")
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


@dataclass(frozen=True)
class Periodo:
    desde: date
    hasta: date
    texto: str
    """Cómo se le dice a la persona qué periodo se usó («hoy, martes 1 de diciembre»)."""

    @property
    def un_dia(self) -> bool:
        return self.desde == self.hasta


class FechaInvalidaError(ValueError):
    """Una fecha que no existe («fecha:31-2»): se le dice a la persona, no se adivina."""


def fecha_larga(dia: date) -> str:
    return f"{_DIAS_CON_TILDE[dia.weekday()]} {dia.day} de {MESES[dia.month - 1]}"


def _dia(dia: date, prefijo: str = "") -> Periodo:
    return Periodo(dia, dia, f"{prefijo}{fecha_larga(dia)}")


def resolver(
    cuando: str | None, hoy: date, *, futuro: bool = False, dia_semana: int | None = None
) -> Periodo:
    """futuro=True para el calendario y el horario: «el lunes» es el próximo, no el pasado.

    dia_semana (0 = lunes) es el día que la persona nombró («el lunes 23»): el modelo no sabe
    qué día es hoy y a veces inventa el mes (el 02-12-2026 devolvió «fecha:23-10»), así que
    manda el día de la semana."""
    if cuando in (None, "hoy"):
        return _dia(hoy, "hoy, ")
    if cuando == "ayer":
        return _dia(hoy - timedelta(days=1), "ayer, ")
    if cuando == "anteayer":
        return _dia(hoy - timedelta(days=2), "anteayer, ")
    if cuando == "manana":
        return _dia(hoy + timedelta(days=1), "mañana, ")
    if cuando == "esta_semana" and futuro:
        lunes = hoy - timedelta(days=hoy.weekday())
        viernes = lunes + timedelta(days=4)
        return Periodo(
            lunes, viernes, f"esta semana (del {fecha_larga(lunes)} al {fecha_larga(viernes)})"
        )
    if cuando == "este_mes" and futuro:
        return _mes(hoy.year, hoy.month, hoy - timedelta(days=hoy.day))  # el mes entero
    if cuando == "esta_semana":
        lunes = hoy - timedelta(days=hoy.weekday())
        return Periodo(
            lunes, hoy, f"esta semana (del {lunes.day} al {hoy.day} de {MESES[hoy.month - 1]})"
        )
    if cuando == "semana_pasada":
        lunes = hoy - timedelta(days=hoy.weekday() + 7)
        viernes = lunes + timedelta(days=4)
        return Periodo(
            lunes, viernes, f"la semana pasada (del {fecha_larga(lunes)} al {fecha_larga(viernes)})"
        )
    if cuando == "este_mes":
        return Periodo(hoy.replace(day=1), hoy, f"{MESES[hoy.month - 1]}, hasta hoy")
    if cuando == "este_anio":
        return Periodo(date(hoy.year, 1, 1), hoy, "en lo que va del año")
    if cuando == "mes_pasado":
        ultimo = hoy.replace(day=1) - timedelta(days=1)
        return _mes(ultimo.year, ultimo.month, hoy)
    tipo, _, valor = (cuando or "").partition(":")
    if tipo == "rango":
        return _rango(valor, hoy, futuro)
    if tipo == "dia":
        objetivo = DIAS.index(valor)
        if futuro:
            dia = hoy + timedelta(days=(objetivo - hoy.weekday()) % 7)
        else:
            dia = hoy - timedelta(days=(hoy.weekday() - objetivo) % 7)
        return _dia(dia, "hoy, " if dia == hoy else "")
    if tipo == "mes":
        mes = int(valor)
        # El año escolar va de marzo a diciembre: un mes posterior a hoy es del año pasado,
        # salvo que se pregunte por el futuro (calendario).
        anio = hoy.year if futuro or mes <= hoy.month else hoy.year - 1
        # Para el calendario, el mes entero: «¿qué feriados hay en diciembre?» (05-12-2026).
        return _mes(anio, mes, hoy - timedelta(days=hoy.day) if futuro else hoy)
    if tipo == "fecha":
        dia_texto, _, mes_texto = valor.partition("-")
        mes_texto, _, anio_texto = mes_texto.partition("-")
        numero = int(dia_texto)
        if anio_texto:
            # Con el año escrito («8/11/2025») se usa ese año, aunque no sea el actual: quien
            # responde decide si está dentro del año escolar (hallazgo 19, 12-12-2026).
            mes = int(mes_texto)
            escrita = date_valida(int(anio_texto), mes, numero)
            if escrita is None:
                raise FechaInvalidaError(
                    f"El {dia_texto} de {MESES[mes - 1]} de {anio_texto} no existe."
                )
            sufijo = "" if escrita.year == hoy.year else f" de {escrita.year}"
            prefijo = "hoy, " if escrita == hoy else ""
            return Periodo(escrita, escrita, f"{prefijo}{fecha_larga(escrita)}{sufijo}")
        if dia_semana is not None:
            # Si el mes del modelo no da ese día de la semana, se busca el que sí lo da.
            pedida = date_valida(hoy.year, int(mes_texto), numero) if mes_texto else None
            if pedida is None or pedida.weekday() != dia_semana:
                elegido = _cercano(numero, hoy, futuro, lambda d: d.weekday() == dia_semana)
                if elegido is not None:
                    return _dia(elegido, "hoy, " if elegido == hoy else "")
        if not mes_texto:
            # Sin mes: el día más cercano con ese número (el pasado, o el próximo si futuro).
            elegido = _cercano(numero, hoy, futuro, lambda d: True)
            if elegido is None:
                raise FechaInvalidaError(f"No hay un día {numero} en los meses cercanos.")
            return _dia(elegido, "hoy, " if elegido == hoy else "")
        mes = int(mes_texto)
        # Sin año, como en «mes:»: un mes posterior a hoy es del año pasado (salvo el calendario).
        anio = hoy.year if futuro or mes <= hoy.month else hoy.year - 1
        try:
            dia = date(anio, mes, numero)
        except ValueError as error:
            raise FechaInvalidaError(f"El {dia_texto} de {MESES[mes - 1]} no existe.") from error
        return _dia(dia, "hoy, " if dia == hoy else "")
    raise FechaInvalidaError("No entendí la fecha.")


def _rango(valor: str, hoy: date, futuro: bool) -> Periodo:
    """«3-5:9-11» → del 3 de mayo al 9 de noviembre; «1-5:u-11» → de mayo a noviembre enteros.
    Como en «mes:», un mes posterior a hoy es del año pasado (salvo el calendario)."""
    puntas = []
    for punta in valor.split(":"):
        if punta == "h":  # «desde el 1 de octubre hasta hoy»
            puntas.append(hoy)
            continue
        dia_texto, _, mes_texto = punta.partition("-")
        mes_texto, _, anio_texto = mes_texto.partition("-")
        mes = int(mes_texto)
        if anio_texto:
            # Con el año escrito («del 03-05-2025 al 09-11-2025») se usa ese año, como en
            # «fecha:»; quien responde avisa si cae fuera del año escolar.
            anio = int(anio_texto)
        else:
            anio = hoy.year if futuro or mes <= hoy.month else hoy.year - 1
        numero = monthrange(anio, mes)[1] if dia_texto == "u" else int(dia_texto)
        dia = date_valida(anio, mes, numero)
        if dia is None:
            de_anio = f" de {anio_texto}" if anio_texto else ""
            raise FechaInvalidaError(f"El {dia_texto} de {MESES[mes - 1]}{de_anio} no existe.")
        puntas.append(dia)
    desde, hasta = puntas
    if desde > hasta:
        raise FechaInvalidaError(
            f"El rango empieza el {fecha_larga(desde)}, después de terminar"
            f" el {fecha_larga(hasta)}."
        )

    def larga(dia: date) -> str:
        # El año solo si no es el actual (como en «fecha:»): «sábado 3 de mayo de 2025».
        return fecha_larga(dia) + ("" if dia.year == hoy.year else f" de {dia.year}")

    if not futuro and hasta >= hoy >= desde:
        return Periodo(desde, hoy, f"del {larga(desde)} hasta hoy")
    if valor.startswith("1-") and "u-" in valor:  # meses enteros: «de mayo a noviembre»
        return Periodo(
            desde, hasta, f"de {MESES[desde.month - 1]} a {MESES[hasta.month - 1]} de {hasta.year}"
        )
    return Periodo(desde, hasta, f"del {larga(desde)} al {larga(hasta)}")


def _mes(anio: int, mes: int, hoy: date) -> Periodo:
    inicio = date(anio, mes, 1)
    fin = date(anio, mes, monthrange(anio, mes)[1])
    if inicio <= hoy <= fin:
        return Periodo(inicio, hoy, f"{MESES[mes - 1]}, hasta hoy")
    return Periodo(inicio, fin, f"{MESES[mes - 1]} de {anio}")


def date_valida(anio: int, mes: int, dia: int) -> date | None:
    try:
        return date(anio, mes, dia)
    except ValueError:
        return None


def _cercano(numero: int, hoy: date, futuro: bool, cumple: Callable[[date], bool]) -> date | None:
    """El día «numero» más cercano a hoy (hacia atrás, o hacia adelante si futuro) que cumple."""
    anio, mes = hoy.year, hoy.month
    for _ in range(13):
        candidato = date_valida(anio, mes, numero)
        en_rango = candidato is not None and ((candidato >= hoy) if futuro else (candidato <= hoy))
        if candidato is not None and en_rango and cumple(candidato):
            return candidato
        mes += 1 if futuro else -1
        if mes == 0:
            anio, mes = anio - 1, 12
        elif mes == 13:
            anio, mes = anio + 1, 1
    return None
