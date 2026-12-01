"""Intenciones del asistente de consultas (Base §6.17, ADR-18, N-231).

El modelo de lenguaje solo clasifica la frase (ya filtrada: sin nombres ni documentos) en una
de estas intenciones y extrae sus parámetros. Nunca ve datos. Lo que devuelve se valida aquí;
lo que no valide se trata como «no entendí».
"""

import re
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
    ESTADISTICAS = "estadisticas"
    ESTUDIANTE_MES = "estudiante_mes"
    ESTUDIANTE_DIA = "estudiante_dia"
    ESTUDIANTE_SITUACION = "estudiante_situacion"
    ALERTAS = "alertas"
    SALIDAS_FUERA = "salidas_fuera"
    CIERRES_PENDIENTES = "cierres_pendientes"
    CASOS_REVISION = "casos_revision"
    SOLICITUDES_FAMILIA = "solicitudes_familia"
    SIN_AULA = "sin_aula"
    CALENDARIO = "calendario"
    HORARIO = "horario"
    REPORTE_MENSUAL = "reporte_mensual"
    AYUDA = "ayuda"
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
    OTRO = "otro"


# «cuando» es simbólico; el backend lo convierte en fechas con app.fecha_escolar(): así el
# modelo no calcula fechas (se equivoca) ni necesita saber qué día es.
_CUANDO = re.compile(
    r"^(hoy|ayer|manana|esta_semana|semana_pasada|este_mes|mes_pasado"
    r"|dia:(lunes|martes|miercoles|jueves|viernes|sabado|domingo)"
    r"|mes:(1[0-2]|[1-9])"
    r"|fecha:([1-9]|[12][0-9]|3[01])(-(1[0-2]|[1-9]))?)$"
)
# «5A», «5 A», «5to A», «5.º A», «5° a» → "5A".
_AULA = re.compile(r"^([1-5])[^A-Z0-9]*(?:RO|DO|ER|TO|VO|NO)?[^A-Z0-9]*([A-Z])$")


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
    def _nulos_escritos(cls, datos: object) -> object:
        # Algunos modelos escriben "null" o "" en lugar de null: es lo mismo.
        if isinstance(datos, dict):
            return {
                clave: None
                if isinstance(valor, str) and valor.strip().lower() in ("", "null")
                else valor
                for clave, valor in datos.items()
            }
        return datos

    @field_validator("cuando")
    @classmethod
    def _cuando(cls, valor: str | None) -> str | None:
        if valor is None:
            return None
        valor = re.sub(r"\s*:\s*", ":", valor.strip().lower())
        valor = valor.translate(str.maketrans("áéíóúñ", "aeioun"))
        if not _CUANDO.match(valor):
            raise ValueError("cuando con formato desconocido")
        return valor

    @field_validator("aula")
    @classmethod
    def _aula(cls, valor: str | None) -> str | None:
        if valor is None:
            return None
        coincide = _AULA.match(re.sub(r"\s", "", valor.upper()))
        if not coincide:
            raise ValueError("aula con formato desconocido")
        return coincide.group(1) + coincide.group(2)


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
- ranking_faltas: quién o quiénes faltan más.
- estadisticas: porcentajes y comparaciones entre aulas o grados en un periodo.
- estudiante_mes: faltas, tardanzas, justificaciones o porcentaje de UN estudiante en un mes.
- estudiante_dia: si UN estudiante vino, a qué hora llegó, si marcó, si está en el colegio, o \
justificar/corregir un día suyo.
- estudiante_situacion: si UN estudiante está suspendido o si su carnet está activo.
- alertas: alertas de asistencia (de todos o de un estudiante).
- salidas_fuera: quiénes salieron antes o están fuera del colegio ahora.
- cierres_pendientes: si falta cerrar algún día o algún mes.
- casos_revision: casos en revisión.
- solicitudes_familia: solicitudes de padres o apoderados por aprobar.
- sin_aula: estudiantes sin aula asignada.
- calendario: si hay clases, feriados, vacaciones.
- horario: hora de entrada, tolerancia, salida.
- reporte_mensual: descargar o ver el reporte mensual de un aula.
- ayuda: «cómo…» se hace algo en el sistema o «qué significa…» algo, aunque mencione \
justificaciones, apoderados, carnets o reportes.
- no_permitida: notas, conducta, causas o diagnósticos de las faltas, datos personales \
(DNI, dirección, teléfono, edad).
- no_entendida: cualquier otra cosa (saludos, temas ajenos al colegio).

[ESTUDIANTE] reemplaza el nombre de un estudiante; «su», «él» o «ella» también se refieren a \
un estudiante ya elegido.

cuando: hoy | ayer | manana | esta_semana | semana_pasada | este_mes | mes_pasado | \
dia:<lunes…domingo> | mes:<1-12> | fecha:<día> | fecha:<día>-<mes>. Si no se dice y la \
pregunta es sobre el día, usa hoy. «Del mes» o «este mes» → este_mes.
aula: grado y sección juntos, por ejemplo «5to A» o «5.º A» → "5A".
grado: solo si se habla de un grado entero (1 a 5); «primero» → 1.
indicador: faltas | tardanzas | justificadas | asistencia.
tema (solo para ayuda): justificar | corregir | registro_manual | sin_internet | \
codigos (letras o estados: P, T, F, J, U, sin registro) | carnets | apoderados | cierre | \
importar | otro."""
