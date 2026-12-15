"""Preguntas frecuentes de cada cuenta y recomendadas de su perfil, como botones (RF-ASE-11, 16).

Se arman desde la intención y sus parámetros (no desde la frase guardada): aquí se vuelve a
escribir una pregunta legible, igual para todas las personas de un perfil. Las de un
estudiante salen sin él («Asistencia de un estudiante hoy»).
"""

from typing import Any

from app.modules.assistant.fechas import MESES
from app.modules.assistant.intenciones import Intencion, TemaAyuda
from app.modules.assistant.respuestas import SUGERENCIAS

_CUANDO = {
    "hoy": " hoy",
    "ayer": " ayer",
    "anteayer": " anteayer",
    "manana": " mañana",
    "esta_semana": " esta semana",
    "semana_pasada": " la semana pasada",
    "este_mes": " este mes",
    "mes_pasado": " el mes pasado",
    "este_anio": " en lo que va del año",
}
_AYUDA = {
    TemaAyuda.JUSTIFICAR: "¿Cómo justifico una falta?",
    TemaAyuda.CORREGIR: "¿Cómo corrijo una asistencia?",
    TemaAyuda.REGISTRO_MANUAL: "¿Cómo registro un ingreso a mano?",
    TemaAyuda.SIN_INTERNET: "¿Qué hago si no hay internet?",
    TemaAyuda.CODIGOS: "¿Qué significa cada letra?",
    TemaAyuda.CARNETS: "¿Cómo imprimo los carnets?",
    TemaAyuda.APODERADOS: "¿Cómo apruebo a un apoderado?",
    TemaAyuda.CIERRE: "¿Cómo cierro el día?",
    TemaAyuda.IMPORTAR: "¿Cómo importo una nómina?",
}


def _cuando(valor: object) -> str:
    if not isinstance(valor, str):
        return ""
    if valor in _CUANDO:
        return _CUANDO[valor]
    tipo, _, resto = valor.partition(":")
    if tipo == "dia":
        return f" el {resto.replace('miercoles', 'miércoles').replace('sabado', 'sábado')}"
    if tipo == "mes" and resto.isdigit():
        return f" en {MESES[int(resto) - 1]}"
    if tipo == "fecha":
        # «8-11-2025»: con el año escrito (hallazgo 19).
        dia_mes, _, anio = resto.rpartition("-") if resto.count("-") == 2 else (resto, "", "")
        if not _dia(dia_mes):
            return ""
        return f" el {_dia(dia_mes)}" + (f" de {anio}" if anio.isdigit() else "")
    if tipo == "rango":
        desde, _, hasta = resto.partition(":")
        inicio, fin = _dia_con_anio(desde), _dia_con_anio(hasta)
        if desde.startswith("1-") and hasta.startswith("u-") and inicio and fin:
            return f" de {inicio.split(' de ')[1]} a {fin.split(' de ')[1]}"
        if inicio and hasta == "h":
            return f" del {inicio} hasta hoy"
        if inicio and fin:
            return f" del {inicio} al {fin}"
    return ""


def _dia_con_anio(texto: str) -> str:
    """Como `_dia`, con el año si la punta lo trae: «3-5-2025» → «3 de mayo de 2025»."""
    if texto.count("-") == 2:
        dia_mes, _, anio = texto.rpartition("-")
        return f"{_dia(dia_mes)} de {anio}" if _dia(dia_mes) and anio.isdigit() else ""
    return _dia(texto)


def _dia(texto: str) -> str:
    """«3-5» → «3 de mayo»; «u-11» (último día) → «fin de noviembre»; «3» (solo el día) →
    «día 3». Vacío si no se entiende. Antes salía «el 3/5», que no se lee como una fecha."""
    dia, _, mes = texto.partition("-")
    if not mes:
        return f"día {dia}" if dia.isdigit() else ""
    if not mes.isdigit() or not 1 <= int(mes) <= 12:
        return ""
    if dia == "u":
        return f"fin de {MESES[int(mes) - 1]}"
    return f"{int(dia)} de {MESES[int(mes) - 1]}" if dia.isdigit() else ""


def _donde(parametros: dict[str, Any]) -> str:
    aula = parametros.get("aula")
    if isinstance(aula, str) and len(aula) >= 2:
        return f" en {aula[0]}.º {aula[1:]}"
    grado = parametros.get("grado")
    if isinstance(grado, int):
        return f" en {grado}.º"
    return ""


