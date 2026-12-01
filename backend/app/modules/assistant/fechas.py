"""Del «cuando» simbólico que entrega el modelo a fechas reales (Base §6.17, RF-ASE-02).

El modelo no calcula fechas: dice «hoy», «dia:jueves» o «mes:11», y aquí se convierten con la
fecha escolar de hoy, que da la base de datos (app.fecha_escolar), nunca el reloj del servidor.
"""

from calendar import monthrange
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


def resolver(cuando: str | None, hoy: date, *, futuro: bool = False) -> Periodo:
    """futuro=True para el calendario y el horario: «el lunes» es el próximo, no el pasado."""
    if cuando in (None, "hoy"):
        return _dia(hoy, "hoy, ")
    if cuando == "ayer":
        return _dia(hoy - timedelta(days=1), "ayer, ")
    if cuando == "manana":
        return _dia(hoy + timedelta(days=1), "mañana, ")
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
        return _mes(anio, mes, hoy)
    if tipo == "fecha":
        dia_texto, _, mes_texto = valor.partition("-")
        mes = int(mes_texto) if mes_texto else hoy.month
        try:
            dia = date(hoy.year, mes, int(dia_texto))
        except ValueError as error:
            raise FechaInvalidaError(f"El {dia_texto} de {MESES[mes - 1]} no existe.") from error
        return _dia(dia, "hoy, " if dia == hoy else "")
    raise FechaInvalidaError("No entendí la fecha.")


def _mes(anio: int, mes: int, hoy: date) -> Periodo:
    inicio = date(anio, mes, 1)
    fin = date(anio, mes, monthrange(anio, mes)[1])
    if inicio <= hoy <= fin:
        return Periodo(inicio, hoy, f"{MESES[mes - 1]}, hasta hoy")
    return Periodo(inicio, fin, f"{MESES[mes - 1]} de {anio}")