def frase_de(intencion: str, parametros: dict[str, Any]) -> str | None:
    try:
        tipo = Intencion(intencion)
    except ValueError:
        return None
    c, d = _cuando(parametros.get("cuando")), _donde(parametros)
    plantillas: dict[Intencion, str] = {
        Intencion.FALTAS_CUANTAS: f"¿Cuántos faltaron{c}{d}?",
        Intencion.FALTAS_QUIENES: f"¿Quiénes faltaron{c}{d}?",
        Intencion.TARDANZAS_QUIENES: f"¿Quiénes llegaron tarde{c}{d}?",
        Intencion.SIN_REGISTRO: f"¿Quiénes no han marcado todavía{d}?",
        Intencion.JUSTIFICACIONES: f"¿Qué estudiantes tienen justificación{c}{d}?",
        Intencion.RANKING_FALTAS: f"¿Quiénes faltan más{c}{d}?",
        Intencion.FALTAS_POR_MES: f"¿En qué mes se faltó más{d}?",
        Intencion.ESTADISTICAS: f"Porcentaje de asistencia{d}{c}",
        Intencion.ESTUDIANTE_MES: f"Faltas de un estudiante{c or ' este mes'}",
        Intencion.ESTUDIANTE_DIA: f"Asistencia de un estudiante{c or ' hoy'}",
        Intencion.ESTUDIANTE_SITUACION: "¿Un estudiante está suspendido?",
        Intencion.ESTUDIANTE_FICHA: "Abrir la ficha de un estudiante",
        Intencion.ESTUDIANTE_DIAS: f"¿Qué días faltó un estudiante{c or ' este mes'}?",
        Intencion.ESTUDIANTE_ULTIMA: "¿Cuándo faltó por última vez un estudiante?",
        Intencion.SIN_APODERADO: f"¿Qué estudiantes no tienen apoderado{d}?",
        Intencion.PERMANENCIAS: "¿Quiénes tienen permanencia hoy?",
        Intencion.MESES_ABIERTOS: "¿Qué meses faltan cerrar?",
        Intencion.COMPARAR_PERIODOS: f"¿Se faltó más este mes que el anterior{d}?",
        Intencion.DOCENTES_AULA: f"¿Quién es el tutor{d}?",
        Intencion.ACTIVIDAD_PERSONAL: f"¿Cuánto registró cada auxiliar{c or ' hoy'}?",
        Intencion.ALERTAS: "¿Hay alertas nuevas?",
        Intencion.PATRONES: f"¿Quiénes faltan siempre el mismo día{d}?",
        Intencion.RIESGO: f"¿Quiénes están en riesgo alto{d}?",
        Intencion.SALIDAS_FUERA: "¿Quiénes salieron antes hoy?",
        Intencion.CIERRES_PENDIENTES: "¿Falta cerrar algún día?",
        Intencion.CASOS_REVISION: "¿Hay casos en revisión?",
        Intencion.SOLICITUDES_FAMILIA: "¿Hay solicitudes de apoderados?",
        Intencion.SIN_AULA: "¿Hay estudiantes sin aula?",
        Intencion.CALENDARIO: f"¿Hay clases{c or ' mañana'}?",
        Intencion.HORARIO: "¿A qué hora es la entrada?",
        Intencion.REPORTE_MENSUAL: f"Reporte mensual{d}{c}",
    }
    if tipo is Intencion.AYUDA:
        try:
            return _AYUDA.get(TemaAyuda(str(parametros.get("tema"))))
        except ValueError:
            return None
    return plantillas.get(tipo)


def frecuentes(
    registradas: list[dict[str, Any]],
    del_perfil: list[dict[str, Any]] | None = None,
    cuantas: int = 5,
) -> list[str]:
    """Las de la cuenta primero; después las más comunes de su perfil (RF-ASE-16) y, si aún
    son pocas, las generales."""
    frases: list[str] = []
    for fila in [*registradas, *(del_perfil or [])]:
        frase = frase_de(str(fila.get("intencion")), dict(fila.get("parametros") or {}))
        if frase and frase not in frases:
            frases.append(frase)
    for sugerencia in SUGERENCIAS:
        if len(frases) >= cuantas:
            break
        if sugerencia not in frases:
            frases.append(sugerencia)
    return frases[:cuantas]
