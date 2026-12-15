"""El asistente de consultas (Base §6.17; ADR-18): frase → filtro → modelo → consulta → respuesta.

1. El filtro tapa nombres y documentos dentro del sistema (filtro.py).
2. El modelo solo clasifica la frase filtrada (modelo.py); lo que no valida es «no entendí».
3. Las fechas las calcula el backend con la fecha escolar (fechas.py).
4. Los datos salen de las RPC de lectura que ya existen, con el JWT de la persona: los permisos
   los decide PostgreSQL (ADR-03, ADR-04). Un 403 se explica, no se esquiva.
5. La respuesta la arma una plantilla; los atajos llevan a la pantalla y la persona guarda.
"""

import asyncio
import functools
import inspect
import json
import logging
import re
import time
from calendar import monthrange
from collections import Counter
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Literal, Protocol, cast
from urllib.parse import urlencode
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import BaseModel

from app.core.errors import ApiError
from app.core.supabase import BaseSaturadaError
from app.modules.access.schemas import Personal
from app.modules.alerts.schemas import Alerta, Bandeja
from app.modules.assistant.ayuda import (
    FAMILIA_PUBLICOS,
    LETRAS,
    MINIMO,
    MINIMO_AYUDA,
    MINIMO_SIN_PREGUNTA,
    apunta_a_una_pantalla,
    buscador,
    es_duda_clara,
    es_pregunta_sobre_el_sistema,
    habla_de_su_familia,
    letra_preguntada,
    pantalla_probable,
    pregunta_frecuente,
)
from app.modules.assistant.ayuda import Capitulo as CapituloAyuda
from app.modules.assistant.capacidades import pregunta_que_puedo_hacer, que_puedo_hacer
from app.modules.assistant.explicar import Explicacion, explicar_alerta
from app.modules.assistant.extraer import aula_y_grado
from app.modules.assistant.extraer import normalizar as normalizar_texto
from app.modules.assistant.fechas import (
    DIAS,
    MESES,
    FechaInvalidaError,
    Periodo,
    fecha_larga,
    resolver,
)
from app.modules.assistant.filtro import FraseFiltrada, IndiceNombres, filtrar, normalizar
from app.modules.assistant.intenciones import (
    RELEVANTES,
    Indicador,
    Intencion,
    Interpretacion,
    TemaAyuda,
)
from app.modules.assistant.modelo import Interprete, ModeloNoDisponibleError
from app.modules.assistant.respuestas import Atajo, Candidato, Respuesta
from app.modules.attendance.schemas import FilaRelacion, RelacionDiaria
from app.modules.corrections.schemas import (
    BandejaCasos,
    PaginaJustificaciones,
    Suspension,
    SuspensionesVigentes,
)
from app.modules.credentials.schemas import Credencial, ListadoCarnets
from app.modules.movements.schemas import FueraAhora, PendientesSalida
from app.modules.reports.schemas import Actividad, Conteo, Estadisticas, PaginaAuditoria
from app.modules.risk.schemas import Factor, ListaRiesgo, RiesgoEstudiante
from app.modules.school.schemas import AsignacionDocente, HorarioEfectivo
from app.modules.students.schemas import (
    ApoderadosDelEstudiante,
    ConteoCalendario,
    MesEstudiante,
    PaginaEstudiantes,
)
from app.modules.students.schemas import (
    DiaCalendario as DiaEstudiante,
)

logger = logging.getLogger(__name__)
Alcance = Literal["AULA", "GRADO", "SECUNDARIA"]
ROLES_QUE_CORRIGEN = frozenset({"ADMIN", "AUXILIAR"})
MAX_LINEAS = 30


@dataclass(frozen=True)
class AulaVisible:
    id: UUID
    grado: int
    seccion: str
    nombre: str


@dataclass(frozen=True)
class Contexto:
    """Lo que el sistema sabe de quien pregunta; lo da la base (F17-B2), nunca el modelo."""

    hoy: date
    indice: IndiceNombres
    """Nombres de TODOS los estudiantes, para taparlos (RF-ASE-02)."""
    visibles: frozenset[UUID] | None
    """Estudiantes que la persona puede ver (None: todos)."""
    nombres: dict[UUID, str]
    """Cómo mostrar a cada estudiante visible al pedir que se elija («Rojas, Ana — 5.º A»)."""
    aulas: tuple[AulaVisible, ...]
    roles: frozenset[str]


class Consultas(Protocol):
    """Las RPC de lectura que ya existen, llamadas con el JWT de la persona."""

    async def estadisticas(
        self, desde: date, hasta: date, alcance: Alcance, aula_id: UUID | None, grado: int | None
    ) -> Estadisticas: ...

    async def relacion(
        self, fecha: date, aula_id: UUID | None, grado: int | None
    ) -> RelacionDiaria: ...

    async def horario(self, aula_id: UUID, fecha: date) -> HorarioEfectivo: ...

    async def salidas(
        self, fecha: date, aula_id: UUID | None, grado: int | None
    ) -> tuple[FueraAhora, PendientesSalida]: ...

    async def casos(self) -> BandejaCasos: ...

    async def personal_lista(self) -> "list[Personal] | None": ...

    async def asignaciones(self, aula_id: UUID | None) -> list[AsignacionDocente] | None: ...

    async def actividad(self, desde: date, hasta: date) -> "Actividad | None": ...

    async def sin_apoderado(
        self, filtro: str, aula_id: UUID | None, grado: int | None
    ) -> "PaginaEstudiantes | None": ...

    async def auditoria(self, desde: date, hasta: date) -> "PaginaAuditoria | None": ...

    async def meses_abiertos(self) -> "list[dict[str, Any]] | None": ...

    async def permanencias(self, fecha: date) -> "dict[str, Any] | None": ...

    async def incidencias_lista(self) -> "list[dict[str, Any]]": ...

    async def estudiante_mes(self, estudiante_id: UUID, mes: date) -> MesEstudiante: ...

    async def anio_escolar(self) -> "tuple[date, date] | None":
        """Inicio y fin del año escolar activo (None si no hay uno activo)."""
        ...

    async def justificaciones(
        self, desde: date, hasta: date, aula_id: UUID | None
    ) -> PaginaJustificaciones: ...

    async def ranking(
        self, desde: date, hasta: date, aula_id: UUID | None, grado: int | None
    ) -> "RankingFaltas": ...

    async def calendario(self, desde: date, hasta: date) -> "CalendarioAulas": ...

    async def solicitudes(self) -> "ConteoSolicitudes": ...

    async def incidencias(self) -> "ConteoIncidencias": ...

    async def alertas(self, estudiante_id: UUID | None, aula_id: UUID | None) -> Bandeja: ...

    async def patrones(
        self, estudiante_id: UUID | None, aula_id: UUID | None, tipos: tuple[str, ...]
    ) -> dict[str, Bandeja]: ...

    async def rachas(self, aula_id: UUID | None) -> Bandeja: ...

    async def alerta_detalle(self, alerta_id: UUID) -> "Alerta | None": ...

    async def riesgo(self, aula_id: UUID | None) -> ListaRiesgo: ...

    async def riesgo_estudiante(self, estudiante_id: UUID) -> RiesgoEstudiante: ...

    async def suspendidos(self, fecha: date) -> SuspensionesVigentes: ...

    async def situacion(self, estudiante_id: UUID) -> "SituacionEstudiante": ...

    async def mis_asignaciones(self) -> list[AsignacionDocente]: ...

    async def carnets(self, aula_id: UUID) -> ListadoCarnets | None:
        """None si el rol no ve los carnets de esa aula (403)."""
        ...

    async def personal(self) -> "ConteoPersonal | None":
        """None si el rol no ve el personal (solo el administrador)."""
        ...


class FilaRanking(BaseModel):
    estudiante_id: UUID
    apellidos: str
    nombres: str
    aula: str | None
    faltas: int


class ExcepcionDia(BaseModel):
    aula: str
    origen: str
    tipo: str | None = None
    hora_interrupcion: str | None = None
    motivo: str | None = None


class DiaCalendario(BaseModel):
    fecha: date
    lectivas: int
    excepciones: list[ExcepcionDia]


class CalendarioAulas(BaseModel):
    """api.asistente_calendario: por día, cuántas aulas de quien pregunta tienen clases."""

    aulas: int
    dias: list[DiaCalendario]


class ConteoSolicitudes(BaseModel):
    """Los conteos de api.vinculos_listar (las solicitudes que la persona puede ver)."""

    pendientes: int = 0
    aprobados: int = 0
    rechazados: int = 0
    revocados: int = 0
    retirados: int = 0


class ConteoPersonal(BaseModel):
    """api.personal_listar con cuenta activa: el total y cuántos hay por rol (sin nombres)."""

    total: int = 0
    administradores: int = 0
    auxiliares: int = 0
    docentes: int = 0


class ConteoIncidencias(BaseModel):
    """api.incidencias_listar contada por estado (sin leer nombres ni observaciones)."""

    vista: str
    pendientes: int = 0
    en_atencion: int = 0
    resueltas: int = 0
    canceladas: int = 0


@dataclass
class SituacionEstudiante:
    """Suspensiones, carnets y apoderados de un estudiante; None: el rol no lo puede ver."""

    nombre: str
    suspensiones: list[Suspension] | None
    carnets: list[Credencial] | None
    apoderados: ApoderadosDelEstudiante | None
    parentescos: list[str] | None = None


class RankingFaltas(BaseModel):
    """api.ranking_faltas: más faltas sin justificar en el periodo (intención 6)."""

    desde: date
    hasta: date
    filas: list[FilaRanking]


_PREGUNTA_AULA = re.compile(r"\b(?:aula|salon|seccion|grado)\b")

SOBRE_UN_ESTUDIANTE = frozenset(
    {
        Intencion.ESTUDIANTE_DIAS,
        Intencion.ESTUDIANTE_ULTIMA,
        Intencion.QUIEN_CAMBIO,
        Intencion.ESTUDIANTE_MES,
        Intencion.ESTUDIANTE_DIA,
        Intencion.ESTUDIANTE_SITUACION,
        Intencion.ESTUDIANTE_FICHA,
    }
)

# Capítulo de la ayuda para cada tema (frontend/src/ayuda/capitulos).
CAPITULOS: dict[TemaAyuda, tuple[str, str]] = {
    TemaAyuda.JUSTIFICAR: ("justificaciones", "Justificaciones"),
    TemaAyuda.CORREGIR: ("corregir-asistencia", "Corregir asistencia"),
    TemaAyuda.REGISTRO_MANUAL: ("registro-manual", "Registro manual"),
    TemaAyuda.SIN_INTERNET: ("escaner", "Escáner (también sin conexión)"),
    TemaAyuda.CODIGOS: ("reporte-mensual", "Reporte mensual (qué significa cada letra)"),
    TemaAyuda.CARNETS: ("carnets", "Carnets"),
    TemaAyuda.APODERADOS: ("solicitudes-apoderados", "Solicitudes de apoderados"),
    TemaAyuda.CIERRE: ("cierre-dia", "Cerrar el día"),
    TemaAyuda.IMPORTAR: ("importar-nominas", "Importar nóminas"),
    TemaAyuda.ALERTAS: ("alertas", "Alertas de asistencia"),
    TemaAyuda.INCIDENCIAS: ("incidencias", "Incidencias"),
    TemaAyuda.SUSPENSIONES: ("suspensiones", "Suspensiones"),
    TemaAyuda.ESTADISTICAS: ("estadisticas", "Estadísticas"),
}
# Además del capítulo, la pantalla donde se hace (si el rol la abre: App.tsx).
PANTALLAS_DE_AYUDA: dict[TemaAyuda, tuple[str, str, frozenset[str]]] = {
    TemaAyuda.INCIDENCIAS: (
        "Abrir «Incidencias»",
        "/incidencias",
        frozenset({"ADMIN", "AUXILIAR", "DOCENTE"}),
    ),
    TemaAyuda.JUSTIFICAR: (
        "Abrir «Justificaciones»",
        "/asistencia/justificaciones",
        frozenset({"ADMIN", "AUXILIAR"}),
    ),
    TemaAyuda.SUSPENSIONES: (
        "Abrir «Suspendidos»",
        "/asistencia/suspensiones",
        frozenset({"ADMIN", "AUXILIAR"}),
    ),
}

# Intenciones que, por ahora, se responden llevando a su pantalla (los datos llegan en F17-B2).
PANTALLAS: dict[Intencion, tuple[str, str]] = {
    Intencion.ALERTAS: ("Alertas de asistencia", "/asistencia/alertas"),
    Intencion.SALIDAS_FUERA: ("Salidas y regresos", "/asistencia/movimientos"),
    Intencion.CIERRES_PENDIENTES: ("Cerrar el día", "/asistencia/cierre"),
    Intencion.CASOS_REVISION: ("Registros por revisar", "/asistencia/casos"),
    Intencion.SOLICITUDES_FAMILIA: ("Solicitudes de apoderados", "/apoderados/solicitudes"),
    Intencion.INCIDENCIAS: ("Incidencias", "/incidencias"),
    Intencion.SIN_AULA: ("Estudiantes sin aula", "/estudiantes/sin-aula"),
    Intencion.CALENDARIO: ("Calendario", "/organizacion/calendario"),
    Intencion.HORARIO: ("Horarios", "/organizacion/horarios"),
    Intencion.REPORTE_MENSUAL: ("Reporte mensual", "/reportes/mensual"),
}

# Pantallas de PANTALLAS que también abre el docente (las demás son de administración).
PANTALLAS_DEL_DOCENTE = frozenset(
    {Intencion.ALERTAS, Intencion.SOLICITUDES_FAMILIA, Intencion.INCIDENCIAS}
)

ESTADO_DIA = {
    "PUNTUAL": "puntual",
    "TARDANZA": "tardanza",
    "TARDANZA_JUSTIFICADA": "tardanza justificada",
    "FALTA": "falta",
    "JUSTIFICADA": "falta justificada",
    "ASISTIO": "asistió (sin hora registrada)",
    "SIN_REGISTRO": "todavía sin registro",
    "SIN_CLASES": "no hubo clases",
    "SIN_AULA": "no tenía aula asignada",
    "FUTURO": "ese día todavía no llega",
    "OTRA_AULA": "estaba en otra aula",
}

NO_PERMITIDA = (
    "No puedo responder eso. El sistema no guarda notas, conducta ni causas de las faltas, y los "
    "datos personales se consultan en la ficha, si tienes permiso."
)
DE_QUE_ESTUDIANTE = (
    "¿De qué estudiante? Escribe su nombre completo; solo puedo responder por los estudiantes"
    " de tus aulas."
)
SALUDO = (
    "¡Hola! Muy bien, gracias. Estoy listo para ayudarte con las consultas de asistencia: "
    "faltas, tardanzas, justificaciones, alertas o cómo usar el sistema. ¿Qué necesitas saber?"
)
AGRADECIMIENTO = "¡De nada! Aquí estoy si necesitas otra consulta de asistencia."
NO_ENTENDIDA = (
    "No entendí la pregunta. Puedo ayudarte con faltas, tardanzas y justificaciones (de un "
    "estudiante, un aula o la secundaria), alertas, cierres y cómo usar el sistema."
)
# Cloudflare dice que el cupo gratuito se renueva a las 00:00 UTC, pero el 01-12 no se renovó a
# esa hora: no se promete una hora.
SIN_CUPO = (
    "Por hoy se agotó el cupo gratuito del asistente. Vuelve a estar disponible mañana. "
    "Mientras tanto, usa estas preguntas frecuentes o abre la pantalla directamente."
)
MUCHAS_CONSULTAS = "Hay muchas consultas en este momento. Espera unos minutos y vuelve a preguntar."
# Consultas a la base a la vez por pregunta: «¿qué mes faltó más?» por aula o la comparación de
# dos periodos lanzaban decenas de RPC juntas (hallazgo 24, 12-12-2026).
MAX_CONSULTAS_SIMULTANEAS = 4
SIN_SERVICIO = (
    "El asistente no está disponible en este momento. Puedes usar estas preguntas frecuentes o "
    "abrir la pantalla directamente."
)


class _ConsultasLimitadas:
    """Las mismas consultas, con a lo más `limite` RPC a la vez en toda la pregunta (también
    las de un asyncio.gather dentro de otro). El semáforo envuelve solo cada llamada a la base,
    nunca un grupo de llamadas: así un gather anidado no puede quedarse esperando a sí mismo."""

    def __init__(self, consultas: Consultas, limite: int) -> None:
        self._consultas = consultas
        self._semaforo = asyncio.Semaphore(limite)

    def __getattr__(self, nombre: str) -> Any:
        atributo = getattr(self._consultas, nombre)
        if not inspect.iscoroutinefunction(atributo):
            return atributo

        @functools.wraps(atributo)
        async def limitada(*args: Any, **kwargs: Any) -> Any:
            async with self._semaforo:
                return await atributo(*args, **kwargs)

        return limitada


class Asistente:
    def __init__(self, interprete: Interprete | None, memoria_segundos: float = 600) -> None:
        self._interprete = interprete
        self._memoria: dict[str, tuple[float, Interpretacion | None]] = {}
        self._memoria_segundos = memoria_segundos

    @property
    def interprete(self) -> Interprete | None:
        return self._interprete

    def olvidar(self) -> None:
        """Tras una corrección del administrador, lo ya interpretado se vuelve a interpretar."""
        self._memoria.clear()

    async def _interpretar(
        self,
        frase: FraseFiltrada,
        anterior: Interpretacion | None = None,
        con_estudiante: bool = False,
    ) -> Interpretacion | None:
        """La misma frase filtrada no se vuelve a enviar durante un rato (RF-ASE-08)."""
        if self._interprete is None:
            raise ModeloNoDisponibleError("sin configuración")
        clave = " ".join(frase.texto.lower().split())
        if anterior is not None:
            clave += " | " + anterior.model_dump_json(exclude_none=True)
        if con_estudiante:
            clave += " | con estudiante"
        guardada = self._memoria.get(clave)
        if guardada and time.monotonic() - guardada[0] < self._memoria_segundos:
            return guardada[1]
        interpretacion = await self._interprete.interpretar(frase.texto, anterior, con_estudiante)
        if len(self._memoria) > 500:
            self._memoria.clear()
        self._memoria[clave] = (time.monotonic(), interpretacion)
        return interpretacion

    async def responder(
        self,
        frase: str,
        contexto: Contexto,
        consultas: Consultas,
        estudiante_id: UUID | None = None,
        anterior: Interpretacion | None = None,
    ) -> Respuesta:
        """anterior: lo que se entendió de la pregunta previa (sin frase ni estudiante), para
        entender «¿y en noviembre?». Dos preguntas en una frase («¿cuántos faltaron y quiénes
        llegaron tarde?») se responden las dos; la segunda continúa a la primera."""
        limitadas = cast(Consultas, _ConsultasLimitadas(consultas, MAX_CONSULTAS_SIMULTANEAS))
        try:
            return await self._responder(frase, contexto, limitadas, estudiante_id, anterior)
        except BaseSaturadaError as error:
            # La base no dio abasto (tiempo de espera, conexiones): se avisa siempre, con un
            # texto amable, en lugar del error genérico (decisión de la responsable, 15-12-2026).
            logger.warning("Asistente sin respuesta de la base por saturación: %s", error.codigo)
            return Respuesta(tipo="sin_servicio", texto=MUCHAS_CONSULTAS)

    async def _responder(
        self,
        frase: str,
        contexto: Contexto,
        consultas: Consultas,
        estudiante_id: UUID | None,
        anterior: Interpretacion | None,
    ) -> Respuesta:
        partes = dividir_preguntas(frase)
        # Un texto de alerta pegado («¿qué significa esto? En 5.º A faltó…») no se divide.
        if len(partes) > 1 and explicar_alerta(frase, contexto.hoy) is not None:
            partes = [frase]
        if len(partes) < 2:
            return await self._responder_una(frase, contexto, consultas, estudiante_id, anterior)
        primera = await self._responder_una(partes[0], contexto, consultas, estudiante_id, anterior)
        previa = _interpretacion_de(primera)
        segunda = await self._responder_una(
            "y " + partes[1], contexto, consultas, estudiante_id, previa or anterior
        )
        return _juntar(primera, segunda)

    async def _responder_una(
        self,
        frase: str,
        contexto: Contexto,
        consultas: Consultas,
        estudiante_id: UUID | None = None,
        anterior: Interpretacion | None = None,
    ) -> Respuesta:
        filtrada = filtrar(frase, contexto.indice, contexto.visibles)
        if estudiante_id is not None and _pregunta_general(filtrada):
            # Con la ficha de Ian abierta, «el porcentaje de asistencia de secundaria» es de la
            # secundaria, no de Ian (prueba de la responsable, 05-12-2026).
            estudiante_id = None
        # El texto de una alerta pegado se explica aquí, sin el modelo (explicar.py).
        if (explicacion := explicar_alerta(filtrada.texto, contexto.hoy)) is not None:
            return _respuesta_explicacion(explicacion, contexto)
        if pregunta_que_puedo_hacer(filtrada.texto):
            titulo, lineas = que_puedo_hacer(contexto.roles)
            return Respuesta(
                tipo="respuesta",
                intencion=Intencion.AYUDA,
                texto=titulo,
                lineas=lineas,
                atajos=[Atajo(texto="Ver la ayuda de cada pantalla", ruta="/ayuda")],
            )
        try:
            interpretacion = await self._interpretar(
                filtrada, anterior, con_estudiante=estudiante_id is not None
            )
        except ModeloNoDisponibleError as error:
            # El motivo (HTTP 429, sin red, sin configuración) va al registro; nunca la frase.
            logger.warning("Asistente sin servicio: %s", error)
            texto = SIN_CUPO if error.cupo_agotado else SIN_SERVICIO
            return Respuesta(tipo="sin_servicio", texto=texto)
        if (
            (interpretacion is None or interpretacion.intencion is Intencion.NO_ENTENDIDA)
            and not filtrada.menciona_estudiante
            and es_pregunta_sobre_el_sistema(filtrada.texto)
            and apunta_a_una_pantalla(filtrada.texto, MINIMO_AYUDA)
        ):
            # Una duda de uso que el modelo no entendió («¿por qué me pide motivo al corregir?»).
            interpretacion = Interpretacion(intencion=Intencion.AYUDA)
        if interpretacion is None or interpretacion.intencion is Intencion.NO_ENTENDIDA:
            # Antes de «no entendí»: si nombra una pantalla («relación de presenciales»).
            pantalla = buscador().buscar(filtrada.texto, MINIMO_SIN_PREGUNTA)
            if pantalla is not None:
                return _explicar_pantalla(pantalla, contexto.roles, filtrada.texto)
            return Respuesta(tipo="no_entendida", texto=NO_ENTENDIDA)
        if (
            filtrada.nombre_desconocido
            and estudiante_id is None
            and interpretacion.intencion in _SOBRE_UN_ESTUDIANTE
        ):
            # «Faltas de Juan Pérez» sin ningún Juan ni Pérez: antes respondía por toda la
            # secundaria (10-12-2026).
            return Respuesta(
                tipo="respuesta",
                intencion=interpretacion.intencion,
                texto="No encontré a ningún estudiante con ese nombre"
                + (" entre los que puedes ver" if contexto.visibles is not None else "")
                + ". Revisa cómo se escribe o búscalo en «Estudiantes».",
                atajos=[Atajo(texto="Buscar en «Estudiantes»", ruta="/estudiantes")],
            )
        if (
            interpretacion.intencion is not Intencion.AYUDA
            # «¿Cómo abro la ficha de Ana?» es sobre ella, no sobre la pantalla.
            and not filtrada.menciona_estudiante
            and es_pregunta_sobre_el_sistema(filtrada.texto)
            and apunta_a_una_pantalla(
                filtrada.texto, MINIMO_AYUDA if es_duda_clara(filtrada.texto) else MINIMO
            )
        ):
            interpretacion = Interpretacion(intencion=Intencion.AYUDA)
        if estudiante_id is not None:
            interpretacion = _sobre_el_elegido(interpretacion, filtrada.texto)
        interpretacion = _con_la_anterior(interpretacion, filtrada.texto, anterior, contexto.hoy)
        respuesta = await self._con_interpretacion(
            interpretacion, filtrada, contexto, consultas, estudiante_id, frase
        )
        respuesta.parametros = interpretacion.model_dump(
            mode="json", exclude={"intencion"}, exclude_none=True
        )
        return respuesta

    async def _con_interpretacion(
        self,
        interpretacion: Interpretacion,
        filtrada: FraseFiltrada,
        contexto: Contexto,
        consultas: Consultas,
        estudiante_id: UUID | None,
        original: str = "",
    ) -> Respuesta:
        intencion = interpretacion.intencion
        if intencion is Intencion.SALUDO:
            return Respuesta(tipo="respuesta", intencion=intencion, texto=SALUDO)
        if intencion is Intencion.AGRADECIMIENTO:
            return Respuesta(tipo="respuesta", intencion=intencion, texto=AGRADECIMIENTO)
        if intencion is Intencion.NO_PERMITIDA:
            return Respuesta(tipo="no_permitida", intencion=intencion, texto=NO_PERMITIDA)
        if intencion is Intencion.AYUDA:
            return _ayuda(interpretacion, contexto.roles, filtrada.texto)

        elegido: UUID | None = None
        if intencion is Intencion.ALERTAS:
            # Las alertas de un estudiante si hay uno elegido o nombrado; si no, todas.
            elegido = estudiante_id or (
                filtrada.candidatos[0]
                if len(filtrada.candidatos) == 1 and filtrada.completo
                else None
            )
        # «¿Qué mes faltó más?» es de un estudiante si hay uno elegido o nombrado; si no, general.
        sobre_uno = intencion in (
            Intencion.FALTAS_POR_MES,
            Intencion.COMPARAR_PERIODOS,
            Intencion.PATRONES,
            Intencion.RIESGO,
        ) and (estudiante_id is not None or filtrada.menciona_estudiante)
        # «¿Qué auxiliar hizo un cambio últimamente?»: sin estudiante, los cambios de todos.
        cambios_de_todos = (
            intencion is Intencion.QUIEN_CAMBIO
            and estudiante_id is None
            and not filtrada.menciona_estudiante
        )
        if (intencion in SOBRE_UN_ESTUDIANTE and not cambios_de_todos) or sobre_uno:
            elegido, pedir = _estudiante(intencion, filtrada, contexto, estudiante_id)
            if pedir is not None:
                return pedir
        try:
            if intencion is Intencion.RANKING_FALTAS and interpretacion.cuando is None:
                periodo = Periodo(
                    date(contexto.hoy.year, 1, 1), contexto.hoy, "en lo que va del año"
                )
            else:
                periodo = resolver(
                    interpretacion.cuando,
                    contexto.hoy,
                    futuro=intencion in (Intencion.CALENDARIO, Intencion.HORARIO)
                    or (
                        intencion in _PUEDEN_SER_FUTURO
                        and _HACIA_ADELANTE.search(filtrada.texto) is not None
                    ),
                    dia_semana=_dia_semana_nombrado(filtrada.texto),
                )
        except FechaInvalidaError as error:
            return Respuesta(tipo="respuesta", intencion=intencion, texto=str(error))
        if _CON_ANIO.match(interpretacion.cuando or ""):
            # Con el año escrito («8/11/2025») se dice si cae fuera del año escolar en lugar de
            # responder por otra fecha (hallazgo 19, 12-12-2026).
            fuera = await _fuera_del_anio_escolar(periodo, consultas)
            if fuera is not None:
                return Respuesta(tipo="respuesta", intencion=intencion, texto=fuera)
        aula = _aula(interpretacion.aula, contexto.aulas)
        if interpretacion.aula and aula is None:
            return Respuesta(
                tipo="respuesta",
                intencion=intencion,
                texto=_aula_no_encontrada(interpretacion.aula, contexto),
            )
        try:
            if intencion in _DEL_PERSONAL:
                return await _del_personal(
                    intencion, interpretacion, periodo, aula, contexto, consultas, original
                )
            return await _consultar(
                intencion,
                interpretacion,
                periodo,
                aula,
                elegido,
                contexto,
                consultas,
                filtrada.texto,
            )
        except ApiError as error:
            if error.status_code == 403:
                return Respuesta(
                    tipo="sin_permiso",
                    intencion=intencion,
                    texto=f"Tu rol no permite esa consulta. {error.mensaje}",
                )
            if error.status_code in (404, 409, 422):
                return Respuesta(tipo="respuesta", intencion=intencion, texto=error.mensaje)
            raise


# Fecha o rango con el año escrito («fecha:8-11-2025», «rango:3-5-2025:9-11-2025»).
_CON_ANIO = re.compile(r"^(?:fecha:\d+-\d+-\d{4}|rango:.*\b\d{4}\b.*)$")


async def _fuera_del_anio_escolar(periodo: Periodo, consultas: Consultas) -> str | None:
    """El aviso si el día pedido no es del año escolar actual; None si lo es (o si no se
    pudo saber: entonces responde la consulta de siempre)."""
    try:
        limites = await consultas.anio_escolar()
    except BaseSaturadaError:
        raise
    except ApiError as error:
        logger.warning("Sin el año escolar para revisar la fecha: %s", error.codigo)
        return None
    if limites is None:
        return None
    inicio, fin = limites
    if inicio <= periodo.desde and periodo.hasta <= fin:
        return None
    anio_escolar = (
        f"Solo se consulta el año escolar actual (del {fecha_larga(inicio)} al"
        f" {fecha_larga(fin)} de {fin.year})"
    )

    def corta(dia: date) -> str:
        return f"{dia.day} de {MESES[dia.month - 1]} de {dia.year}"

    if periodo.desde == periodo.hasta:
        return f"{anio_escolar}: el {corta(periodo.desde)} queda fuera."
    # Un rango con el año escrito (15-12-2026): se avisa igual que con un día; si solo una
    # parte queda fuera, se dice desde y hasta cuándo se puede preguntar.
    pedido = f"del {corta(periodo.desde)} al {corta(periodo.hasta)}"
    if periodo.hasta < inicio or periodo.desde > fin:
        return f"{anio_escolar}: el periodo {pedido} queda fuera."
    return (
        f"{anio_escolar}: el periodo {pedido} queda fuera en parte. Pregunta por fechas"
        f" entre el {corta(inicio)} y el {corta(fin)}."
    )


def _respuesta_explicacion(explicacion: Explicacion, contexto: Contexto) -> Respuesta:
    atajos = [Atajo(texto="Ver alertas de asistencia", ruta="/asistencia/alertas")]
    aula = _aula(explicacion.aula, contexto.aulas)
    if aula is not None and explicacion.desde and explicacion.hasta:
        periodo = Periodo(explicacion.desde, explicacion.hasta, "")
        atajos.append(
            Atajo(
                texto="Ver esos días en estadísticas", ruta=_ruta_estadisticas(periodo, aula, None)
            )
        )
    atajos.append(Atajo(texto="Abrir «Alertas de asistencia» en la ayuda", ruta="/ayuda/alertas"))
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.AYUDA,
        parametros={"tema": TemaAyuda.ALERTAS.value},
        texto=explicacion.texto,
        lineas=explicacion.lineas,
        atajos=atajos,
    )


_CONTEOS_GENERALES = frozenset(
    {Intencion.FALTAS_CUANTAS, Intencion.ESTADISTICAS, Intencion.RANKING_FALTAS}
)
_DE_ALGUIEN = re.compile(r"\b(tiene|tienen|tuvo|tuvieron|lleva|llevan)\b")
_DE_TODOS = re.compile(
    r"\b(estudiantes|alumnos|alumnas|chicos|aula|aulas|salon|grado|grados|secundaria|colegio"
    r"|todos|quien|quienes|cuantos)\b"
)


def _sobre_el_elegido(interpretacion: Interpretacion, texto: str) -> Interpretacion:
    """Con un estudiante elegido, «¿cuántas faltas tienen en el mes anterior?» es sobre él,
    aunque el modelo lo tome como un conteo general (pasó el 02-12-2026)."""
    if (
        interpretacion.intencion not in _CONTEOS_GENERALES
        or interpretacion.aula
        or interpretacion.grado
    ):
        return interpretacion
    normal = normalizar(texto)
    if not _DE_ALGUIEN.search(normal) or _DE_TODOS.search(normal):
        return interpretacion
    return Interpretacion.model_validate(
        {
            "intencion": Intencion.ESTUDIANTE_MES.value,
            "cuando": interpretacion.cuando or "este_mes",
            "indicador": interpretacion.indicador,
        }
    )


# «¿Hay justificaciones para el lunes?» es el próximo lunes, no el pasado (05-12-2026).
_PUEDEN_SER_FUTURO = frozenset(
    {Intencion.JUSTIFICACIONES, Intencion.SUSPENSIONES, Intencion.PERMANENCIAS}
)
_HACIA_ADELANTE = re.compile(
    r"\b(?:para (?:el|la|este|esta|mañana|manana|pasado)|proxim[oa]|que viene|siguiente)\b",
    re.IGNORECASE,
)
# Lo que dice que la pregunta es de todos, aunque haya un estudiante elegido.
_DE_TODA_LA_SECUNDARIA = re.compile(
    r"\b(?:secundaria|colegio|institucion|todo el colegio|todas las aulas|todos los (?:alumnos"
    r"|estudiantes|grados|salones)|cada aula|cada grado|por aula|por grado|por salon)\b"
)
# Lo que dice que sigue siendo sobre el elegido: «su porcentaje», «el alumno».
_DEL_ELEGIDO = re.compile(
    r"\b(?:su|sus|el (?:alumno|estudiante)|la (?:alumna|estudiante)|este (?:alumno|estudiante)"
    r"|esta (?:alumna|estudiante)|[eé]l|ella)\b"
)


def _pregunta_general(filtrada: FraseFiltrada) -> bool:
    """Si la frase habla de la secundaria, un aula o un grado y no del estudiante elegido."""
    if filtrada.menciona_estudiante:
        return False
    normal = normalizar(filtrada.texto)
    if _DEL_ELEGIDO.search(normal):
        return False
    aula, grado = aula_y_grado(normal)
    return bool(_DE_TODA_LA_SECUNDARIA.search(normal) or aula or grado)


_SEMANA_PASADA = re.compile(r"\bsemana (pasada|anterior)\b")
_ASISTENCIA_GENERAL = frozenset(
    {
        Intencion.FALTAS_CUANTAS,
        Intencion.FALTAS_QUIENES,
        Intencion.TARDANZAS_QUIENES,
        Intencion.JUSTIFICACIONES,
        Intencion.SIN_REGISTRO,
        Intencion.ESTADISTICAS,
        Intencion.RANKING_FALTAS,
    }
)


def _semana_pasada(hoy: date) -> tuple[date, date]:
    lunes = hoy - timedelta(days=hoy.weekday() + 7)
    return lunes, lunes + timedelta(days=6)


def _con_la_anterior(
    interpretacion: Interpretacion, texto: str, anterior: Interpretacion | None, hoy: date
) -> Interpretacion:
    """Lo que el modelo pierde al combinar la pregunta con la anterior (02-12-2026):

    - «el martes de la semana pasada» (o «solo el martes» después de una pregunta sobre la
      semana pasada) es ese martes, no la semana entera ni el martes de esta semana;
    - una pregunta corta que sigue a otra («solo el martes», «martes de la semana anterior»)
      sin decir de quiénes conserva el aula o el grado de la anterior."""
    relevantes = RELEVANTES[interpretacion.intencion]
    normal = normalizar(texto)
    cambios: dict[str, object] = {}
    dia = _dia_semana_nombrado(texto)
    cuando = interpretacion.cuando
    if (
        "cuando" in relevantes
        and dia is not None
        and (cuando in (None, "hoy", "semana_pasada") or (cuando or "").startswith("dia:"))
        and (_SEMANA_PASADA.search(normal) or _de_la_semana_pasada(anterior, hoy))
    ):
        elegido = _semana_pasada(hoy)[0] + timedelta(days=dia)
        cambios["cuando"] = f"fecha:{elegido.day}-{elegido.month}"
    if (
        anterior is not None
        and interpretacion.intencion in _ASISTENCIA_GENERAL
        and anterior.intencion in _ASISTENCIA_GENERAL
        and not interpretacion.aula
        and not interpretacion.grado
        and (anterior.aula or anterior.grado)
        and len(normal.split()) <= 5
        and not _DE_TODOS.search(normal)
    ):
        cambios["aula"] = anterior.aula
        cambios["grado"] = anterior.grado
    if not cambios:
        return interpretacion
    return interpretacion.model_copy(update=cambios)


def _de_la_semana_pasada(anterior: Interpretacion | None, hoy: date) -> bool:
    """Si la pregunta anterior era sobre la semana pasada (entera o un día de ella)."""
    if anterior is None or anterior.cuando is None:
        return False
    try:
        periodo = resolver(anterior.cuando, hoy)
    except FechaInvalidaError:
        return False
    lunes, domingo = _semana_pasada(hoy)
    return lunes <= periodo.desde and periodo.hasta <= domingo


def _dia_semana_nombrado(texto: str) -> int | None:
    """El día de la semana que nombra la frase («el lunes 23»), si nombra uno solo."""
    palabras = set(re.findall(r"[a-z]+", normalizar(texto)))
    nombrados = [i for i, dia in enumerate(DIAS) if dia in palabras]
    return nombrados[0] if len(nombrados) == 1 else None


def _ayuda(
    interpretacion: Interpretacion, roles: frozenset[str] = frozenset(), texto: str = ""
) -> Respuesta:
    if texto and (letra := letra_preguntada(texto)) is not None:
        # «¿Por qué me sale J?»: qué significa esa letra, sin rodeos.
        atajos = [Atajo(texto="Abrir «Reporte mensual»", ruta="/reportes/mensual")]
        if letra in ("j", "u") and roles & {"ADMIN", "AUXILIAR"}:
            atajos.append(Atajo(texto="Ver justificaciones", ruta="/asistencia/justificaciones"))
        atajos.append(Atajo(texto="Leer en la ayuda", ruta="/ayuda/reporte-mensual"))
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.AYUDA,
            texto=LETRAS[letra],
            lineas=[LETRAS[otra] for otra in LETRAS if otra != letra],
            atajos=atajos,
        )
    # «¿Para qué sirve…?», «¿cómo uso…?»: la pantalla y sus pasos, tal como los dice la ayuda.
    # La elige el modelo entrenado «frase → pantalla»; sin modelo, el buscador por parecido.
    buscado = None
    if texto:
        buscado, _ = pantalla_probable(texto)
        if buscado is None:
            buscado = buscador().buscar(texto, MINIMO_AYUDA)
        if buscado is not None and buscado.de_familia and not habla_de_su_familia(texto):
            buscado = None
    if buscado is None and interpretacion.tema in CAPITULOS:
        identificador_tema = CAPITULOS[interpretacion.tema][0]
        buscado = next((c for c in buscador().capitulos if c.id == identificador_tema), None)
    if buscado is not None:
        return _explicar_pantalla(buscado, roles, texto or "")
    capitulo = CAPITULOS.get(interpretacion.tema) if interpretacion.tema else None
    if capitulo is None:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.AYUDA,
            texto="Busca el tema en la ayuda del sistema.",
            atajos=[Atajo(texto="Abrir la ayuda", ruta="/ayuda")],
        )
    identificador, titulo = capitulo
    atajos = [Atajo(texto=f"Leer «{titulo}» en la ayuda", ruta=f"/ayuda/{identificador}")]
    pantalla = PANTALLAS_DE_AYUDA.get(interpretacion.tema) if interpretacion.tema else None
    if pantalla is not None and roles & pantalla[2]:
        atajos.append(Atajo(texto=pantalla[0], ruta=pantalla[1]))
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.AYUDA,
        texto=f"Está explicado paso a paso en la ayuda: «{titulo}».",
        atajos=atajos,
    )


def _explicar_pantalla(
    capitulo: CapituloAyuda, roles: frozenset[str], frase: str = ""
) -> Respuesta:
    """Para qué sirve, los pasos y botones para abrirla o recorrerla (si el rol la usa). Si la
    duda coincide con una pregunta frecuente de esa pantalla, primero su respuesta (07-12-2026:
    «¿cómo hago que solo 1.º salga antes?» daba solo la explicación general de Horarios)."""
    if capitulo.de_familia:
        return _explicar_de_familia(capitulo, roles)
    if not capitulo.lo_usa(roles):
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.AYUDA,
            # Más claro que «Tu rol no la usa. Administrador.» (07-12-2026).
            texto=f"Eso se hace en «{capitulo.titulo}» y tu cuenta no tiene ese permiso."
            f" Quién la usa: {capitulo.quien} Si hace falta, pídeselo al administrador.",
            lineas=[f"Para qué sirve: {capitulo.para_que}"],
            atajos=[Atajo(texto="Leer en la ayuda", ruta=f"/ayuda/{capitulo.id}")],
        )
    atajos: list[Atajo] = []
    if capitulo.pantalla is not None:
        atajos.append(Atajo(texto=f"Abrir «{capitulo.titulo}»", ruta=capitulo.pantalla))
        if capitulo.recorrido:
            # Abre la pantalla y empieza el recorrido guiado que señala cada zona (N-188).
            atajos.append(
                Atajo(texto="Mostrarme en la pantalla", ruta=f"{capitulo.pantalla}?recorrido=1")
            )
    atajos.append(Atajo(texto="Leer en la ayuda", ruta=f"/ayuda/{capitulo.id}"))
    frecuente = pregunta_frecuente(capitulo, frase) if frase else None
    if frecuente is not None:
        pregunta, respuesta = frecuente
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.AYUDA,
            texto=f"{pregunta} {respuesta}",
            lineas=[f"Se hace en «{capitulo.titulo}»: {capitulo.para_que}"],
            atajos=atajos,
        )
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.AYUDA,
        texto=f"«{capitulo.titulo}»: {capitulo.para_que}"
        + (" Paso a paso:" if capitulo.pasos else ""),
        lineas=[f"{n}. {paso}" for n, paso in enumerate(capitulo.pasos, start=1)],
        atajos=atajos,
    )


def _explicar_de_familia(capitulo: CapituloAyuda, roles: frozenset[str]) -> Respuesta:
    """«¿Cómo agrego a mi hijo?», «¿cómo se registra un padre?» (prueba de la responsable,
    05-12-2026). El personal que también es apoderado usa «Mi familia» desde su menú; la cuenta
    de familia la crean las madres y los padres, y el colegio aprueba la solicitud."""
    atajos: list[Atajo] = []
    if capitulo.lo_usa(roles):
        aviso = " Si también eres madre, padre o apoderado, está en tu menú, en «Mi familia»."
        atajos.append(Atajo(texto="Abrir «Mi familia»", ruta="/mi-familia"))
    else:
        aviso = " Lo hace la familia desde su celular; el colegio revisa la solicitud."
    if roles & {"ADMIN", "AUXILIAR", "DOCENTE"} and capitulo.id in (
        "registro-familia",
        "mi-familia",
    ):
        atajos.append(Atajo(texto="Ver solicitudes de apoderados", ruta="/apoderados/solicitudes"))
    if capitulo.id in FAMILIA_PUBLICOS:
        atajos.append(Atajo(texto="Leer en la ayuda", ruta=f"/ayuda/familias/{capitulo.id}"))
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.AYUDA,
        texto=f"«{capitulo.titulo}»: {capitulo.para_que}{aviso}"
        + (" Paso a paso:" if capitulo.pasos else ""),
        lineas=[f"{n}. {paso}" for n, paso in enumerate(capitulo.pasos, start=1)],
        atajos=atajos,
    )


_MAX_PARECIDOS = 10
# Lo que se puede preguntar de un estudiante concreto: si la frase nombra a alguien que no
# existe, se dice en lugar de responder por todos.
_SOBRE_UN_ESTUDIANTE = frozenset(
    {
        Intencion.FALTAS_CUANTAS,
        Intencion.FALTAS_QUIENES,
        Intencion.TARDANZAS_QUIENES,
        Intencion.SIN_REGISTRO,
        Intencion.JUSTIFICACIONES,
        Intencion.ESTADISTICAS,
        Intencion.ESTUDIANTE_MES,
        Intencion.ESTUDIANTE_DIA,
        Intencion.ESTUDIANTE_SITUACION,
        Intencion.ESTUDIANTE_FICHA,
        Intencion.ESTUDIANTE_DIAS,
        Intencion.ESTUDIANTE_ULTIMA,
        Intencion.COMPARAR_PERIODOS,
        Intencion.FALTAS_POR_MES,
        Intencion.RIESGO,
        Intencion.PATRONES,
        Intencion.ALERTAS,
        Intencion.SUSPENSIONES,
    }
)


def _estudiante(
    intencion: Intencion,
    filtrada: FraseFiltrada,
    contexto: Contexto,
    estudiante_id: UUID | None,
) -> tuple[UUID | None, Respuesta | None]:
    """El estudiante de la pregunta: el elegido en pantalla o el reconocido en la frase."""
    if estudiante_id is not None:
        if contexto.visibles is not None and estudiante_id not in contexto.visibles:
            return None, Respuesta(
                tipo="sin_permiso",
                intencion=intencion,
                texto="No puedes consultar a ese estudiante.",
            )
        return estudiante_id, None
    candidatos = filtrada.candidatos
    if len(candidatos) > 1:
        # «Alvarado del aula 2A»: el aula dicha elige entre los que se llaman igual.
        aula_dicha, _ = aula_y_grado(normalizar_texto(filtrada.texto))
        if aula_dicha is not None:
            nombre_aula = f"{aula_dicha[0]}.º {aula_dicha[1:]}"
            en_esa = tuple(
                i for i in candidatos if contexto.nombres.get(i, "").endswith(f"— {nombre_aula}")
            )
            if en_esa:
                candidatos = en_esa
    if candidatos and not filtrada.completo:
        # «Juan Pérez» cuando no hay ninguno: no se elige a un Juan cualquiera ni se dice que
        # «hay más de uno»; se ofrecen los parecidos, ordenados por nombre.
        parecidos = sorted(candidatos, key=lambda i: contexto.nombres.get(i, ""))
        return None, Respuesta(
            tipo="elegir_estudiante",
            intencion=intencion,
            texto=(
                "No encontré a ningún estudiante con ese nombre completo"
                + (" entre los que puedes ver" if contexto.visibles is not None else "")
                + ". Estos tienen un nombre o apellido parecido: ¿es alguno de ellos?"
                + (
                    f" (te muestro {_MAX_PARECIDOS} de {len(parecidos)}; escribe el nombre"
                    " completo para afinar)"
                    if len(parecidos) > _MAX_PARECIDOS
                    else ""
                )
            ),
            candidatos=[
                Candidato(id=i, nombre=contexto.nombres.get(i, "Estudiante"))
                for i in parecidos[:_MAX_PARECIDOS]
            ],
        )
    if len(candidatos) == 1:
        return candidatos[0], None
    if len(candidatos) > 1:
        return None, Respuesta(
            tipo="elegir_estudiante",
            intencion=intencion,
            texto="Hay más de un estudiante con ese nombre. ¿Cuál es?",
            candidatos=[
                Candidato(id=i, nombre=contexto.nombres.get(i, "Estudiante")) for i in candidatos
            ],
        )
    if contexto.visibles is not None:
        # Quien no ve a todos recibe el mismo texto haya escrito un nombre de otra aula, uno que
        # no existe o ninguno: así no se entera de quién estudia fuera de sus aulas (hallazgo 12).
        return None, Respuesta(
            tipo="elegir_estudiante", intencion=intencion, texto=DE_QUE_ESTUDIANTE
        )
    texto = (
        "No encontré a ese estudiante. Revisa el nombre o búscalo."
        if filtrada.menciona_estudiante
        else "¿De qué estudiante? Búscalo por su nombre."
    )
    return None, Respuesta(tipo="elegir_estudiante", intencion=intencion, texto=texto)


def _aula(codigo: str | None, aulas: Iterable[AulaVisible]) -> AulaVisible | None:
    if not codigo:
        return None
    grado, seccion = int(codigo[0]), codigo[1:]
    return next((a for a in aulas if a.grado == grado and a.seccion.upper() == seccion), None)


def _aula_no_encontrada(codigo: str, contexto: Contexto) -> str:
    nombres = ", ".join(a.nombre for a in contexto.aulas)
    if contexto.visibles is not None:
        cuales = f"Tus aulas son: {nombres}." if nombres else "No tienes aulas asignadas."
        return f"{_nombre_aula(codigo)} no es una de tus aulas. {cuales}"
    return f"No hay un aula {_nombre_aula(codigo)} este año. Las aulas son: {nombres}."


def _nombre_aula(codigo: str) -> str:
    return f"{codigo[0]}.º {codigo[1:]}"


def _ruta(base: str, **parametros: object) -> str:
    return f"{base}?{urlencode({k: str(v) for k, v in parametros.items()})}"


def _ruta_relacion(
    fecha: date, aula: AulaVisible | None, grado: int | None, estado: str | None = None
) -> str:
    """La relación diaria abierta en ese día, aula o grado y estado (F17)."""
    parametros: dict[str, object] = {"fecha": fecha.isoformat()}
    if aula is not None:
        parametros["aula"] = aula.id
    elif grado is not None:
        parametros["grado"] = grado
    if estado:
        parametros["estado"] = estado
    return _ruta("/asistencia/relacion", **parametros)


def _ruta_estadisticas(periodo: Periodo, aula: AulaVisible | None, grado: int | None) -> str:
    """Las estadísticas con el periodo y el alcance de la pregunta (la pantalla los lee)."""
    parametros: dict[str, object] = {
        "desde": periodo.desde.isoformat(),
        "hasta": periodo.hasta.isoformat(),
    }
    if aula is not None:
        parametros |= {"alcance": "AULA", "aula": aula.id}
    elif grado is not None:
        parametros |= {"alcance": "GRADO", "grado": grado}
    else:
        parametros["alcance"] = "SECUNDARIA"
    return _ruta("/reportes/estadisticas", **parametros)


def _alcance_texto(aula: AulaVisible | None, grado: int | None, propias: bool = False) -> str:
    if aula is not None:
        return aula.nombre
    if grado is not None:
        return f"{grado}.º grado"
    # El docente solo ve sus aulas: no se le dice «Secundaria».
    return "Tus aulas" if propias else "Secundaria"


async def _consultar(
    intencion: Intencion,
    interpretacion: Interpretacion,
    periodo: Periodo,
    aula: AulaVisible | None,
    estudiante_id: UUID | None,
    contexto: Contexto,
    consultas: Consultas,
    texto: str = "",
) -> Respuesta:
    grado = None if aula is not None else interpretacion.grado
    corrige = bool(contexto.roles & ROLES_QUE_CORRIGEN)
    propias = contexto.visibles is not None
    if intencion in (
        Intencion.FALTAS_CUANTAS,
        Intencion.FALTAS_QUIENES,
        Intencion.TARDANZAS_QUIENES,
        Intencion.SIN_REGISTRO,
    ):
        if intencion is Intencion.SIN_REGISTRO or periodo.un_dia:
            fecha = contexto.hoy if intencion is Intencion.SIN_REGISTRO else periodo.desde
            relacion = await consultas.relacion(fecha, aula.id if aula else None, grado)
            return _del_dia(intencion, relacion, fecha, contexto.hoy, aula, grado, corrige, propias)
        if intencion is Intencion.FALTAS_CUANTAS:
            return await _estadisticas(
                intencion, interpretacion, periodo, aula, grado, consultas, propias, texto
            )
        return Respuesta(
            tipo="respuesta",
            intencion=intencion,
            texto=f"Para {periodo.texto} puedo darte el conteo; la lista es día por día.",
            atajos=[Atajo(texto="Ver estadísticas", ruta=_ruta_estadisticas(periodo, aula, grado))],
        )
    if intencion is Intencion.ESTUDIANTE_DIAS and estudiante_id is not None:
        return await _dias_del_estudiante(
            estudiante_id, interpretacion, periodo, contexto.hoy, consultas
        )
    if intencion is Intencion.ESTUDIANTE_ULTIMA and estudiante_id is not None:
        return await _ultima_falta(estudiante_id, contexto.hoy, consultas)
    if (
        aula is not None
        and intencion in _SOLO_TUTORIA
        and not contexto.roles & {"ADMIN", "AUXILIAR"}
        and not _es_tutoria(aula, await consultas.mis_asignaciones())
    ):
        # La base solo le entrega esto a la tutora del aula: en un aula donde solo dicta la
        # lista llega vacía y «no hay alertas» sería falso (revisión del 12-12-2026).
        return Respuesta(
            tipo="respuesta",
            intencion=intencion,
            texto=f"En {aula.nombre} dictas un curso, pero no eres su tutora o tutor: solo ves"
            " la asistencia de hoy. Las alertas, el riesgo y los apoderados de esa aula los ven"
            " su tutora o tutor, el auxiliar y la dirección.",
            atajos=[Atajo(texto="Ver la asistencia de hoy", ruta="/asistencia/relacion")],
        )
    if intencion is Intencion.SIN_APODERADO:
        return await _sin_apoderado(texto, aula, grado, consultas, propias)
    if intencion is Intencion.QUIEN_CAMBIO and estudiante_id is not None:
        return await _quien_cambio(estudiante_id, interpretacion, periodo, contexto, consultas)
    if intencion is Intencion.QUIEN_CAMBIO:
        return await _cambios_recientes(interpretacion, periodo, contexto, consultas, texto)
    if intencion in _CON_RACHA and estudiante_id is None and _RACHA.search(normalizar_texto(texto)):
        return await _rachas(texto, aula, grado, contexto, consultas)
    if intencion is Intencion.COMPARAR_PERIODOS:
        return await _comparar(
            interpretacion, texto, aula, grado, estudiante_id, contexto, consultas, propias
        )
    if intencion is Intencion.FALTAS_POR_MES:
        indicador = (
            interpretacion.indicador
            if interpretacion.indicador in (Indicador.TARDANZAS, Indicador.JUSTIFICADAS)
            else Indicador.FALTAS
        )
        if estudiante_id is not None:
            return await _meses_estudiante(estudiante_id, indicador, contexto.hoy, consultas)
        return await _meses_general(indicador, aula, grado, contexto.hoy, consultas, propias)
    if intencion is Intencion.RANKING_FALTAS:
        ranking = await consultas.ranking(
            periodo.desde, periodo.hasta, aula.id if aula else None, grado
        )
        donde = _alcance_texto(aula, grado, propias)
        if not ranking.filas:
            texto = f"{donde}, {periodo.texto}: no hay faltas sin justificar."
        else:
            texto = f"{donde}, {periodo.texto}: estudiantes con más faltas sin justificar."
        return Respuesta(
            tipo="respuesta",
            intencion=intencion,
            texto=texto + " Para saber si es un patrón, revisa las alertas de asistencia."
            if ranking.filas
            else texto,
            lineas=[
                f"{i}. {f.apellidos}, {f.nombres}"
                + (f" — {f.aula}" if f.aula else "")
                + f": {f.faltas} falta{'s' if f.faltas != 1 else ''}"
                for i, f in enumerate(ranking.filas, start=1)
            ],
            atajos=[
                Atajo(texto="Ver alertas de asistencia", ruta="/asistencia/alertas"),
                *(
                    Atajo(
                        texto=f"Ficha de {f.apellidos}, {f.nombres}",
                        ruta=f"/estudiantes/{f.estudiante_id}",
                    )
                    for f in ranking.filas[:5]
                ),
            ],
        )
    if intencion is Intencion.ESTADISTICAS:
        return await _estadisticas(
            intencion, interpretacion, periodo, aula, grado, consultas, propias, texto
        )
    if intencion is Intencion.JUSTIFICACIONES:
        donde = _alcance_texto(aula, grado, propias)
        pide_vigentes = interpretacion.cuando is None and bool(
            _VIGENTES.search(normalizar_texto(texto))
        )
        if pide_vigentes:
            # «¿Cuántas justificaciones hay activas?»: las que cubren hoy o días que vienen.
            periodo = Periodo(contexto.hoy, contexto.hoy + timedelta(days=90), "de hoy en adelante")
        aulas = _aulas_de(aula, grado, contexto)
        pagina = await _justificaciones_de(periodo.desde, periodo.hasta, aulas, consultas)
        lineas = [
            f"{j.estudiante.apellidos}, {j.estudiante.nombres}"
            + (f" — {j.estudiante.aula}" if j.estudiante.aula else "")
            + f" — {', '.join(f'{d.day}/{d.month}' for d in j.fechas)}"
            for j in pagina.filas
        ]
        cuantas = (
            "una justificación vigente"
            if pagina.total == 1
            else f"{pagina.total} justificaciones vigentes"
        )
        texto_respuesta = (
            f"{donde}, {periodo.texto}: {cuantas}."
            if pagina.total
            else f"{donde}, {periodo.texto}: no hay justificaciones."
        )
        if pide_vigentes and not pagina.total:
            # Para que «no hay» no parezca que no se registra nada: las que ya pasaron.
            antes = await _justificaciones_de(
                contexto.hoy - timedelta(days=30),
                contexto.hoy - timedelta(days=1),
                aulas,
                consultas,
            )
            texto_respuesta += (
                f" En los últimos 30 días hubo {_cuantas(antes.total, 'justificación')}"
                " (ya pasaron)."
            )
        return Respuesta(
            tipo="respuesta",
            intencion=intencion,
            texto=texto_respuesta,
            lineas=_recortar(lineas, pagina.total),
            atajos=[Atajo(texto="Ver justificaciones", ruta="/asistencia/justificaciones")],
        )
    if intencion in (Intencion.ESTUDIANTE_MES, Intencion.ESTUDIANTE_DIA):
        assert estudiante_id is not None  # noqa: S101 — lo garantiza _estudiante
        anual = interpretacion.cuando == "este_anio"
        if intencion is Intencion.ESTUDIANTE_MES and not anual:
            # Sin fecha, «¿cuántas faltas tiene?» es del mes en curso (antes se rotulaba «hoy»
            # con la cifra del mes). Una semana, un rango o un día se cuentan día por día: el
            # resumen del mes solo vale para un mes entero (revisión del 12-12-2026).
            if interpretacion.cuando is None:
                periodo = resolver("este_mes", contexto.hoy)
            if not _es_un_mes(periodo, contexto.hoy):
                actual, dias = await _dias_en(
                    estudiante_id, periodo.desde, periodo.hasta, contexto.hoy, consultas
                )
                return _mes_estudiante(
                    actual, interpretacion.indicador, periodo, conteo=_conteo_de(dias)
                )
        # El calendario del mes trae también el resumen del año escolar (api.estudiante_mes).
        pedido = contexto.hoy if anual else periodo.desde
        mes = await consultas.estudiante_mes(estudiante_id, pedido.replace(day=1))
        if intencion is Intencion.ESTUDIANTE_MES:
            return _mes_estudiante(mes, interpretacion.indicador, periodo, anual)
        return _dia_estudiante(mes, periodo.desde, contexto.hoy, corrige, texto)
    if intencion is Intencion.ESTUDIANTE_FICHA and estudiante_id is not None:
        nombre = contexto.nombres.get(estudiante_id, "el estudiante")
        if _PREGUNTA_AULA.search(normalizar_texto(texto)) and " — " in nombre:
            # «¿En qué aula está Acosta?»
            persona, aula_actual = nombre.split(" — ", 1)
            texto = f"{persona} está en {aula_actual}."
        else:
            texto = f"Ficha de {nombre}: sus datos, su calendario de asistencia y sus apoderados."
        return Respuesta(
            tipo="respuesta",
            intencion=intencion,
            texto=texto,
            atajos=[Atajo(texto="Abrir la ficha", ruta=f"/estudiantes/{estudiante_id}")],
        )
    if intencion is Intencion.ESTUDIANTE_SITUACION and estudiante_id is not None:
        situacion = await consultas.situacion(estudiante_id)
        return _situacion(situacion, estudiante_id, contexto.hoy)
    if intencion is Intencion.ALERTAS:
        # De un estudiante se pregunta sin grado: sus alertas, esté donde esté.
        sus_aulas = _aulas_de(aula, None if estudiante_id else grado, contexto)
        bandejas = await asyncio.gather(*(consultas.alertas(estudiante_id, a) for a in sus_aulas))
        return _alertas(_unir_bandejas(bandejas), estudiante_id, aula, grado)
    if intencion is Intencion.PATRONES:
        tipos = _tipos_patron(texto)
        if tipos == ("FALTAN_JUNTOS",) and not contexto.roles & {"ADMIN", "AUXILIAR"}:
            # La base no le muestra «faltan juntos» al tutor (N-235): decir «nadie falta junto»
            # sería falso (10-12-2026).
            return Respuesta(
                tipo="respuesta",
                intencion=intencion,
                texto="Quiénes faltan juntos solo lo ven la dirección y el auxiliar: cruza datos"
                " de dos estudiantes. Puedes preguntar quién falta siempre el mismo día.",
                atajos=[
                    Atajo(texto="Abrir «Alertas de asistencia» en la ayuda", ruta="/ayuda/alertas")
                ],
            )
        sus_aulas = _aulas_de(aula, None if estudiante_id else grado, contexto)
        de_cada_aula = await asyncio.gather(
            *(consultas.patrones(estudiante_id, a, tipos) for a in sus_aulas)
        )
        por_tipo = {
            t: _unir_bandejas([p[t] for p in de_cada_aula if t in p] or [_BANDEJA_VACIA])
            for t in tipos
        }
        companeros: dict[UUID, list[str]] = {}
        if estudiante_id is not None:
            # «¿Con quién falta?»: los compañeros solo vienen en el detalle (admin y auxiliar).
            for a in por_tipo.get("FALTAN_JUNTOS", _BANDEJA_VACIA).filas:
                detalle = await consultas.alerta_detalle(a.id)
                if detalle is not None and detalle.companeros:
                    companeros[a.id] = [
                        f"{c.apellidos}, {c.nombres} ({c.juntos} veces)" for c in detalle.companeros
                    ]
        return _patrones(por_tipo, estudiante_id, aula, grado, companeros)
    if intencion is Intencion.RIESGO:
        if estudiante_id is not None:
            return _riesgo_estudiante(await consultas.riesgo_estudiante(estudiante_id))
        lista = await consultas.riesgo(aula.id if aula else None)
        return _riesgo(lista, aula, grado, normalizar_texto(texto))
    if intencion is Intencion.SUSPENSIONES:
        fecha = periodo.desde if periodo.un_dia else contexto.hoy
        vigentes = await consultas.suspendidos(fecha)
        if aula is not None or grado is not None:
            # «¿Hay suspendidos en 3E?»: solo los de esa aula o ese grado.
            filas = [
                f
                for f in vigentes.filas
                if f.estudiante.aula
                and (
                    f.estudiante.aula == aula.nombre
                    if aula
                    else f.estudiante.aula.startswith(f"{grado}.º")
                )
            ]
            vigentes = vigentes.model_copy(update={"filas": filas, "total": len(filas)})
        return _suspendidos(vigentes, fecha, contexto.hoy)
    if intencion is Intencion.PERMANENCIAS:
        fecha = periodo.desde if periodo.un_dia and periodo.desde <= contexto.hoy else contexto.hoy
        datos = await consultas.permanencias(fecha)
        return _permanencias(datos, fecha, contexto, aula)
    if intencion is Intencion.MESES_ABIERTOS:
        return _meses_abiertos(await consultas.meses_abiertos(), interpretacion, aula)
    if intencion is Intencion.INCIDENCIAS and aula is not None:
        return _incidencias_detalle(await consultas.incidencias_lista(), aula, texto)
    if (
        intencion is Intencion.CALENDARIO
        and interpretacion.cuando in (None, "hoy")
        and _LISTA_SIN_CLASES.search(normalizar_texto(texto))
    ):
        # Sin periodo: de hoy en adelante. Con periodo («en diciembre»), el calendario de abajo.
        return await _dias_sin_clases(contexto, consultas)
    if intencion is Intencion.CALENDARIO and _CUANTOS_DIAS.search(normalizar_texto(texto)):
        return await _dias_de_clase(periodo, contexto, consultas)
    if intencion is Intencion.CALENDARIO and _PROXIMO_FERIADO.search(normalizar_texto(texto)):
        return await _proximo_sin_clases(contexto, consultas)
    if intencion is Intencion.CALENDARIO and (periodo.hasta - periodo.desde).days <= 31:
        calendario = await consultas.calendario(periodo.desde, periodo.hasta)
        return _calendario(calendario, periodo, corrige, propias)
    if intencion in (Intencion.SALIDAS_FUERA, Intencion.CASOS_REVISION) and not corrige:
        # Solo administrador y auxiliar (la base respondería 403): se dice quién lo ve.
        pantalla = PANTALLAS[intencion][0]
        return Respuesta(
            tipo="respuesta",
            intencion=intencion,
            texto=f"Eso lo ven el administrador y el auxiliar, en «{pantalla}».",
        )
    if intencion is Intencion.SALIDAS_FUERA:
        fecha = periodo.desde if periodo.un_dia and periodo.desde <= contexto.hoy else contexto.hoy
        fuera, pendientes = await consultas.salidas(fecha, aula.id if aula else None, grado)
        return _salidas(fuera, pendientes, fecha, contexto.hoy, aula, grado, propias)
    if intencion is Intencion.CASOS_REVISION:
        para_corregir = _CORREGIR.search(normalizar_texto(texto)) is not None
        return _casos(await consultas.casos(), para_corregir)
    if intencion is Intencion.CIERRES_PENDIENTES:
        fecha = periodo.desde if periodo.un_dia else contexto.hoy
        relacion = await consultas.relacion(fecha, aula.id if aula else None, grado)
        return _cierres_del_dia(relacion, fecha, contexto.hoy, aula, corrige)
    if intencion is Intencion.HORARIO and (aula or contexto.aulas):
        elegida = aula or contexto.aulas[0]
        fecha = periodo.desde if periodo.un_dia else contexto.hoy
        return _horario(
            await consultas.horario(elegida.id, fecha), fecha, contexto.hoy, aula, corrige
        )
    if intencion is Intencion.SOLICITUDES_FAMILIA:
        return _solicitudes(await consultas.solicitudes(), texto)
    if intencion is Intencion.INCIDENCIAS:
        return _incidencias(
            await consultas.incidencias(), await consultas.incidencias_lista(), texto
        )
    if intencion is Intencion.PERSONAL:
        return _personal(await consultas.personal())
    if intencion is Intencion.MIS_AULAS:
        return _mis_aulas(await consultas.mis_asignaciones(), contexto)
    if intencion is Intencion.CARNETS_PENDIENTES:
        return await _carnets_pendientes(consultas, contexto, aula, grado)
    if intencion is Intencion.LISTA_ESTUDIANTES:
        # La lista se ve en «Estudiantes», ya filtrada (pedido de la responsable, 02-12-2026);
        # el docente la abre también: la pantalla le muestra solo sus aulas. El número sale de
        # la relación de hoy (los que hoy están en esas aulas).
        relacion = await consultas.relacion(contexto.hoy, aula.id if aula else None, grado)
        por_aula: dict[str, int] = {}
        for fila in relacion.filas:
            por_aula[fila.aula] = por_aula.get(fila.aula, 0) + 1
        parametros: dict[str, object] = {}
        if aula is not None:
            parametros["aula"] = aula.id
        elif grado is not None:
            parametros["grado"] = grado
        alcance = _alcance_texto(aula, grado, propias)
        total = len(relacion.filas)
        return Respuesta(
            tipo="respuesta",
            intencion=intencion,
            texto=f"{alcance}: {_cuantas(total, 'estudiante')}. La lista está en «Estudiantes».",
            lineas=[] if aula else [f"{a}: {n}" for a, n in sorted(por_aula.items())],
            atajos=[
                Atajo(
                    texto="Abrir la lista de estudiantes",
                    ruta=_ruta("/estudiantes", **parametros) if parametros else "/estudiantes",
                )
            ],
        )
    pantalla, ruta = PANTALLAS.get(intencion, ("Inicio", "/"))
    if not corrige and intencion not in PANTALLAS_DEL_DOCENTE:
        # El docente no puede abrir esas pantallas (App.tsx): no se le ofrece un atajo inútil.
        return Respuesta(
            tipo="respuesta",
            intencion=intencion,
            texto=f"Eso se ve en «{pantalla}», que usan el administrador y el auxiliar.",
        )
    return Respuesta(
        tipo="respuesta",
        intencion=intencion,
        texto=f"Eso se ve en «{pantalla}».",
        atajos=[Atajo(texto=f"Abrir «{pantalla}»", ruta=ruta)],
    )


_PANTALLA_CALENDARIO = Atajo(texto="Abrir «Calendario»", ruta="/organizacion/calendario")


def _lista_aulas(nombres: list[str], total: int) -> str:
    return "todas las aulas" if len(nombres) == total else ", ".join(nombres)


def _excepciones_del_dia(dia: DiaCalendario, total: int) -> list[str]:
    """Las excepciones agrupadas por motivo: «Sin clases en 5.º B: Visita de estudios»."""
    grupos: dict[tuple[str | None, str | None, str | None], list[str]] = {}
    for e in dia.excepciones:
        grupos.setdefault((e.tipo, e.motivo, e.hora_interrupcion), []).append(e.aula)
    lineas = []
    for (tipo, motivo, hora), aulas in grupos.items():
        donde = _lista_aulas(aulas, total)
        detalle = f": {motivo}" if motivo else ""
        if tipo == "NO_LECTIVO":
            lineas.append(f"Sin clases en {donde}{detalle}.")
        elif tipo == "INTERRUPCION":
            a_las = f" a las {hora[:5]}" if hora else ""
            lineas.append(f"Clases interrumpidas{a_las} en {donde}{detalle}.")
        elif tipo == "JORNADA_ESPECIAL":
            lineas.append(f"Jornada especial en {donde}{detalle}.")
        else:  # fuera del año escolar
            lineas.append(f"Fuera del año escolar en {donde}.")
    return lineas


def _calendario(
    calendario: CalendarioAulas, periodo: Periodo, corrige: bool, propias: bool
) -> Respuesta:
    atajos = [_PANTALLA_CALENDARIO] if corrige else []
    total = calendario.aulas
    if total == 0 or not calendario.dias:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.CALENDARIO,
            texto="No tienes aulas este año para consultar su calendario.",
        )
    donde = "en tus aulas" if propias else "en la secundaria"
    if periodo.un_dia:
        dia = calendario.dias[0]
        cuando = periodo.texto[:1].upper() + periodo.texto[1:]
        lineas = _excepciones_del_dia(dia, total)
        if dia.lectivas == total:
            texto = f"Sí. {cuando}: hay clases {donde}."
        elif dia.lectivas == 0 and not dia.excepciones:
            texto = f"No. {cuando} no hay clases: no es un día hábil."
        elif dia.lectivas == 0:
            texto = f"No. {cuando} no hay clases {donde}."
        else:
            texto = f"{cuando}: hay clases en {dia.lectivas} de {total} aulas."
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.CALENDARIO,
            texto=texto,
            lineas=lineas,
            atajos=atajos,
        )
    # Un periodo: los días hábiles con algo distinto (sin clases, interrupción, jornada especial).
    lineas = []
    fuera = [
        d.fecha
        for d in calendario.dias
        if d.excepciones and all(e.origen == "FUERA_DEL_ANIO" for e in d.excepciones)
    ]
    for dia in calendario.dias:
        if dia.fecha in fuera:
            continue
        if dia.excepciones:
            for linea in _excepciones_del_dia(dia, total):
                lineas.append(
                    f"{fecha_larga(dia.fecha).capitalize()}: {linea[0].lower()}{linea[1:]}"
                )
    # Los días fuera del año escolar, en una sola línea (no uno por día).
    if fuera and fuera[0] > calendario.dias[0].fecha:
        lineas.append(f"Desde el {fecha_larga(fuera[0])}: terminó el año escolar.")
    elif fuera:
        lineas.insert(0, f"Hasta el {fecha_larga(fuera[-1])}: el año escolar aún no empieza.")
    cuando = periodo.texto[:1].upper() + periodo.texto[1:]
    if not lineas:
        texto = f"{cuando}: clases normales {donde}, sin feriados ni cambios."
    else:
        texto = f"{cuando}, días con cambios {donde}:"
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.CALENDARIO,
        texto=texto,
        lineas=_recortar(lineas),
        atajos=atajos,
    )


_TIPOS_ALERTA = {
    "FALTAS": "más faltas de lo habitual",
    "TARDANZAS": "más tardanzas de lo habitual",
    "RACHA_FALTAS": "racha de faltas",
    "AULA_FALTAS": "caída del aula",
    # Patrones (F18, solo demostración).
    "DIA_FALTAS": "faltas en un día de la semana",
    "DIA_TARDANZAS": "tardanzas en un día de la semana",
    "FALTAN_JUNTOS": "faltan juntos",
}


def _alertas(
    bandeja: Bandeja, estudiante_id: UUID | None, aula: AulaVisible | None, grado: int | None = None
) -> Respuesta:
    atajos = [Atajo(texto="Ver alertas de asistencia", ruta="/asistencia/alertas")]
    if estudiante_id is not None:
        if not bandeja.filas:
            texto = "No tiene alertas abiertas."
        else:
            e = bandeja.filas[0].estudiante
            quien = f"{e.apellidos}, {e.nombres}" if e else "Tiene"
            texto = f"{quien}: {_cuantas(len(bandeja.filas), 'alerta abierta')}."
        lineas = [
            f"{_TIPOS_ALERTA[a.tipo].capitalize()} (nivel {a.nivel.lower()}): {a.explicacion}"
            for a in bandeja.filas
        ]
        if bandeja.filas:
            atajos.insert(
                0, Atajo(texto="Ver la alerta", ruta=f"/asistencia/alertas/{bandeja.filas[0].id}")
            )
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.ALERTAS,
            texto=texto
            + (" Pega su explicación aquí si quieres que te la explique." if lineas else ""),
            lineas=lineas,
            atajos=atajos,
        )
    donde = f" en {aula.nombre}" if aula else f" en {grado}.º" if grado else ""
    if bandeja.total == 0:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.ALERTAS,
            texto=f"No hay alertas abiertas{donde}: nadie se sale de lo habitual.",
            atajos=atajos,
        )
    altas = sum(1 for a in bandeja.filas if a.nivel == "ALTA")
    lineas = []
    for a in bandeja.filas:
        if a.estudiante is not None:
            quien = f"{a.estudiante.apellidos}, {a.estudiante.nombres} — {a.aula.nombre}"
        else:
            quien = a.aula.nombre
        lineas.append(f"{quien}: {_TIPOS_ALERTA[a.tipo]} (nivel {a.nivel.lower()})")
    texto = (
        f"Necesitan seguimiento{donde}: {_cuantas(bandeja.total, 'alerta abierta')}"
        + (
            ""
            if not altas
            else f", {altas} de nivel alto"
            if bandeja.total <= len(bandeja.filas)
            else f", {altas} de nivel alto entre las {len(bandeja.filas)} primeras"
        )
        + "."
        + " Una alerta es una señal para revisar, no una sanción."
    )
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.ALERTAS,
        texto=texto,
        lineas=_recortar(lineas, bandeja.total),
        atajos=atajos,
    )


_BANDEJA_VACIA = Bandeja(total=0, abiertas=0, limite=0, desplazamiento=0, filas=[])
_JUNTOS = re.compile(r"\b(junt[oa]s?|compan\w*|con quien\w*|pareja\w*|grupo\w*|amig\w*)\b")
_TARDE = re.compile(r"\b(tard\w*|tardanza\w*|tardon\w*)\b")
_FALTA = re.compile(r"\b(falt\w*|inasist\w*|no (viene|vienen|va|van))\b")
_DIA_PATRON = re.compile(
    r"\b(?:de \d+ )?(lunes|martes|miercoles|miércoles|jueves|viernes)\b", re.IGNORECASE
)


def _tipos_patron(texto: str) -> tuple[str, ...]:
    """«¿Quiénes faltan juntos?» → solo FALTAN_JUNTOS; «¿quién llega tarde los lunes?» → solo
    tardanzas; si no se distingue, los tres tipos."""
    t = normalizar_texto(texto)
    if _JUNTOS.search(t):
        return ("FALTAN_JUNTOS",)
    tarde, falta = bool(_TARDE.search(t)), bool(_FALTA.search(t))
    if tarde and not falta:
        return ("DIA_TARDANZAS",)
    if falta and not tarde and _DIA_PATRON.search(t):
        return ("DIA_FALTAS",)
    return ("DIA_FALTAS", "DIA_TARDANZAS", "FALTAN_JUNTOS")


def _aulas_de(aula: AulaVisible | None, grado: int | None, contexto: Contexto) -> list[UUID | None]:
    """Con qué aulas se pregunta a la base. Varias consultas no aceptan el grado (alertas,
    justificaciones): antes se pedía toda la secundaria y se filtraba una lista ya cortada
    (10 patrones por tipo, 50 rachas), o el grado se ignoraba. Ahora se pide aula por aula."""
    if aula is not None:
        return [aula.id]
    if grado is None:
        return [None]
    return [a.id for a in contexto.aulas if a.grado == grado]


def _unir_bandejas(bandejas: Sequence[Bandeja]) -> Bandeja:
    if len(bandejas) == 1:
        return bandejas[0]
    return Bandeja(
        total=sum(b.total for b in bandejas),
        abiertas=sum(b.abiertas for b in bandejas),
        limite=sum(b.limite for b in bandejas),
        desplazamiento=0,
        filas=[a for b in bandejas for a in b.filas],
    )


async def _justificaciones_de(
    desde: date, hasta: date, aulas: list[UUID | None], consultas: Consultas
) -> PaginaJustificaciones:
    paginas = await asyncio.gather(*(consultas.justificaciones(desde, hasta, a) for a in aulas))
    if len(paginas) == 1:
        return paginas[0]
    return PaginaJustificaciones(
        total=sum(p.total for p in paginas),
        limite=sum(p.limite for p in paginas),
        desplazamiento=0,
        filas=[j for p in paginas for j in p.filas],
    )


def _del_grado(nombre_aula: str, grado: int | None) -> bool:
    return grado is None or nombre_aula.startswith(f"{grado}.º")


def _patrones(
    por_tipo: dict[str, Bandeja],
    estudiante_id: UUID | None,
    aula: AulaVisible | None,
    grado: int | None,
    companeros: dict[UUID, list[str]],
) -> Respuesta:
    atajos = [
        Atajo(texto="Ver alertas de asistencia", ruta="/asistencia/alertas"),
        Atajo(texto="Abrir «Alertas de asistencia» en la ayuda", ruta="/ayuda/alertas"),
    ]
    filas = [a for b in por_tipo.values() for a in b.filas if _del_grado(a.aula.nombre, grado)]
    total = sum(b.total for b in por_tipo.values())
    solo = list(por_tipo)
    que = (
        "nadie falta junto con otro compañero de forma repetida"
        if solo == ["FALTAN_JUNTOS"]
        else "no hay faltas ni tardanzas concentradas en un día de la semana"
        if "FALTAN_JUNTOS" not in solo
        else "no hay patrones de asistencia abiertos"
    )
    if estudiante_id is not None:
        if not filas:
            return Respuesta(
                tipo="respuesta",
                intencion=Intencion.PATRONES,
                texto=f"No tiene patrones abiertos: {que}.",
                atajos=atajos,
            )
        e = filas[0].estudiante
        quien = f"{e.apellidos}, {e.nombres}" if e else "Tiene"
        lineas: list[str] = []
        for a in filas:
            lineas.append(f"{_TIPOS_ALERTA[a.tipo].capitalize()}: {a.explicacion}")
            if a.id in companeros:
                lineas.append("Falta junto con: " + "; ".join(companeros[a.id]) + ".")
        atajos.insert(0, Atajo(texto="Ver la alerta", ruta=f"/asistencia/alertas/{filas[0].id}"))
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.PATRONES,
            texto=f"{quien}: {_cuantas(len(filas), 'patrón abierto')}."
            + " Un patrón es una regularidad para conversar, no una sanción.",
            lineas=lineas,
            atajos=atajos,
        )
    donde = f" en {aula.nombre}" if aula else f" en {grado}.º" if grado else ""
    if total == 0:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.PATRONES,
            texto=f"Sin patrones{donde}: {que}.",
            atajos=atajos,
        )
    lineas = []
    for a in filas:
        if a.estudiante is None:
            continue
        quien = f"{a.estudiante.apellidos}, {a.estudiante.nombres} — {a.aula.nombre}"
        dia = _DIA_PATRON.search(a.explicacion) if a.tipo != "FALTAN_JUNTOS" else None
        if dia is not None:
            que_hace = "falta" if a.tipo == "DIA_FALTAS" else "llega tarde"
            lineas.append(f"{quien}: {que_hace} los {dia.group(1).lower()}")
        else:
            lineas.append(f"{quien}: {_TIPOS_ALERTA[a.tipo]}")
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.PATRONES,
        texto=f"Patrones de asistencia{donde}: {_cuantas(total, 'alerta abierta')}."
        + " Un patrón es una regularidad para conversar, no una sanción.",
        lineas=_recortar(lineas, total),
        atajos=atajos,
    )


# Las características del modelo de riesgo (F19), como las dice la ficha.
CARACTERISTICA = {
    "f10": "faltas sin justificar en sus últimos 10 días",
    "f20": "faltas sin justificar en sus últimos 20 días",
    "f40": "faltas sin justificar en sus últimos 40 días",
    "racha": "días seguidos con falta sin justificar",
    "t20": "tardanzas en sus últimos 20 días",
    "dias_ultima": "días desde su última falta sin justificar",
    "max_dia": "faltas en su día de la semana más faltado",
    "tasa_aula": "faltas del resto de su aula en los últimos 20 días",
}
AVISO_RIESGO = (
    "Es una estimación de un modelo entrenado con datos simulados: sirve para conversar a "
    "tiempo, no es un diagnóstico ni una sanción."
)
_RIESGO_ATAJOS = [
    Atajo(texto="Ver riesgo estimado", ruta="/asistencia/riesgo"),
    Atajo(texto="Abrir «Riesgo estimado» en la ayuda", ruta="/ayuda/riesgo"),
]


def _factor(f: Factor) -> str:
    """«6 · faltas sin justificar en sus últimos 40 días (sube el riesgo)»."""
    valor = f"{round(f.valor * 100)} %" if f.nombre == "tasa_aula" else f"{f.valor:g}"
    efecto = "sube" if f.efecto == "SUBE" else "baja"
    return f"{valor} · {CARACTERISTICA.get(f.nombre, f.nombre)} ({efecto} el riesgo)"


def _apagada() -> Respuesta:
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.RIESGO,
        texto="La predicción del riesgo está apagada: no hay riesgo estimado que mostrar.",
        atajos=_RIESGO_ATAJOS,
    )


def _riesgo_estudiante(datos: RiesgoEstudiante) -> Respuesta:
    if not datos.activa:
        return _apagada()
    p = datos.prediccion
    if p is None:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.RIESGO,
            texto="Todavía no tiene riesgo estimado: hacen falta 40 días de clase evaluables.",
            atajos=_RIESGO_ATAJOS,
        )
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.RIESGO,
        texto=(
            f"{p.estudiante.apellidos}, {p.estudiante.nombres} — {p.aula.nombre}: riesgo "
            f"{p.nivel.lower()} ({round(p.probabilidad * 100)} %) de acumular 3 o más faltas "
            "sin justificar en los próximos 20 días de clase. Lo que más pesa:"
        ),
        lineas=[*(_factor(f) for f in p.factores), AVISO_RIESGO],
        atajos=[
            Atajo(texto="Abrir la ficha", ruta=f"/estudiantes/{p.estudiante.id}"),
            *_RIESGO_ATAJOS,
        ],
    )


_SOLO_ALTO = re.compile(r"\balt[oa]s?\b")
_SOLO_MEDIO = re.compile(r"\bmedi[oa]s?\b")


def _riesgo(
    lista: ListaRiesgo, aula: AulaVisible | None, grado: int | None, texto: str
) -> Respuesta:
    if not lista.activa:
        return _apagada()
    donde = f" en {aula.nombre}" if aula else f" en {grado}.º" if grado else ""
    del_grado = [f for f in lista.filas if _del_grado(f.aula.nombre, grado)]
    filas = del_grado
    if _SOLO_ALTO.search(texto) and not _SOLO_MEDIO.search(texto):
        filas = [f for f in filas if f.nivel == "ALTO"]
    elif _SOLO_MEDIO.search(texto) and not _SOLO_ALTO.search(texto):
        filas = [f for f in filas if f.nivel == "MEDIO"]
    if grado is None:
        altos, medios = lista.altos, lista.medios
    else:
        altos = sum(1 for f in del_grado if f.nivel == "ALTO")
        medios = sum(1 for f in del_grado if f.nivel == "MEDIO")
    if lista.evaluados == 0:
        texto_respuesta = (
            f"Todavía no hay estudiantes con riesgo estimado{donde}: hacen falta 40 días de "
            "clase evaluables (o no ves ninguna aula de tutoría)."
        )
    elif altos + medios == 0:
        texto_respuesta = f"Nadie en riesgo alto ni medio{donde}."
    else:
        texto_respuesta = (
            f"Riesgo estimado{donde}: {altos} en riesgo alto y {medios} en riesgo medio. "
            + AVISO_RIESGO
        )
    lineas = [
        f"{f.estudiante.apellidos}, {f.estudiante.nombres} — {f.aula.nombre}: "
        f"{f.nivel.lower()} ({round(f.probabilidad * 100)} %)"
        for f in filas
    ]
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.RIESGO,
        texto=texto_respuesta,
        lineas=_recortar(lineas),
        atajos=_RIESGO_ATAJOS,
    )


def _suspendidos(vigentes: SuspensionesVigentes, fecha: date, hoy: date) -> Respuesta:
    cuando = "hoy" if fecha == hoy else f"el {fecha_larga(fecha)}"
    atajos = [Atajo(texto="Ver suspendidos", ruta="/asistencia/suspensiones")]
    if vigentes.total == 0:
        texto = f"No hay estudiantes suspendidos {cuando}."
    else:
        texto = f"{cuando.capitalize()} hay {_cuantas(vigentes.total, 'estudiante suspendido')}."
    lineas = [
        f"{f.estudiante.apellidos}, {f.estudiante.nombres}"
        + (f" — {f.estudiante.aula}" if f.estudiante.aula else "")
        + f": del {f.desde.strftime('%d/%m')} al {f.hasta_efectivo.strftime('%d/%m')}"
        for f in vigentes.filas
    ]
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.SUSPENSIONES,
        texto=texto,
        lineas=_recortar(lineas, vigentes.total),
        atajos=atajos,
    )


def _situacion(situacion: SituacionEstudiante, estudiante_id: UUID, hoy: date) -> Respuesta:
    lineas = []
    if situacion.suspensiones is not None:
        vigente = next(
            (s for s in situacion.suspensiones if s.desde <= hoy <= s.hasta_efectivo), None
        )
        proxima = next((s for s in situacion.suspensiones if s.desde > hoy), None)
        if vigente:
            lineas.append(
                f"Suspensión: suspendido del {vigente.desde.strftime('%d/%m')} al "
                f"{vigente.hasta_efectivo.strftime('%d/%m')}."
            )
        elif proxima:
            lineas.append(
                f"Suspensión: tiene una programada del {proxima.desde.strftime('%d/%m')} al "
                f"{proxima.hasta_efectivo.strftime('%d/%m')}."
            )
        else:
            lineas.append("Suspensión: no tiene una suspensión vigente.")
    if situacion.carnets is not None:
        activo = next((c for c in situacion.carnets if c.estado == "ACTIVA"), None)
        lineas.append(
            f"Carnet: activo, emitido el {activo.emitida_en.strftime('%d/%m/%Y')}."
            if activo
            else "Carnet: no tiene un carnet activo."
        )
    if situacion.apoderados is not None:
        a = situacion.apoderados
        vinculos = (
            "no tiene apoderado vinculado"
            if a.aprobados == 0
            else _cuantas(a.aprobados, "apoderado vinculado")
        )
        pendientes = (
            f" y {_cuantas(a.pendientes, 'solicitud pendiente')}".replace(
                "pendientes", "pendientes"
            )
            if a.pendientes
            else ""
        )
        quienes = f" ({', '.join(situacion.parentescos)})" if situacion.parentescos else ""
        lineas.append(f"Apoderados: {vinculos}{quienes}{pendientes}.")
    if not lineas:
        lineas.append("Tu rol no ve la suspensión, el carnet ni los apoderados.")
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.ESTUDIANTE_SITUACION,
        texto=f"{situacion.nombre}:",
        lineas=lineas,
        atajos=[Atajo(texto="Abrir la ficha", ruta=f"/estudiantes/{estudiante_id}")],
    )


_TIPO_ASIGNACION = {"TUTORIA": "tutor", "CURSO": "docente de curso"}


# Lo que la docente solo ve de su tutoría (Base §5): en un aula de curso, solo el día de hoy.
_SOLO_TUTORIA = frozenset(
    {Intencion.ALERTAS, Intencion.PATRONES, Intencion.RIESGO, Intencion.SIN_APODERADO}
)


def _es_tutoria(aula: AulaVisible, asignaciones: list[AsignacionDocente]) -> bool:
    return any(
        a.aula.id == aula.id and a.tipo == "TUTORIA" and (a.vigente or a.vigente_al_empezar)
        for a in asignaciones
    )


def _mis_aulas(asignaciones: list[AsignacionDocente], contexto: Contexto) -> Respuesta:
    vigentes = [a for a in asignaciones if a.vigente or a.vigente_al_empezar]
    tutorias = sorted({a.aula.nombre for a in vigentes if a.tipo == "TUTORIA"})
    cursos = sorted({a.aula.nombre for a in vigentes if a.tipo != "TUTORIA"} - set(tutorias))
    lineas = []
    if tutorias:
        lineas.append(f"Tutor de: {', '.join(tutorias)}.")
    if cursos:
        lineas.append(f"Docente de curso en: {', '.join(cursos)}.")
    if contexto.visibles is None:
        texto = (
            f"Por tu rol ves todas las aulas del año ({len(contexto.aulas)}): "
            + ", ".join(a.nombre for a in contexto.aulas)
            + "."
        )
    elif vigentes:
        total = len(set(tutorias) | set(cursos))
        texto = f"Tienes {_cuantas(total, 'aula asignada')}."
    else:
        texto = "No tienes aulas asignadas este año. Las asigna el administrador."
    return Respuesta(tipo="respuesta", intencion=Intencion.MIS_AULAS, texto=texto, lineas=lineas)


async def _carnets_pendientes(
    consultas: "Consultas", contexto: Contexto, aula: AulaVisible | None, grado: int | None
) -> Respuesta:
    aulas = [
        a
        for a in contexto.aulas
        if (aula is None or a.id == aula.id) and (grado is None or a.grado == grado)
    ]
    listados = await asyncio.gather(*(consultas.carnets(a.id) for a in aulas))
    vistos = [(a, listado) for a, listado in zip(aulas, listados, strict=True) if listado]
    atajos = [Atajo(texto="Abrir «Carnets»", ruta="/carnets")]
    if not vistos:
        return Respuesta(
            tipo="sin_permiso",
            intencion=Intencion.CARNETS_PENDIENTES,
            texto="Los carnets los ven el administrador, el auxiliar y el tutor de cada aula.",
        )
    sin: list[tuple[str, str]] = []
    for a, listado in vistos:
        for fila in listado.filas:
            if fila.credencial is None or fila.credencial.estado != "ACTIVA":
                sin.append((a.nombre, f"{fila.apellidos}, {fila.nombres}"))
    donde = _alcance_texto(aula, grado, contexto.visibles is not None)
    if len(vistos) < len(aulas):
        # Solo se dice lo que se revisó (el tutor ve los carnets de su tutoría, no los demás).
        donde = ", ".join(a.nombre for a, _ in vistos)
    if not sin:
        texto = f"{donde}: todos tienen su carnet activo."
        lineas: list[str] = []
    else:
        texto = f"{donde}: {_cuantas(len(sin), 'estudiante')} sin carnet activo."
        if aula is not None or len(sin) <= MAX_LINEAS:
            lineas = [f"{nombre} — {nombre_aula}" for nombre_aula, nombre in sin]
        else:
            por: dict[str, int] = {}
            for nombre_aula, _ in sin:
                por[nombre_aula] = por.get(nombre_aula, 0) + 1
            lineas = [f"{nombre_aula}: {n}" for nombre_aula, n in sorted(por.items())]
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.CARNETS_PENDIENTES,
        texto=texto,
        lineas=_recortar(lineas),
        atajos=atajos,
    )


def _cuantas(n: int, palabras: str) -> str:
    """«1 alerta abierta», «2 alertas abiertas» (cada palabra en plural)."""
    if n == 1:
        return f"{n} {palabras}"
    return f"{n} " + " ".join(_plural(p) for p in palabras.split())


def _plural(palabra: str) -> str:
    """Plural del español: vocal + s («falta» → «faltas»), consonante + es («auxiliar» →
    «auxiliares»), z → ces («vez» → «veces»)."""
    if palabra[-1] in "aeiouáéó":
        return palabra + "s"
    if palabra.endswith("z"):
        return palabra[:-1] + "ces"
    # La tilde de la última sílaba se pierde: «justificación» → «justificaciones».
    sin_tilde = {"á": "a", "é": "e", "í": "i", "ó": "o", "ú": "u"}
    if len(palabra) > 2 and palabra[-2] in sin_tilde and palabra[-1] in "ns":
        palabra = palabra[:-2] + sin_tilde[palabra[-2]] + palabra[-1]
    return palabra + "es"


# «¿Algún padre canceló su vínculo?» (prueba de la responsable, 05-12-2026).
_PIDE_BAJAS = re.compile(r"\b(?:cancel\w*|retir\w*|revoc\w*|desvincul\w*|quit\w*|anul\w*)")


def _solicitudes(conteo: ConteoSolicitudes, pregunta: str = "") -> Respuesta:
    partes = [_cuantas(conteo.aprobados, "aprobada"), _cuantas(conteo.rechazados, "rechazada")]
    bajas = bool(_PIDE_BAJAS.search(normalizar_texto(pregunta)))
    if conteo.revocados or bajas:
        partes.append(_cuantas(conteo.revocados, "revocada") + " por el colegio")
    if conteo.retirados or bajas:
        partes.append(_cuantas(conteo.retirados, "retirada") + " por la familia")
    pendientes = (
        "no hay solicitudes pendientes"
        if conteo.pendientes == 0
        else _cuantas(conteo.pendientes, "pendiente") + " por revisar"
    )
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.SOLICITUDES_FAMILIA,
        texto=f"Solicitudes de apoderados: {pendientes}; {', '.join(partes)}.",
        atajos=[Atajo(texto="Abrir «Solicitudes de apoderados»", ruta="/apoderados/solicitudes")],
    )


def _personal(conteo: ConteoPersonal | None) -> Respuesta:
    if conteo is None:
        return Respuesta(
            tipo="sin_permiso",
            intencion=Intencion.PERSONAL,
            texto="Solo el administrador ve cuántas personas del personal hay registradas.",
        )
    roles = [
        f"{conteo.administradores} administrador{'' if conteo.administradores == 1 else 'es'}",
        f"{conteo.auxiliares} auxiliar{'' if conteo.auxiliares == 1 else 'es'}",
        _cuantas(conteo.docentes, "docente"),
    ]
    texto = (
        f"Personal con cuenta activa: {_cuantas(conteo.total, 'persona')} "
        f"({', '.join(roles[:2])} y {roles[2]})."
    )
    if conteo.administradores + conteo.auxiliares + conteo.docentes > conteo.total:
        texto += " Una persona puede tener más de un rol, por eso la suma es mayor."
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.PERSONAL,
        texto=texto,
        atajos=[Atajo(texto="Abrir «Personal»", ruta="/personal")],
    )


_VISTA_INCIDENCIAS = {
    "TODAS": "Incidencias",
    "RECIBIDAS": "Incidencias dirigidas a ti",
    "PROPIAS": "Incidencias que reportaste",
}


def _incidencias(
    conteo: ConteoIncidencias, lista: "list[dict[str, Any]] | None" = None, pregunta: str = ""
) -> Respuesta:
    if lista and pregunta:
        # «¿A qué estudiante reportó Rosa María?»: las de esa persona, en cualquier estado.
        autores = {
            str(i["autor_id"]): str(i.get("autor") or "") for i in lista if i.get("autor_id")
        }
        nombradas = {
            str(cuenta)
            for cuenta in _personas_nombradas(
                pregunta, ((UUID(c), nombre, "") for c, nombre in autores.items())
            )
        }
        if nombradas and len(nombradas) <= 2:
            suyas = [i for i in lista if str(i.get("autor_id")) in nombradas]
            quien = " y ".join(autores[c] for c in sorted(nombradas))
            return Respuesta(
                tipo="respuesta",
                intencion=Intencion.INCIDENCIAS,
                texto=f"{quien} reportó {_cuantas(len(suyas), 'incidencia')}:",
                lineas=[_linea_incidencia({**i, "autor": None}) for i in suyas[:15]],
                atajos=[Atajo(texto="Abrir «Incidencias»", ruta="/incidencias")],
            )
    abiertas = [
        _linea_incidencia(i) for i in lista or [] if i.get("estado") in ("PENDIENTE", "EN_ATENCION")
    ]
    cuales = _VISTA_INCIDENCIAS.get(conteo.vista, "Incidencias")
    if conteo.pendientes == 0 and conteo.en_atencion == 0:
        texto = f"{cuales}: no hay pendientes ni en atención."
    else:
        sin_asumir = (
            ""
            if conteo.pendientes == 0
            else " (nadie la asumió todavía)"
            if conteo.pendientes == 1
            else " (nadie las asumió todavía)"
        )
        texto = (
            f"{cuales}: {_cuantas(conteo.pendientes, 'pendiente')}{sin_asumir} y "
            f"{conteo.en_atencion} en atención."
        )
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.INCIDENCIAS,
        texto=texto,
        # Quién la reportó, de qué aula y quién la atiende (pedido de la responsable, 05-12-2026).
        lineas=[
            *abiertas[:10],
            f"Resueltas: {conteo.resueltas}. Canceladas: {conteo.canceladas}.",
        ],
        atajos=[Atajo(texto="Abrir «Incidencias»", ruta="/incidencias")],
    )


def _linea_incidencia(incidencia: "dict[str, Any]") -> str:
    """«04/12 — 1.º A, Comunicación: pendiente; la reportó Rosa Vargas (1 estudiante)»."""
    fecha = str(incidencia.get("fecha") or "")
    estudiantes = int(incidencia.get("estudiantes") or 0)
    estado = str(incidencia.get("estado"))
    linea = (
        f"{fecha[8:10]}/{fecha[5:7]} — {incidencia.get('aula') or 'sin aula'}"
        + (f", {incidencia.get('curso')}" if incidencia.get("curso") else "")
        + f": {_NOMBRE_ESTADO_INCIDENCIA.get(estado, estado)}"
    )
    if incidencia.get("autor"):
        linea += f"; la reportó {incidencia['autor']}"
    if incidencia.get("responsable"):
        linea += f"; la atiende {incidencia['responsable']}"
    nombres = list(incidencia.get("nombres") or [])
    if nombres and len(nombres) <= 3:
        linea += f" — {'; '.join(nombres)}"
    elif estudiantes:
        linea += f" ({_cuantas(estudiantes, 'estudiante')})"
    return linea


def _recortar(lineas: list[str], total: int | None = None) -> list[str]:
    total = len(lineas) if total is None else total
    if total <= MAX_LINEAS:
        return lineas
    return [*lineas[:MAX_LINEAS], f"… y {total - MAX_LINEAS} más."]


def _nombre_fila(fila: FilaRelacion) -> str:
    return f"{fila.apellidos}, {fila.nombres} — {fila.aula}"


_VINIERON = frozenset({"PUNTUAL", "TARDANZA", "TARDANZA_JUSTIFICADA", "PENDIENTE"})
_CON_TARDANZA = frozenset({"TARDANZA", "TARDANZA_JUSTIFICADA"})


def _del_dia(
    intencion: Intencion,
    relacion: RelacionDiaria,
    fecha: date,
    hoy: date,
    aula: AulaVisible | None,
    grado: int | None,
    corrige: bool,
    propias: bool = False,
) -> Respuesta:
    cuando = f"hoy, {fecha_larga(fecha)}" if fecha == hoy else fecha_larga(fecha)
    donde = _alcance_texto(aula, grado, propias)
    if relacion.aulas and not any(a.lectivo for a in relacion.aulas):
        return Respuesta(
            tipo="respuesta", intencion=intencion, texto=f"{donde}, {cuando}: no hubo clases."
        )
    faltas = [f for f in relacion.filas if f.estado == "FALTA"]
    sin_registro = [f for f in relacion.filas if f.estado == "SIN_INGRESO"]
    abiertas = [a.aula for a in relacion.aulas if a.lectivo and not a.cerrada]
    aviso = (
        f" El día no está cerrado en {_cuantas(len(abiertas), 'aula')}:"
        + (
            f" {len(sin_registro)} sin registro todavía no cuentan como falta."
            if intencion is not Intencion.FALTAS_CUANTAS
            else " los que están sin registro todavía no cuentan como falta."
        )
        if sin_registro and abiertas
        else ""
    )
    estado = {
        Intencion.FALTAS_QUIENES: "FALTA",
        Intencion.TARDANZAS_QUIENES: "TARDANZA",
        Intencion.SIN_REGISTRO: "SIN_INGRESO",
    }.get(intencion)
    atajos = [
        Atajo(texto="Abrir la relación diaria", ruta=_ruta_relacion(fecha, aula, grado, estado))
    ]
    if intencion is Intencion.FALTAS_CUANTAS:
        lineas: list[str] = []
        if aula is None:
            por: dict[str, int] = {}
            for fila in faltas:
                clave = fila.aula if grado is not None else f"{fila.grado}.º"
                por[clave] = por.get(clave, 0) + 1
            lineas = [f"{clave}: {n}" for clave, n in sorted(por.items())]
        # Las cifras cuadran con el total (hallazgo 23, 12-12-2026): «vinieron» incluye a quien
        # vino sin puntualidad calculada (PENDIENTE, decisión de la responsable) y se dicen
        # también las faltas justificadas y los que siguen sin registro.
        vinieron = [f for f in relacion.filas if f.estado in _VINIERON]
        llegaron_tarde = sum(1 for f in vinieron if f.estado in _CON_TARDANZA)
        justificadas = sum(1 for f in relacion.filas if f.estado == "JUSTIFICADA")
        total = sum(1 for f in relacion.filas if f.estado != "NO_LECTIVO")
        con_tardanza = f" ({llegaron_tarde} con tardanza)" if llegaron_tarde else ""
        con_justificadas = f" (y {justificadas} con falta justificada)" if justificadas else ""
        sin_registrar = f" ({len(sin_registro)} sin registro)" if sin_registro else ""
        texto = (
            f"{donde}, {cuando}: {'por ahora ' if aviso else ''}vinieron {len(vinieron)}"
            f"{con_tardanza} y faltaron {len(faltas)}{con_justificadas},"
            f" de {_cuantas(total, 'estudiante')}{sin_registrar}.{aviso}"
        )
        return Respuesta(
            tipo="respuesta", intencion=intencion, texto=texto, lineas=lineas, atajos=atajos
        )
    if intencion is Intencion.SIN_REGISTRO:
        texto = (
            f"{donde}, {cuando}: {_cuantas(len(sin_registro), 'estudiante')} sin registro todavía."
            if sin_registro
            else f"{donde}, {cuando}: todos tienen registro."
        )
        if sin_registro and corrige:
            atajos.append(Atajo(texto="Registrar a mano", ruta="/asistencia/manual"))
        return Respuesta(
            tipo="respuesta",
            intencion=intencion,
            texto=texto,
            lineas=_recortar([_nombre_fila(f) for f in sin_registro]),
            atajos=atajos,
        )
    if intencion is Intencion.TARDANZAS_QUIENES:
        tarde = [f for f in relacion.filas if f.estado in ("TARDANZA", "TARDANZA_JUSTIFICADA")]
        lineas = []
        for fila in tarde:
            hora = (fila.ingreso or {}).get("hora")
            justificada = " (justificada)" if fila.estado == "TARDANZA_JUSTIFICADA" else ""
            lineas.append(
                f"{_nombre_fila(fila)}{f' — {str(hora)[:5]}' if hora else ''}{justificada}"
            )
        texto = (
            f"{donde}, {cuando}: {len(tarde)} tardanza{'s' if len(tarde) != 1 else ''}."
            if tarde
            else f"{donde}, {cuando}: nadie llegó tarde."
        )
        return Respuesta(
            tipo="respuesta",
            intencion=intencion,
            texto=texto,
            lineas=_recortar(lineas),
            atajos=atajos,
        )
    # Faltas: quiénes.
    if corrige:
        atajos += [
            Atajo(
                texto=f"Justificar o corregir: {f.apellidos}, {f.nombres}",
                ruta=_ruta(
                    "/asistencia/correccion", estudiante=f.estudiante_id, fecha=fecha.isoformat()
                ),
            )
            for f in faltas[:5]
        ]
    texto = (
        f"{donde}, {cuando}: {len(faltas)} falta{'s' if len(faltas) != 1 else ''}.{aviso}"
        if faltas
        else f"{donde}, {cuando}: no hay faltas.{aviso}"
    )
    return Respuesta(
        tipo="respuesta",
        intencion=intencion,
        texto=texto,
        lineas=_recortar([_nombre_fila(f) for f in faltas]),
        atajos=atajos,
    )


def _valor(conteo: Conteo, indicador: Indicador) -> float:
    if indicador is Indicador.TARDANZAS:
        return conteo.tardanzas + conteo.tardanzas_justificadas
    if indicador is Indicador.JUSTIFICADAS:
        return conteo.justificadas
    if indicador is Indicador.ASISTENCIA:
        return conteo.porcentaje if conteo.porcentaje is not None else -1
    return conteo.faltas


def _resumen(conteo: Conteo) -> str:
    porcentaje = (
        "sin días evaluables"
        if conteo.porcentaje is None
        else f"{conteo.porcentaje:.0f} % de asistencia"
    )
    return (
        f"{conteo.faltas} faltas, {conteo.justificadas} justificadas, "
        f"{conteo.tardanzas + conteo.tardanzas_justificadas} tardanzas; {porcentaje}"
    )


_VIGENTES = re.compile(r"\b(?:activ[oa]s?|vigentes?|en curso|que siguen|corriendo)\b")
_PIDE_PORCENTAJE = re.compile(r"\b(?:porcentaje|porciento|por ciento|tasa|proporcion)\b|%")


# «¿Qué porcentaje de faltas…?» (prueba de la responsable, 05-12-2026): respondía el de
# asistencia. Faltas = sin justificar y justificadas; tardanzas = con y sin justificación.
def _faltas_todas(c: Conteo) -> int:
    return c.faltas + c.justificadas


def _solo_justificadas(c: Conteo) -> int:
    return c.justificadas


def _tardanzas_todas(c: Conteo) -> int:
    return c.tardanzas + c.tardanzas_justificadas


_PORCENTAJE_DE: dict[Indicador, tuple[str, Callable[[Conteo], int]]] = {
    Indicador.FALTAS: ("faltas", _faltas_todas),
    Indicador.JUSTIFICADAS: ("faltas justificadas", _solo_justificadas),
    Indicador.TARDANZAS: ("tardanzas", _tardanzas_todas),
}


def _registros(conteo: Conteo) -> int:
    """Los registros de días ya evaluados (sin los pendientes)."""
    return (
        conteo.puntuales
        + conteo.tardanzas
        + conteo.tardanzas_justificadas
        + conteo.faltas
        + conteo.justificadas
    )


def _por_ciento(parte: int, total: int) -> str:
    return f"{100 * parte / total:.1f}".replace(".", ",") + " %"


def _aviso_sin_cerrar(datos: "Estadisticas") -> str:
    """Las faltas nacen al cerrar el día: con días sin cerrar, la cifra aún puede cambiar."""
    dias = datos.dias_sin_cerrar
    if not dias:
        return ""
    cuales = "1 día sigue sin cerrar" if dias == 1 else f"{dias} días siguen sin cerrar"
    return (
        f" Ojo: {cuales} en ese periodo; ahí todavía no hay faltas, así que la asistencia"
        " puede bajar cuando se cierren."
    )


def _porcentaje(
    intencion: Intencion,
    datos: "Estadisticas",
    indicador: Indicador,
    periodo: Periodo,
    donde: str,
    aula: AulaVisible | None,
    grado: int | None,
) -> Respuesta:
    nombre, cuenta = _PORCENTAJE_DE[indicador]
    total = _registros(datos.total)
    atajos = [Atajo(texto="Ver estadísticas", ruta=_ruta_estadisticas(periodo, aula, grado))]
    if total == 0:
        return Respuesta(
            tipo="respuesta",
            intencion=intencion,
            texto=f"{donde}, {periodo.texto}: todavía no hay días cerrados para calcularlo.",
            atajos=atajos,
        )
    parte = cuenta(datos.total)
    texto = (
        f"{donde}, {periodo.texto}: {_por_ciento(parte, total)} de {nombre}"
        f" ({parte} de {total} registros de asistencia)."
    )
    if indicador is Indicador.FALTAS:
        texto += f" Sin justificar: {_por_ciento(datos.total.faltas, total)}."
    texto += _aviso_sin_cerrar(datos)
    lineas = []
    if aula is None:
        aulas = [a for a in datos.aulas if _registros(a)]
        aulas.sort(key=lambda a: cuenta(a) / _registros(a), reverse=True)
        lineas = [f"{a.aula}: {_por_ciento(cuenta(a), _registros(a))}" for a in aulas[:10]]
    return Respuesta(
        tipo="respuesta", intencion=intencion, texto=texto, lineas=lineas, atajos=atajos
    )


async def _estadisticas(
    intencion: Intencion,
    interpretacion: Interpretacion,
    periodo: Periodo,
    aula: AulaVisible | None,
    grado: int | None,
    consultas: Consultas,
    propias: bool = False,
    pregunta: str = "",
) -> Respuesta:
    alcance: Alcance = "AULA" if aula else "GRADO" if grado else "SECUNDARIA"
    if interpretacion.cuando is None and _PIDE_PORCENTAJE.search(normalizar_texto(pregunta)):
        # «Porcentaje de ausencias de secundaria», sin decir cuándo: el de hoy no tiene días
        # cerrados; se responde el del año (tercera prueba de la responsable, 05-12-2026).
        hoy = periodo.desde
        periodo = Periodo(date(hoy.year, 1, 1), hoy, "en lo que va del año")
    datos = await consultas.estadisticas(
        periodo.desde, periodo.hasta, alcance, aula.id if aula else None, grado
    )
    donde = _alcance_texto(aula, grado, propias)
    if datos.total.porcentaje is None and not datos.total.faltas and not datos.total.pendientes:
        return Respuesta(
            tipo="respuesta",
            intencion=intencion,
            texto=f"{donde}, {periodo.texto}: todavía no hay días cerrados para comparar.",
            atajos=[Atajo(texto="Ver estadísticas", ruta=_ruta_estadisticas(periodo, aula, grado))],
        )
    indicador = interpretacion.indicador or Indicador.FALTAS
    if indicador in _PORCENTAJE_DE and _PIDE_PORCENTAJE.search(normalizar_texto(pregunta)):
        return _porcentaje(intencion, datos, indicador, periodo, donde, aula, grado)
    lineas: list[str] = []
    if alcance != "AULA" and intencion is Intencion.ESTADISTICAS:
        # «¿Qué aula faltó más?»: las aulas ordenadas por el indicador (la asistencia, de menor
        # a mayor).
        descendente = indicador is not Indicador.ASISTENCIA
        ordenadas = sorted(datos.aulas, key=lambda a: _valor(a, indicador), reverse=descendente)
        lineas = [f"{a.aula}: {_resumen(a)}" for a in ordenadas[:10]]
    elif alcance == "SECUNDARIA":
        lineas = [f"{g.grado}.º: {_cuantas(g.faltas, 'falta')}" for g in datos.grados]
    elif alcance == "GRADO":
        lineas = [f"{a.aula}: {_cuantas(a.faltas, 'falta')}" for a in datos.aulas]
    aviso = (
        f" Hay {_cuantas(datos.total.pendientes, 'registro')} de días sin cerrar: aún no cuentan"
        " como falta."
        if datos.total.pendientes
        else ""
    )
    return Respuesta(
        tipo="respuesta",
        intencion=intencion,
        texto=(
            f"{donde}, {periodo.texto}: {_resumen(datos.total)}.{aviso}{_aviso_sin_cerrar(datos)}"
        ),
        lineas=lineas,
        atajos=[Atajo(texto="Ver estadísticas", ruta=_ruta_estadisticas(periodo, aula, grado))],
    )


def _es_un_mes(periodo: Periodo, hoy: date) -> bool:
    """El periodo es un mes de calendario entero (o el mes en curso hasta hoy)."""
    fin = date(
        periodo.desde.year, periodo.desde.month, monthrange(*periodo.desde.timetuple()[:2])[1]
    )
    return (
        periodo.desde.day == 1
        and (periodo.hasta.year, periodo.hasta.month) == (periodo.desde.year, periodo.desde.month)
        and (periodo.hasta == fin or periodo.hasta == hoy)
    )


async def _dias_en(
    estudiante_id: UUID, desde: date, hasta: date, hoy: date, consultas: Consultas
) -> tuple[MesEstudiante, list[DiaEstudiante]]:
    """Los días del estudiante entre dos fechas, sin salir del año escolar ni pasar de hoy
    (la base rechaza un mes de fuera del año: «¿qué días faltó este año?» fallaba por eso).
    Devuelve también el mes actual, que trae el nombre y los límites del año."""
    actual = await consultas.estudiante_mes(estudiante_id, hoy.replace(day=1))
    desde = max(desde, actual.anio.inicio)
    hasta = min(hasta, hoy, actual.anio.fin)
    if desde > hasta:
        return actual, []
    meses = _meses_entre(desde, hasta)
    otros = await asyncio.gather(
        *(consultas.estudiante_mes(estudiante_id, m) for m in meses if m != hoy.replace(day=1))
    )
    por_mes = {m.mes.replace(day=1): m for m in [*otros, actual]}
    dias = [d for m in meses for d in por_mes[m].dias if desde <= d.fecha <= hasta]
    return actual, dias


def _conteo_de(dias: list[DiaEstudiante]) -> ConteoCalendario:
    """El mismo conteo que hace la base (app.conteo_asistencia), sobre unos días concretos."""
    estados = Counter(d.estado for d in dias)
    presentes = estados["PUNTUAL"] + estados["TARDANZA"] + estados["TARDANZA_JUSTIFICADA"]
    evaluables = presentes + estados["FALTA"]
    return ConteoCalendario(
        puntuales=estados["PUNTUAL"],
        tardanzas=estados["TARDANZA"],
        tardanzas_justificadas=estados["TARDANZA_JUSTIFICADA"],
        faltas=estados["FALTA"],
        justificadas=estados["JUSTIFICADA"],
        pendientes=estados["ASISTIO"],
        porcentaje=round(100 * presentes / evaluables, 1) if evaluables else None,
    )


def _mes_estudiante(
    mes: MesEstudiante,
    indicador: Indicador | None,
    periodo: Periodo,
    anual: bool = False,
    conteo: ConteoCalendario | None = None,
) -> Respuesta:
    nombre = f"{mes.estudiante.apellidos}, {mes.estudiante.nombres}"
    r = conteo or (mes.resumen_anio if anual else mes.resumen_mes)
    detalle = {
        Indicador.FALTAS: f"{r.faltas} falta{'s' if r.faltas != 1 else ''} sin justificar",
        Indicador.TARDANZAS: _cuantas(r.tardanzas + r.tardanzas_justificadas, "tardanza"),
        Indicador.JUSTIFICADAS: _cuantas(r.justificadas, "falta justificada"),
        Indicador.ASISTENCIA: "sin días evaluables"
        if r.porcentaje is None
        else f"{r.porcentaje:.0f} % de asistencia",
    }
    texto = (
        f"{nombre}, {periodo.texto}: {detalle[indicador]}."
        if indicador
        else f"{nombre}, {periodo.texto}."
    )
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.ESTUDIANTE_MES,
        texto=texto,
        lineas=[
            f"Puntual: {r.puntuales}",
            f"Tardanzas: {r.tardanzas} (y {r.tardanzas_justificadas} justificadas)",
            f"Faltas: {r.faltas} (y {r.justificadas} justificadas)",
            "Asistencia: "
            + ("sin días evaluables" if r.porcentaje is None else f"{r.porcentaje:.0f} %"),
        ],
        atajos=[Atajo(texto="Ver su calendario", ruta=f"/estudiantes/{mes.estudiante.id}")],
    )


_PIDE_SALIDA = re.compile(r"\b(?:sali\w*|se fue|se retir\w*|se marcho)\b")


def _dia_estudiante(
    mes: MesEstudiante, fecha: date, hoy: date, corrige: bool, pregunta: str = ""
) -> Respuesta:
    nombre = f"{mes.estudiante.apellidos}, {mes.estudiante.nombres}"
    cuando = f"hoy, {fecha_larga(fecha)}" if fecha == hoy else fecha_larga(fecha)
    dia = next((d for d in mes.dias if d.fecha == fecha), None)
    atajos = [Atajo(texto="Ver su calendario", ruta=f"/estudiantes/{mes.estudiante.id}")]
    if dia is None:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.ESTUDIANTE_DIA,
            texto=f"{nombre}: no hay datos de {cuando}.",
            atajos=atajos,
        )
    partes = [ESTADO_DIA.get(dia.estado, dia.estado.lower())]
    if dia.hora_ingreso:
        partes.append(f"llegó a las {dia.hora_ingreso[:5]}")
    if dia.hora_salida:
        partes.append(f"salió a las {dia.hora_salida[:5]}")
    fuera = [m for m in dia.movimientos if m.tipo in ("SALIDA_TEMPORAL", "SALIDA_ANTICIPADA")]
    if fuera:
        partes.append(_cuantas(len(fuera), "salida") + " durante el día")
    if dia.estado == "SIN_REGISTRO" and fecha == hoy:
        partes = ["todavía no marca su ingreso"]
    if _PIDE_SALIDA.search(normalizar_texto(pregunta)) and not dia.hora_salida:
        # «¿A qué hora salió?»: se dice por qué no hay hora (prueba de la responsable, 05-12).
        if dia.estado in ("FALTA", "JUSTIFICADA"):
            partes.append("no vino, así que no tiene salida")
        elif dia.hora_ingreso and fecha == hoy:
            partes.append("todavía no marca su salida")
        elif dia.hora_ingreso:
            partes.append("no tiene salida registrada")
    if corrige and dia.estado in ("FALTA", "TARDANZA", "SIN_REGISTRO"):
        atajos.insert(
            0,
            Atajo(
                texto="Justificar o corregir este día",
                ruta=_ruta(
                    "/asistencia/correccion", estudiante=mes.estudiante.id, fecha=fecha.isoformat()
                ),
            ),
        )
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.ESTUDIANTE_DIA,
        texto=f"{nombre}, {cuando}: {', '.join(partes)}.",
        atajos=atajos,
    )


# ------------------------------------------------------------------ «¿qué mes faltó más?»
_PALABRA_INDICADOR = {
    Indicador.FALTAS: ("faltas", "falta"),
    Indicador.TARDANZAS: ("tardanzas", "tardanza"),
    Indicador.JUSTIFICADAS: ("faltas justificadas", "falta justificada"),
}


def _cuenta_indicador(conteo: Conteo | ConteoCalendario, indicador: Indicador) -> int:
    if indicador is Indicador.TARDANZAS:
        return conteo.tardanzas + conteo.tardanzas_justificadas
    if indicador is Indicador.JUSTIFICADAS:
        return conteo.justificadas
    return conteo.faltas


def _meses_texto(
    quien: str, valores: list[tuple[int, int]], indicador: Indicador
) -> tuple[str, list[str]]:
    """valores: (mes, cuántas) en orden. El texto dice el mes (o meses) con más."""
    plural, singular = _PALABRA_INDICADOR[indicador]
    lineas = [f"{MESES[m - 1].capitalize()}: {_cuantas(n, singular)}" for m, n in valores]
    maximo = max((n for _, n in valores), default=0)
    if maximo == 0:
        return f"{quien}, en lo que va del año: no hay {plural}.", lineas
    cuales = [MESES[m - 1] for m, n in valores if n == maximo]
    if len(cuales) == 1:
        return (
            f"{quien}, en lo que va del año: el mes con más {plural} fue {cuales[0]} ({maximo}).",
            lineas,
        )
    nombres = ", ".join(cuales[:-1]) + f" y {cuales[-1]}"
    return (
        f"{quien}, en lo que va del año: los meses con más {plural} fueron {nombres}"
        f" ({maximo} cada uno).",
        lineas,
    )


async def _meses_estudiante(
    estudiante_id: UUID, indicador: Indicador, hoy: date, consultas: Consultas
) -> Respuesta:
    actual = await consultas.estudiante_mes(estudiante_id, hoy.replace(day=1))
    inicio = max(actual.anio.inicio, date(hoy.year, 1, 1))
    meses = [date(hoy.year, m, 1) for m in range(inicio.month, hoy.month)]
    anteriores = await asyncio.gather(*(consultas.estudiante_mes(estudiante_id, m) for m in meses))
    valores = [
        (mes.mes.month, _cuenta_indicador(mes.resumen_mes, indicador))
        for mes in [*anteriores, actual]
    ]
    nombre = f"{actual.estudiante.apellidos}, {actual.estudiante.nombres}"
    texto, lineas = _meses_texto(nombre, valores, indicador)
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.FALTAS_POR_MES,
        texto=texto,
        lineas=lineas,
        atajos=[Atajo(texto="Ver su calendario", ruta=f"/estudiantes/{estudiante_id}")],
    )


async def _meses_general(
    indicador: Indicador,
    aula: AulaVisible | None,
    grado: int | None,
    hoy: date,
    consultas: Consultas,
    propias: bool,
) -> Respuesta:
    alcance: Alcance = "AULA" if aula else "GRADO" if grado else "SECUNDARIA"
    # Desde el mes en que empezó el año escolar, no desde enero: antes eran hasta 12 consultas
    # de estadísticas, dos o tres de ellas de meses sin clases (hallazgo 24, 12-12-2026).
    limites = await consultas.anio_escolar()
    primero = limites[0].month if limites and limites[0].year == hoy.year else 1
    periodos = [
        (m, date(hoy.year, m, 1), min(hoy, date(hoy.year, m, monthrange(hoy.year, m)[1])))
        for m in range(primero, hoy.month + 1)
    ]
    datos = await asyncio.gather(
        *(
            consultas.estadisticas(desde, hasta, alcance, aula.id if aula else None, grado)
            for _, desde, hasta in periodos
        )
    )
    # Los meses sin días evaluados (antes del inicio de clases) no se muestran.
    valores = [
        (m, _cuenta_indicador(d.total, indicador))
        for (m, _, _), d in zip(periodos, datos, strict=True)
        if d.total.porcentaje is not None or d.total.faltas or d.total.tardanzas
    ]
    texto, lineas = _meses_texto(_alcance_texto(aula, grado, propias), valores, indicador)
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.FALTAS_POR_MES,
        texto=texto,
        lineas=lineas,
        atajos=[Atajo(texto="Ver estadísticas", ruta="/reportes/estadisticas")],
    )


# ------------------------------------------------------------------ cierres del día y horario
def _cierres_del_dia(
    relacion: RelacionDiaria, fecha: date, hoy: date, aula: AulaVisible | None, corrige: bool
) -> Respuesta:
    """«¿Está cerrada 3.º A?», «¿qué aulas no están cerradas?»: el cierre del día por aula."""
    dia = "hoy, " + fecha_larga(fecha) if fecha == hoy else fecha_larga(fecha)
    lectivas = [a for a in relacion.aulas if a.lectivo and (aula is None or a.aula_id == aula.id)]
    abiertas = [a for a in lectivas if not a.cerrada]
    atajos = [Atajo(texto="Abrir «Cerrar el día»", ruta="/asistencia/cierre")] if corrige else []
    if not lectivas:
        texto = f"{dia.capitalize()} no hubo clases: no hay nada que cerrar."
    elif aula is not None:
        estado = "ya está cerrado" if not abiertas else "todavía no está cerrado"
        texto = f"{aula.nombre}, {dia}: el día {estado}."
    elif not abiertas:
        texto = f"{dia.capitalize()}: todas las aulas cerraron el día ({len(lectivas)})."
    else:
        texto = (
            f"{dia.capitalize()}: {_cuantas(len(abiertas), 'aula')} sin cerrar el día"
            f" de {len(lectivas)}."
        )
        if fecha == hoy:
            texto += " Se cierra al final de la jornada (o lo hace el cierre automático)."
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.CIERRES_PENDIENTES,
        texto=texto,
        lineas=[a.aula for a in abiertas] if aula is None else [],
        atajos=atajos,
    )


def _hora(valor: object) -> str:
    return valor.strftime("%H:%M") if hasattr(valor, "strftime") else "—"


def _horario(
    horario: HorarioEfectivo, fecha: date, hoy: date, aula: AulaVisible | None, corrige: bool
) -> Respuesta:
    """«¿A qué hora es la entrada?», «¿a qué hora termina el día?»: el horario que rige."""
    dia = "hoy" if fecha == hoy else fecha_larga(fecha)
    if horario.entrada is None:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.HORARIO,
            texto=f"No hay un horario vigente para {dia}: sin horario no se registra asistencia.",
            atajos=[Atajo(texto="Abrir «Horarios»", ruta="/organizacion/horarios")]
            if corrige
            else [],
        )
    puntual = "—"
    if horario.tolerancia_minutos is not None:
        base = datetime.combine(fecha, horario.entrada)
        puntual = (base + timedelta(minutes=horario.tolerancia_minutos)).strftime("%H:%M")
    quien = f"de {aula.nombre}" if aula else "general"
    especial = " (excepción de ese día)" if horario.excepcion_id else ""
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.HORARIO,
        texto=f"Horario {quien} de {dia}{especial}:",
        lineas=[
            f"Se puede marcar desde las {_hora(horario.apertura)}",
            f"Entrada: {_hora(horario.entrada)} (puntual hasta las {puntual})",
            f"Límite del QR: {_hora(horario.limite_qr)}",
            f"Salida: {_hora(horario.salida_regular)} (se puede marcar hasta las "
            f"{_hora(horario.fin_salida)})",
        ],
        atajos=[Atajo(texto="Abrir «Horarios»", ruta="/organizacion/horarios")] if corrige else [],
    )


# ------------------------------------------------------------------ salidas y casos
_TIPO_CASO = {
    "INCORPORACION_RETROACTIVA": "incorporación con fecha pasada",
    "SUSPENSION_RETROACTIVA": "suspensión con fecha pasada",
    "CAMBIO_CALENDARIO": "cambio de calendario",
    "SALIDA_AUTOMATICA_INCIERTA": "salida automática dudosa",
    "CONFLICTO_CIERRE": "conflicto con un cierre",
    "CAMBIO_HORARIO": "horario especial con ingresos ya registrados",
}


def _salidas(
    fuera: FueraAhora,
    pendientes: PendientesSalida,
    fecha: date,
    hoy: date,
    aula: AulaVisible | None,
    grado: int | None,
    propias: bool,
) -> Respuesta:
    """«¿Quiénes están fuera?», «¿quiénes no marcaron salida?»: salidas temporales sin retorno y
    pendientes de salida del día."""
    dia = "hoy, " + fecha_larga(fecha) if fecha == hoy else fecha_larga(fecha)
    donde = _alcance_texto(aula, grado, propias)
    sin_salida = [f for f in pendientes.filas if f.categoria == "SIN_SALIDA"]
    # La consulta de «fuera ahora» no filtra por grado (la de pendientes sí).
    estan_fuera = [f for f in fuera.filas if _del_grado(f.aula, grado)]
    partes = []
    if estan_fuera:
        partes.append(f"{_cuantas(len(estan_fuera), 'estudiante')} fuera sin volver")
    if sin_salida:
        partes.append(f"{_cuantas(len(sin_salida), 'estudiante')} sin salida registrada")
    if not partes:
        texto = f"{donde}, {dia}: nadie está fuera y no hay salidas pendientes."
    else:
        texto = f"{donde}, {dia}: " + " y ".join(partes) + "."
    lineas = [
        f"{f.apellidos}, {f.nombres} — {f.aula}: fuera (volvía a las "
        f"{f.hora_prevista_retorno.strftime('%H:%M')})"
        for f in estan_fuera[:10]
    ] + [f"{f.apellidos}, {f.nombres} — {f.aula}: sin salida" for f in sin_salida[:20]]
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.SALIDAS_FUERA,
        texto=texto,
        lineas=_recortar(lineas, len(fuera.filas) + len(sin_salida)),
        atajos=[
            Atajo(texto="Abrir «Salidas y regresos»", ruta="/asistencia/movimientos"),
            Atajo(texto="Abrir «Sin salida registrada»", ruta="/asistencia/pendientes-salida"),
        ],
    )


_CORREGIR = re.compile(r"\b(?:correg\w*|corrij\w*|correcci\w*)")


def _casos(bandeja: BandejaCasos, para_corregir: bool = False) -> Respuesta:
    """«¿Hay casos en revisión?»: los abiertos, con su tipo. «¿Algún estudiante necesita
    corregir su asistencia?»: lo mismo, dicho así, y el atajo para corregir un día."""
    if not bandeja.abiertos:
        texto = "No hay casos en revisión abiertos."
    else:
        texto = f"{_cuantas(bandeja.abiertos, 'caso')} en revisión por resolver."
    if para_corregir:
        texto = (
            "Lo que el sistema dejó para revisar son los casos en revisión: "
            + texto[0].lower()
            + texto[1:]
            + " Si sabes de un día mal registrado, se corrige en «Corregir asistencia»."
        )
    lineas = []
    for caso in bandeja.filas:
        estudiante = caso.estudiante or {}
        nombre = (
            f"{estudiante.get('apellidos')}, {estudiante.get('nombres')}"
            if estudiante.get("apellidos")
            else "sin estudiante"
        )
        lineas.append(
            f"{_TIPO_CASO.get(caso.tipo, caso.tipo)} — {nombre}"
            + (f" — {caso.aula}" if caso.aula else "")
        )
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.CASOS_REVISION,
        texto=texto,
        lineas=lineas,
        atajos=[Atajo(texto="Abrir «Registros por revisar»", ruta="/asistencia/casos")]
        + (
            [Atajo(texto="Abrir «Corregir asistencia»", ruta="/asistencia/correccion")]
            if para_corregir
            else []
        ),
    )


# ------------------------------------------------------------------ preguntas sobre el personal
_DEL_PERSONAL = frozenset(
    {
        Intencion.PERSONAL,
        Intencion.DOCENTES_AULA,
        Intencion.AULAS_DOCENTE,
        Intencion.ACTIVIDAD_PERSONAL,
    }
)
_SOLO_ADMIN = "Eso lo ve el administrador, en «Personal» y «Docentes y sus aulas»."
_ROL_ES = {"ADMIN": "administrador", "AUXILIAR": "auxiliar", "DOCENTE": "docente"}
_PIDE_ROL = (
    (re.compile(r"\bauxiliar"), "AUXILIAR"),
    (re.compile(r"\b(?:docente|profe|maestr|tutor)"), "DOCENTE"),
    (re.compile(r"\badministrador|\badmin\b"), "ADMIN"),
)


def _palabras_nombre(texto: str) -> set[str]:
    return {p for p in re.findall(r"[a-zñ]+", normalizar_texto(texto)) if len(p) >= 3}


def _personas_nombradas(original: str, personas: Iterable[tuple[UUID, str, str]]) -> list[UUID]:
    """Las cuentas cuyo apellido o nombre aparece en la frase (tolerando un error de tipeo)."""
    palabras = _palabras_nombre(original)
    puntajes: dict[UUID, int] = {}
    for cuenta_id, nombres, apellidos in personas:
        propias = _palabras_nombre(f"{nombres} {apellidos}")
        bien = sum(
            1
            for propia in propias
            if any(
                propia == palabra or (len(propia) >= 5 and _a_un_error_nombre(propia, palabra))
                for palabra in palabras
            )
        )
        if bien:
            puntajes[cuenta_id] = bien
    if not puntajes:
        return []
    mejor = max(puntajes.values())
    return [i for i, n in puntajes.items() if n == mejor]


def _a_un_error_nombre(a: str, b: str) -> bool:
    if abs(len(a) - len(b)) > 1:
        return False
    if len(a) == len(b):
        return sum(x != y for x, y in zip(a, b, strict=True)) == 1
    corta, larga = (a, b) if len(a) < len(b) else (b, a)
    return any(larga[:i] + larga[i + 1 :] == corta for i in range(len(larga)))


async def _del_personal(
    intencion: Intencion,
    interpretacion: Interpretacion,
    periodo: Periodo,
    aula: AulaVisible | None,
    contexto: Contexto,
    consultas: Consultas,
    original: str,
) -> Respuesta:
    """Quién es quién en el personal. La base decide qué ve cada rol (la lista y las
    asignaciones, solo el administrador; la actividad, el administrador o el auxiliar)."""
    if intencion is Intencion.ACTIVIDAD_PERSONAL:
        actividad = await consultas.actividad(periodo.desde, min(periodo.hasta, contexto.hoy))
        if actividad is None:
            return Respuesta(
                tipo="respuesta",
                intencion=intencion,
                texto="Eso lo ven el administrador y el auxiliar, en «Actividad del personal».",
            )
        return _actividad(actividad, periodo, original)
    if intencion is Intencion.PERSONAL and re.search(
        r"\bcuant[oa]s?\b", normalizar_texto(original)
    ):
        # «¿Cuántos docentes hay?»: el conteo por rol de siempre.
        return _personal(await consultas.personal())
    if intencion is Intencion.PERSONAL:
        personas = await consultas.personal_lista()
        if personas is None:
            conteo = await consultas.personal()
            texto = (
                _SOLO_ADMIN
                if conteo is None
                else f"Personal con cuenta activa: {_cuantas(conteo.total, 'persona')}."
            )
            return Respuesta(tipo="respuesta", intencion=intencion, texto=texto)
        return _personal_lista(personas, original)
    asignaciones = await consultas.asignaciones(
        aula.id if aula and intencion is Intencion.DOCENTES_AULA else None
    )
    if asignaciones is None:
        return Respuesta(tipo="respuesta", intencion=intencion, texto=_SOLO_ADMIN)
    vigentes = [a for a in asignaciones if a.vigente or a.vigente_al_empezar]
    if intencion is Intencion.DOCENTES_AULA:
        return _docentes_de_aula(vigentes, aula, interpretacion.grado)
    return _aulas_de_docente(vigentes, original)


def _nombre_cuenta(cuenta: object) -> str:
    return f"{getattr(cuenta, 'apellidos', '')}, {getattr(cuenta, 'nombres', '')}"


def _docentes_de_aula(
    asignaciones: list[AsignacionDocente], aula: AulaVisible | None, grado: int | None
) -> Respuesta:
    """«¿Quién es el tutor de 3A?», «¿qué profes enseñan en 2B?»."""
    if grado is not None and aula is None:
        asignaciones = [a for a in asignaciones if a.aula.nombre.startswith(f"{grado}.º")]
    if not asignaciones:
        donde = aula.nombre if aula else "esa aula"
        texto = f"{donde.capitalize()} no tiene docentes asignados este año."
        return Respuesta(tipo="respuesta", intencion=Intencion.DOCENTES_AULA, texto=texto)
    tutorias = [a for a in asignaciones if a.tipo == "TUTORIA"]
    cursos = [a for a in asignaciones if a.tipo != "TUTORIA"]
    if aula is not None:
        tutor = ", ".join(_nombre_cuenta(a.cuenta) for a in tutorias) or "sin tutor asignado"
        texto = f"{aula.nombre}: tutoría de {tutor}."
        lineas = [f"Curso: {_nombre_cuenta(a.cuenta)}" for a in cursos]
    else:
        texto = "Tutores de cada aula este año:"
        lineas = [f"{a.aula.nombre}: {_nombre_cuenta(a.cuenta)}" for a in tutorias]
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.DOCENTES_AULA,
        texto=texto,
        lineas=lineas,
        atajos=[Atajo(texto="Abrir «Docentes y sus aulas»", ruta="/organizacion/docentes")],
    )


def _aulas_de_docente(asignaciones: list[AsignacionDocente], original: str) -> Respuesta:
    """«¿Qué aulas tiene el profe Ramírez?», «¿de qué aula es tutora la profesora Rojas?»."""
    cuentas = {a.cuenta.id: a.cuenta for a in asignaciones}
    nombradas = _personas_nombradas(
        original, ((i, c.nombres, c.apellidos) for i, c in cuentas.items())
    )
    if not nombradas:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.AULAS_DOCENTE,
            texto="¿De qué docente? Escribe su apellido (por ejemplo, «aulas del profe Ramírez»).",
            atajos=[Atajo(texto="Abrir «Docentes y sus aulas»", ruta="/organizacion/docentes")],
        )
    lineas = []
    for cuenta_id in nombradas:
        propias = [a for a in asignaciones if a.cuenta.id == cuenta_id]
        tutor = [a.aula.nombre for a in propias if a.tipo == "TUTORIA"]
        curso = [a.aula.nombre for a in propias if a.tipo != "TUTORIA"]
        partes = []
        if tutor:
            partes.append("tutoría de " + ", ".join(tutor))
        if curso:
            partes.append("curso en " + ", ".join(curso))
        lineas.append(f"{_nombre_cuenta(cuentas[cuenta_id])}: " + "; ".join(partes))
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.AULAS_DOCENTE,
        texto="Aulas asignadas este año:" if len(lineas) > 1 else lineas[0] + ".",
        lineas=lineas if len(lineas) > 1 else [],
        atajos=[Atajo(texto="Abrir «Docentes y sus aulas»", ruta="/organizacion/docentes")],
    )


def _personal_lista(personas: "list[Personal]", original: str) -> Respuesta:
    """Quiénes son (por rol), quién no activó su cuenta y cuándo entró alguien."""
    texto_normal = normalizar_texto(original)
    activas = [p for p in personas if p.estado == "ACTIVA"]
    nombradas = _personas_nombradas(original, ((p.id, p.nombres, p.apellidos) for p in activas))
    atajos = [Atajo(texto="Abrir «Personal»", ruta="/personal")]
    if nombradas and len(nombradas) <= 3:
        lineas = [
            f"{persona.apellidos}, {persona.nombres} "
            f"({', '.join(_ROL_ES.get(r, r) for r in persona.roles)}): {_ingreso(persona)}"
            for persona in (p for p in activas if p.id in nombradas)
        ]
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.PERSONAL,
            texto=lineas[0] + ".",
            lineas=lineas[1:],
            atajos=atajos,
        )
    if re.search(r"\b(?:pendiente|no (?:activ|ingres|entr)|sin activar|invitaci)", texto_normal):
        pendientes = [p for p in activas if p.activacion_pendiente]
        texto = (
            f"{_cuantas(len(pendientes), 'persona')} sin activar su cuenta."
            if pendientes
            else "Todo el personal activó su cuenta."
        )
        lineas = [f"{p.apellidos}, {p.nombres}" for p in pendientes]
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.PERSONAL,
            texto=texto,
            lineas=lineas,
            atajos=atajos,
        )
    rol = next((r for patron, r in _PIDE_ROL if patron.search(texto_normal)), None)
    elegidas = [p for p in activas if rol is None or rol in p.roles]
    nombre_rol = {"ADMIN": "administrador", "AUXILIAR": "auxiliar", "DOCENTE": "docente"}
    cuantas = _cuantas(len(elegidas), nombre_rol[rol] if rol else "persona")
    # «¿Cuándo fue la última conexión del auxiliar?» (prueba de la responsable, 05-12-2026).
    con_ingreso = bool(_PIDE_INGRESO.search(texto_normal))
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.PERSONAL,
        texto=f"Personal con cuenta activa: {cuantas}.",
        lineas=[
            f"{p.apellidos}, {p.nombres} ({', '.join(_ROL_ES.get(r, r) for r in p.roles)})"
            + (f": {_ingreso(p)}" if con_ingreso else "")
            for p in elegidas[:30]
        ],
        atajos=atajos,
    )


_PIDE_INGRESO = re.compile(
    r"\b(?:ultim[oa]s? (?:vez|ingreso|ingresos|conexion|conexiones|acceso|sesion)"
    r"|(?:cuando|a que hora) (?:entro|entraron|ingreso|ingresaron|se conecto|se conectaron)"
    r"|se conect\w*|conectad\w*|ingreso hoy|entro hoy)"
)


def _ingreso(persona: "Personal") -> str:
    if persona.activacion_pendiente:
        return "todavía no activa su cuenta"
    if persona.ultimo_ingreso:
        momento = persona.ultimo_ingreso.astimezone(ZONA_LIMA)
        return f"último ingreso el {momento.strftime('%d/%m/%Y a las %H:%M')}"
    return "aún no ingresa"


def _actividad(actividad: "Actividad", periodo: Periodo, original: str) -> Respuesta:
    """«¿Cuánto registró cada auxiliar esta semana?», «¿quién registró más?»."""
    personas = sorted(
        actividad.personas,
        key=lambda p: p.ingresos_qr + p.ingresos_manuales + p.salidas + p.correcciones,
        reverse=True,
    )
    nombradas = _personas_nombradas(original, ((p.cuenta_id, p.nombre, "") for p in personas))
    if nombradas:
        personas = [p for p in personas if p.cuenta_id in nombradas]
    lineas = [
        f"{p.nombre}: {p.ingresos_qr} ingresos con QR, {p.ingresos_manuales} a mano, "
        f"{p.salidas} salidas, {p.correcciones} correcciones, {p.cierres_diarios} cierres"
        for p in personas[:15]
    ]
    texto = (
        f"Actividad del personal, {periodo.texto}:"
        if lineas
        else f"Nadie registró nada {periodo.texto}."
    )
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.ACTIVIDAD_PERSONAL,
        texto=texto,
        lineas=lineas,
        atajos=[Atajo(texto="Abrir «Actividad del personal»", ruta="/reportes/actividad")],
    )


# ------------------------------------------------------------------ días, última falta y rachas
_ESTADOS_DE = {
    Indicador.FALTAS: ("FALTA", "JUSTIFICADA"),
    Indicador.TARDANZAS: ("TARDANZA", "TARDANZA_JUSTIFICADA"),
    Indicador.JUSTIFICADAS: ("JUSTIFICADA", "TARDANZA_JUSTIFICADA"),
}
_VERBO_DE = {
    Indicador.FALTAS: "faltó",
    Indicador.TARDANZAS: "llegó tarde",
    Indicador.JUSTIFICADAS: "tiene justificación",
}
_DIAS_SEMANA = ("lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo")


def _dia_corto(dia: date) -> str:
    return f"{_DIAS_SEMANA[dia.weekday()]} {dia.day} de {MESES[dia.month - 1]}"


def _meses_entre(desde: date, hasta: date) -> list[date]:
    meses, actual = [], desde.replace(day=1)
    while actual <= hasta:
        meses.append(actual)
        actual = (actual.replace(day=28) + timedelta(days=4)).replace(day=1)
    return meses


async def _dias_del_estudiante(
    estudiante_id: UUID,
    interpretacion: Interpretacion,
    periodo: Periodo,
    hoy: date,
    consultas: Consultas,
) -> Respuesta:
    """«¿Qué días faltó Ana en octubre?»: las fechas, no solo cuántas."""
    indicador = (
        interpretacion.indicador if interpretacion.indicador in _ESTADOS_DE else Indicador.FALTAS
    )
    if interpretacion.cuando is None:
        periodo = Periodo(hoy.replace(day=1), hoy, "este mes")
    actual, del_periodo = await _dias_en(
        estudiante_id, periodo.desde, periodo.hasta, hoy, consultas
    )
    dias = [d for d in del_periodo if d.estado in _ESTADOS_DE[indicador]]
    nombre = f"{actual.estudiante.apellidos}, {actual.estudiante.nombres}"
    verbo = _VERBO_DE[indicador]
    if not dias:
        texto = f"{nombre}, {periodo.texto}: no {verbo} ningún día."
    else:
        texto = f"{nombre}, {periodo.texto}: {verbo} {_cuantas(len(dias), 'día')}."
    lineas = [
        _dia_corto(d.fecha)
        + (
            " (justificada)"
            if d.estado.endswith("JUSTIFICADA") and indicador is not Indicador.JUSTIFICADAS
            else ""
        )
        for d in dias
    ]
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.ESTUDIANTE_DIAS,
        texto=texto,
        lineas=_recortar(lineas),
        atajos=[Atajo(texto="Ver su calendario", ruta=f"/estudiantes/{estudiante_id}")],
    )


async def _ultima_falta(estudiante_id: UUID, hoy: date, consultas: Consultas) -> Respuesta:
    """«¿Cuándo faltó por última vez?», «¿lleva varios días sin venir?»."""
    desde = (hoy.replace(day=1) - timedelta(days=62)).replace(day=1)
    actual, del_periodo = await _dias_en(estudiante_id, desde, hoy, hoy, consultas)
    dias = sorted(del_periodo, key=lambda d: d.fecha)
    lectivos = [
        d for d in dias if d.estado not in ("SIN_CLASES", "FUTURO", "SIN_AULA", "OTRA_AULA")
    ]
    nombre = f"{actual.estudiante.apellidos}, {actual.estudiante.nombres}"
    faltas = [d for d in lectivos if d.estado in ("FALTA", "JUSTIFICADA")]
    # Días seguidos sin venir, contando desde el último día con clases (hoy sin registro cuenta
    # solo si el día ya terminó: aquí no se cuenta).
    seguidos = 0
    for dia in reversed(lectivos):
        if dia.estado == "SIN_REGISTRO" and dia.fecha == hoy:
            continue
        if dia.estado in ("FALTA", "JUSTIFICADA"):
            seguidos += 1
        else:
            break
    if not faltas:
        texto = f"{nombre} no faltó en los últimos tres meses."
    else:
        ultima = faltas[-1]
        texto = f"{nombre} faltó por última vez el {_dia_corto(ultima.fecha)}"
        texto += " (justificada)." if ultima.estado == "JUSTIFICADA" else "."
    if seguidos >= 2:
        texto += f" Lleva {seguidos} días de clase seguidos sin venir."
    elif lectivos and lectivos[-1].estado == "SIN_REGISTRO":
        texto += " Hoy todavía no marca su ingreso."
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.ESTUDIANTE_ULTIMA,
        texto=texto,
        atajos=[Atajo(texto="Ver su calendario", ruta=f"/estudiantes/{estudiante_id}")],
    )


# ------------------------------------------------------------------ apoderados
async def _sin_apoderado(
    texto: str, aula: AulaVisible | None, grado: int | None, consultas: Consultas, propias: bool
) -> Respuesta:
    """«¿Qué estudiantes de 5A no tienen apoderado?», «¿quiénes tienen solicitud pendiente?»."""
    normal = normalizar_texto(texto)
    filtro = "PENDIENTE" if re.search(r"\b(?:pendiente|solicitud|esperando)", normal) else "SIN"
    pagina = await consultas.sin_apoderado(filtro, aula.id if aula else None, grado)
    if pagina is None:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.SIN_APODERADO,
            texto="Los apoderados los ven el administrador, el auxiliar y la tutora o el tutor"
            " del aula.",
        )
    donde = _alcance_texto(aula, grado, propias)
    que = (
        "con solicitud de apoderado pendiente"
        if filtro == "PENDIENTE"
        else "sin apoderado vinculado"
    )
    texto_respuesta = (
        f"{donde}: {_cuantas(pagina.total, 'estudiante')} {que}."
        if pagina.total
        else f"{donde}: ningún estudiante {que}."
    )
    lineas = [
        f"{e.apellidos}, {e.nombres}" + (f" — {e.aula.nombre}" if e.aula and aula is None else "")
        for e in pagina.filas
    ]
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.SIN_APODERADO,
        texto=texto_respuesta,
        lineas=_recortar(lineas, pagina.total),
        atajos=[Atajo(texto="Abrir «Estudiantes»", ruta="/estudiantes")],
    )


# ------------------------------------------------------------------ quién cambió la asistencia
ZONA_LIMA = ZoneInfo("America/Lima")
_ACCIONES_ASISTENCIA = {
    "asistencia.regularizar": "corrigió la asistencia",
    "asistencia.anular_hecho": "anuló un registro",
    "asistencia.anular_ingreso": "anuló el ingreso",
    "asistencia.ingreso_manual": "registró el ingreso a mano",
    "justificacion.registrar": "registró una justificación",
    "justificacion.anular": "anuló una justificación",
}


async def _quien_cambio(
    estudiante_id: UUID,
    interpretacion: Interpretacion,
    periodo: Periodo,
    contexto: Contexto,
    consultas: Consultas,
) -> Respuesta:
    """«¿Quién corrigió (o justificó) la asistencia de Ana el lunes?»: según la auditoría."""
    if interpretacion.cuando is None:
        periodo = Periodo(contexto.hoy - timedelta(days=30), contexto.hoy, "en los últimos 30 días")
    pagina = await consultas.auditoria(periodo.desde, min(periodo.hasta, contexto.hoy))
    if pagina is None:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.QUIEN_CAMBIO,
            texto="Eso lo ve el administrador en la auditoría.",
        )
    nombre = contexto.nombres.get(estudiante_id, "el estudiante").split(" — ")[0]
    apellidos = nombre.split(",")[0].strip().lower()
    clave = str(estudiante_id)
    filas = [
        f
        for f in pagina.filas
        if f.accion in _ACCIONES_ASISTENCIA
        and (
            clave in json.dumps([f.antes, f.despues, f.entidad_id], default=str)
            or (f.objeto or "").lower().startswith(apellidos)
        )
    ]
    propios = _solo_cambios_propios(contexto)
    if not filas:
        texto = (
            f"{nombre}, {periodo.texto}: no corregiste, justificaste ni anulaste su asistencia."
            if propios
            else f"{nombre}, {periodo.texto}: nadie corrigió, justificó ni anuló su asistencia."
        )
    else:
        texto = f"{nombre}, {periodo.texto}: {_cuantas(len(filas), 'cambio')} en su asistencia."
    lineas = [
        f"{f.ocurrido_en.astimezone(ZONA_LIMA).strftime('%d/%m %H:%M')}: {f.actor or 'el sistema'} "
        f"{_ACCIONES_ASISTENCIA[f.accion]}" + (f" — motivo: {f.motivo}" if f.motivo else "")
        for f in filas[:15]
    ]
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.QUIEN_CAMBIO,
        texto=texto,
        lineas=lineas + _avisos_auditoria(pagina, propios),
        atajos=[Atajo(texto="Abrir la auditoría", ruta="/reportes/auditoria")],
    )


def _solo_cambios_propios(contexto: Contexto) -> bool:
    """El auxiliar solo ve en la auditoría lo que hizo él (lo decide la base): la respuesta
    no puede decir «nadie» cuando solo se miraron sus propios cambios."""
    return "ADMIN" not in contexto.roles


def _avisos_auditoria(pagina: "PaginaAuditoria", propios: bool) -> list[str]:
    avisos = []
    if propios:
        avisos.append(
            "Solo se ven tus propios cambios; los de otras personas los ve el administrador."
        )
    if pagina.total > len(pagina.filas):
        avisos.append(
            f"Se revisaron los {len(pagina.filas)} cambios más recientes de {pagina.total}:"
            " para los anteriores, pregunta por menos días o abre la auditoría."
        )
    return avisos


async def _cambios_recientes(
    interpretacion: Interpretacion,
    periodo: Periodo,
    contexto: Contexto,
    consultas: Consultas,
    original: str,
) -> Respuesta:
    """«¿Qué auxiliar hizo un cambio últimamente?», «¿quién corrigió asistencias esta semana?»:
    las correcciones, justificaciones y anulaciones de todos, según la auditoría (prueba de la
    responsable, 05-12-2026). El auxiliar solo ve las suyas: lo decide la base."""
    if interpretacion.cuando is None:
        periodo = Periodo(contexto.hoy - timedelta(days=7), contexto.hoy, "en los últimos 7 días")
    pagina = await consultas.auditoria(periodo.desde, min(periodo.hasta, contexto.hoy))
    atajos = [Atajo(texto="Abrir la auditoría", ruta="/reportes/auditoria")]
    if pagina is None:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.QUIEN_CAMBIO,
            texto="Eso lo ve el administrador en la auditoría.",
        )
    filas = [
        f for f in pagina.filas if f.accion in _ACCIONES_ASISTENCIA and f.tipo_actor == "USUARIO"
    ]
    texto_normal = normalizar_texto(original)
    rol = next((r for patron, r in _PIDE_ROL if patron.search(texto_normal)), None)
    quienes = "nadie"
    if rol is not None:
        personas = await consultas.personal_lista()
        if personas is not None:
            del_rol = {p.id for p in personas if rol in p.roles}
            filas = [f for f in filas if f.actor_id in del_rol]
            quienes = {"ADMIN": "ningún administrador", "AUXILIAR": "ningún auxiliar"}.get(
                rol, "ningún docente"
            )
    propios = _solo_cambios_propios(contexto)
    avisos = _avisos_auditoria(pagina, propios)
    if not filas:
        texto = (
            f"{periodo.texto.capitalize()} no corregiste, justificaste ni anulaste asistencias."
            if propios
            else f"{periodo.texto.capitalize()}, {quienes} corrigió, justificó ni anuló"
            " asistencias."
        )
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.QUIEN_CAMBIO,
            texto=texto,
            lineas=avisos,
            atajos=atajos,
        )
    filas.sort(key=lambda f: f.ocurrido_en, reverse=True)
    # «¿Qué auxiliar…?»: primero quién, con cuántos cambios cada uno.
    por_persona = Counter(f.actor or "alguien" for f in filas)
    quien = "; ".join(f"{n}, {_cuantas(c, 'cambio')}" for n, c in por_persona.most_common(5))
    texto = (
        f"Cambios en la asistencia {periodo.texto}: {_cuantas(len(filas), 'cambio')}"
        f" ({quien})." + (" Los más recientes:" if len(filas) > 10 else "")
    )
    lineas = [
        f"{f.ocurrido_en.astimezone(ZONA_LIMA).strftime('%d/%m %H:%M')}: {f.actor or 'alguien'} "
        f"{_ACCIONES_ASISTENCIA[f.accion]}"
        + (f" de {f.objeto}" if f.objeto else "")
        + (f" — motivo: {f.motivo}" if f.motivo else "")
        for f in filas[:10]
    ]
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.QUIEN_CAMBIO,
        texto=texto,
        lineas=lineas + avisos,
        atajos=atajos,
    )


# ------------------------------------------------------------------ faltas seguidas
# «¿Qué estudiante tiene más de 4 faltas consecutivas?» (prueba de la responsable, 05-12-2026:
# daba el ranking del año). Las rachas son las alertas abiertas de RACHA_FALTAS (F14): cuántos
# días evaluables seguidos lleva faltando sin justificar.
_RACHA = re.compile(
    r"\b(?:seguid[oa]s|consec\w*|corrid[oa]s|de corrido|sin parar|rachas?|al hilo"
    r"|sin venir)\b"
)
_CON_RACHA = frozenset(
    {
        Intencion.RANKING_FALTAS,
        Intencion.FALTAS_QUIENES,
        Intencion.FALTAS_CUANTAS,
        Intencion.ESTADISTICAS,
        Intencion.ALERTAS,
        Intencion.ESTUDIANTE_ULTIMA,
        Intencion.PATRONES,
        Intencion.RIESGO,
    }
)
_MINIMO_RACHA = re.compile(
    r"\b(?:(mas de|mayor a|mayor de|superior a)|(al menos|minimo|por lo menos|desde))?\s*"
    r"(\d{1,2})\s*(o mas)?\s*(?:faltas|dias|inasistencias|veces)\b"
)
_LLEVA = re.compile(r"\bLleva (\d+)")


def _minimo_racha(pregunta: str) -> int:
    """«más de 4» → 5; «4 o más», «al menos 4» o «4 faltas seguidas» → 4; sin número, 1."""
    coincide = _MINIMO_RACHA.search(normalizar_texto(pregunta))
    if coincide is None:
        return 1
    numero = int(coincide.group(3))
    return numero + 1 if coincide.group(1) else numero


async def _rachas(
    pregunta: str,
    aula: AulaVisible | None,
    grado: int | None,
    contexto: Contexto,
    consultas: Consultas,
) -> Respuesta:
    bandeja = _unir_bandejas(
        await asyncio.gather(*(consultas.rachas(a) for a in _aulas_de(aula, grado, contexto)))
    )
    minimo = _minimo_racha(pregunta)
    filas = []
    for alerta in bandeja.filas:
        if alerta.estudiante is None:
            continue
        if grado is not None and not alerta.aula.nombre.startswith(f"{grado}.º"):
            continue
        coincide = _LLEVA.search(alerta.explicacion)
        dias = int(coincide.group(1)) if coincide else 0
        if dias >= minimo:
            filas.append((dias, alerta))
    filas.sort(key=lambda par: par[0], reverse=True)
    donde = aula.nombre if aula else f"{grado}.º grado" if grado else "En la secundaria"
    cuantos = f" de {minimo} o más días" if minimo > 1 else ""
    if filas:
        texto = (
            f"{donde}: {_cuantas(len(filas), 'estudiante')} con una racha actual{cuantos} de"
            " faltas seguidas sin justificar."
        )
    else:
        texto = f"{donde}: nadie lleva ahora una racha{cuantos} de faltas seguidas sin justificar."
    lineas = [
        f"{a.estudiante.apellidos}, {a.estudiante.nombres} — {a.aula.nombre}: "  # type: ignore[union-attr]
        f"{_cuantas(dias, 'día')} seguidos ({a.desde:%d/%m} a {a.hasta:%d/%m})"
        for dias, a in filas[:15]
    ]
    lineas.append(
        "Son las rachas que siguen abiertas (alertas de racha, desde 3 días); las ya terminadas"
        " se ven en el calendario de cada ficha."
    )
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.ALERTAS,
        texto=texto,
        lineas=lineas,
        atajos=[
            Atajo(texto="Ver las alertas de racha", ruta="/asistencia/alertas?tipo=RACHA_FALTAS")
        ],
    )


# ------------------------------------------------------------------ comparar periodos
_ANTERIOR = {
    "hoy": "ayer",
    "esta_semana": "semana_pasada",
    "este_mes": "mes_pasado",
}


def _dos_periodos(cuando: str | None, texto: str, hoy: date) -> tuple[Periodo, Periodo]:
    """El periodo pedido y con cuál se compara: dos meses nombrados, o el anterior."""
    normal = normalizar_texto(texto)
    nombrados = [i + 1 for i, m in enumerate(MESES) if re.search(rf"\b{m}\b", normal)]
    if len(nombrados) >= 2:
        a, b = sorted(nombrados[:2])
        return resolver(f"mes:{b}", hoy), resolver(f"mes:{a}", hoy)
    if cuando is None or (cuando == "mes_pasado" and "este" not in normal):
        cuando = "este_mes" if cuando is None else cuando
    if cuando in _ANTERIOR:
        return resolver(cuando, hoy), resolver(_ANTERIOR[cuando], hoy)
    actual = resolver(cuando, hoy)
    if cuando.startswith("mes:"):
        mes = int(cuando.split(":")[1])
        return actual, resolver(f"mes:{12 if mes == 1 else mes - 1}", hoy)
    if cuando == "mes_pasado":
        anterior = (actual.desde - timedelta(days=1)).replace(day=1)
        return actual, resolver(f"mes:{anterior.month}", hoy)
    dias = (actual.hasta - actual.desde).days + 1
    return actual, Periodo(
        actual.desde - timedelta(days=dias), actual.desde - timedelta(days=1), "el periodo anterior"
    )


async def _comparar(
    interpretacion: Interpretacion,
    texto: str,
    aula: AulaVisible | None,
    grado: int | None,
    estudiante_id: UUID | None,
    contexto: Contexto,
    consultas: Consultas,
    propias: bool,
) -> Respuesta:
    """«¿Faltaron más este mes que el anterior?», «octubre contra noviembre en 3A»."""
    indicador = (
        interpretacion.indicador if interpretacion.indicador in _ESTADOS_DE else Indicador.FALTAS
    )
    actual, anterior = _dos_periodos(interpretacion.cuando, texto, contexto.hoy)
    plural, _ = _PALABRA_INDICADOR[indicador]
    if estudiante_id is not None:
        # Día por día: dos semanas del mismo mes no son «igual» por compartir el total del mes.
        mes_a, dias_a = await _dias_en(
            estudiante_id, actual.desde, actual.hasta, contexto.hoy, consultas
        )
        _, dias_b = await _dias_en(
            estudiante_id, anterior.desde, anterior.hasta, contexto.hoy, consultas
        )
        quien = f"{mes_a.estudiante.apellidos}, {mes_a.estudiante.nombres}"
        a, b = (_cuenta_indicador(_conteo_de(d), indicador) for d in (dias_a, dias_b))
    else:
        alcance: Alcance = "AULA" if aula else "GRADO" if grado else "SECUNDARIA"
        datos_a, datos_b = await asyncio.gather(
            consultas.estadisticas(
                actual.desde, actual.hasta, alcance, aula.id if aula else None, grado
            ),
            consultas.estadisticas(
                anterior.desde, anterior.hasta, alcance, aula.id if aula else None, grado
            ),
        )
        quien = _alcance_texto(aula, grado, propias)
        a, b = (_cuenta_indicador(d.total, indicador) for d in (datos_a, datos_b))
    if a == b:
        veredicto = f"igual que {anterior.texto}"
    elif a > b:
        veredicto = f"{a - b} más que {anterior.texto}"
    else:
        veredicto = f"{b - a} menos que {anterior.texto}"
    # Un periodo que incluye hoy todavía no termina y se compara con uno completo: se avisa.
    aviso = " Ojo: el periodo actual todavía no termina." if actual.hasta >= contexto.hoy else ""
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.COMPARAR_PERIODOS,
        texto=f"{quien}: {actual.texto}, {a} {plural}; {veredicto} ({b}).{aviso}",
        atajos=[Atajo(texto="Ver estadísticas", ruta="/reportes/estadisticas")],
    )


# ------------------------------------------------------------------ permanencias y meses abiertos
_ESTADO_PERMANENCIA = {
    "DENTRO": "sigue en el colegio",
    "VENCIDA": "pasó la hora límite sin salir",
    "SALIO": "ya salió",
}


def _permanencias(
    datos: "dict[str, Any] | None", fecha: date, contexto: Contexto, aula: AulaVisible | None
) -> Respuesta:
    """«¿Quiénes se quedan hoy con permiso?»: las permanencias autorizadas del día."""
    if datos is None:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.PERMANENCIAS,
            texto=(
                "Las permanencias las ven el administrador y el auxiliar, en «Salidas y regresos»."
            ),
        )
    dia = "hoy" if fecha == contexto.hoy else f"el {fecha_larga(fecha)}"
    lineas = []
    for permiso in datos.get("permanencias", []):
        hora = str(permiso.get("hora_limite") or "")[:5]
        motivo = permiso.get("motivo") or "sin motivo"
        for situacion in permiso.get("situacion", []):
            if aula is not None and situacion.get("aula") != aula.nombre:
                continue
            estudiante = UUID(str(situacion["estudiante_id"]))
            nombre = contexto.nombres.get(estudiante, "Estudiante").split(" — ")[0]
            estado = _ESTADO_PERMANENCIA.get(str(situacion.get("estado")), "")
            lineas.append(
                f"{nombre} — {situacion.get('aula') or ''}: hasta las {hora} ({motivo}); {estado}"
            )
    texto = (
        f"{dia.capitalize()} {'hay' if fecha == contexto.hoy else 'hubo'} "
        f"{_cuantas(len(lineas), 'estudiante')} con permanencia."
        if lineas
        else f"{dia.capitalize()} no hay permanencias autorizadas."
    )
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.PERMANENCIAS,
        texto=texto,
        lineas=_recortar(lineas),
        atajos=[Atajo(texto="Abrir «Salidas y regresos»", ruta="/asistencia/movimientos")],
    )


def _meses_abiertos(
    meses: "list[dict[str, Any]] | None", interpretacion: Interpretacion, aula: AulaVisible | None
) -> Respuesta:
    """«¿Qué meses faltan cerrar?», «¿está cerrado octubre en 3A?»."""
    atajos = [Atajo(texto="Abrir «Cerrar el mes»", ruta="/asistencia/cierre-mensual")]
    if meses is None:
        return Respuesta(
            tipo="respuesta",
            intencion=Intencion.MESES_ABIERTOS,
            texto="El cierre mensual lo ven el administrador y el auxiliar.",
        )
    if aula is not None:
        meses = [{**m, "aulas": [a for a in m.get("aulas", []) if a == aula.nombre]} for m in meses]
        meses = [m for m in meses if m["aulas"]]
    pedido = interpretacion.cuando or ""
    if pedido.startswith("mes:") or pedido == "mes_pasado":
        numero = int(pedido.split(":")[1]) if pedido.startswith("mes:") else None
        nombre = MESES[numero - 1] if numero else "el mes pasado"
        abierto = next(
            (m for m in meses if numero is None or str(m["mes"])[5:7] == f"{numero:02d}"), None
        )
        donde = f" en {aula.nombre}" if aula else ""
        texto = (
            f"{nombre.capitalize()}{donde} todavía no está cerrado"
            + (
                f" en {len(abierto['aulas'])} aula(s): " + ", ".join(abierto["aulas"])
                if not aula
                else ""
            )
            + "."
            if abierto
            else f"{nombre.capitalize()}{donde} ya está cerrado."
        )
        return Respuesta(
            tipo="respuesta", intencion=Intencion.MESES_ABIERTOS, texto=texto, atajos=atajos
        )
    if not meses:
        texto = "Todos los meses del año están cerrados" + (f" en {aula.nombre}." if aula else ".")
        return Respuesta(
            tipo="respuesta", intencion=Intencion.MESES_ABIERTOS, texto=texto, atajos=atajos
        )
    lineas = [
        f"{MESES[int(str(m['mes'])[5:7]) - 1].capitalize()}: " + ", ".join(m.get("aulas", []))
        for m in meses
    ]
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.MESES_ABIERTOS,
        texto=f"{_cuantas(len(meses), 'mes')} sin cerrar"
        + (f" en {aula.nombre}:" if aula else ":"),
        lineas=lineas,
        atajos=atajos,
    )


# ------------------------------------------------------------------ incidencias con detalle
_NOMBRE_ESTADO_INCIDENCIA = {
    "PENDIENTE": "pendiente",
    "EN_ATENCION": "en atención",
    "RESUELTA": "resuelta",
    "CANCELADA": "cancelada",
}


def _incidencias_detalle(
    incidencias: "list[dict[str, Any]]", aula: AulaVisible | None, texto: str
) -> Respuesta:
    """«Incidencias pendientes de 3B»: por aula y estado (sin observaciones ni nombres)."""
    normal = normalizar_texto(texto)
    estados = None
    if re.search(r"\b(?:pendiente|sin atender|abiert)", normal):
        estados = {"PENDIENTE"}
    elif re.search(r"\batencion|atendiendo", normal):
        estados = {"EN_ATENCION"}
    elif re.search(r"\bresuelt", normal):
        estados = {"RESUELTA"}
    elif re.search(r"\bcancelad", normal):
        estados = {"CANCELADA"}
    filas = [
        i
        for i in incidencias
        if (estados is None or i.get("estado") in estados)
        and (aula is None or i.get("aula") == aula.nombre)
    ]
    que = " y ".join(_NOMBRE_ESTADO_INCIDENCIA[e] for e in estados) if estados else ""
    donde = f" de {aula.nombre}" if aula else ""
    texto_respuesta = (
        f"{_cuantas(len(filas), 'incidencia')}{(' ' + que) if que else ''}{donde}."
        if filas
        else f"No hay incidencias{(' ' + que + 's') if que else ''}{donde}."
    )
    lineas = [_linea_incidencia(i) for i in filas[:15]]
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.INCIDENCIAS,
        texto=texto_respuesta,
        lineas=lineas,
        atajos=[Atajo(texto="Abrir «Incidencias»", ruta="/incidencias")],
    )


# ------------------------------------------------------------------ días de clase y feriados
_CUANTOS_DIAS = re.compile(r"\bcuant[oa]s dias\b|\bdias (?:de clase|lectivos|habiles)")
_PROXIMO_FERIADO = re.compile(
    r"\b(?:proximo|siguiente|cuando es el|cuando hay(?: un)?)\s+"
    r"(?:feriado|dia (?:libre|sin clases|no laborable)|puente)"
)


async def _dias_de_clase(periodo: Periodo, contexto: Contexto, consultas: Consultas) -> Respuesta:
    """«¿Cuántos días de clase hubo en noviembre?»."""
    if (periodo.hasta - periodo.desde).days > 31:
        periodo = Periodo(contexto.hoy.replace(day=1), contexto.hoy, "este mes")
    calendario = await consultas.calendario(periodo.desde, periodo.hasta)
    lectivos = [d for d in calendario.dias if d.lectivas > 0]
    pasados = [d for d in lectivos if d.fecha <= contexto.hoy]
    texto = f"{periodo.texto.capitalize()}: {_cuantas(len(lectivos), 'día')} de clase"
    if len(pasados) != len(lectivos):
        texto += f" ({len(pasados)} ya pasaron)"
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.CALENDARIO,
        texto=texto + ".",
        atajos=[_PANTALLA_CALENDARIO],
    )


# «¿Qué días no habrá clases?», «¿qué feriados hay en diciembre?» (prueba de la responsable,
# 05-12-2026: respondía solo por hoy).
_LISTA_SIN_CLASES = re.compile(
    r"\b(?:que|cuales|cuantos) dias\b.*\b(?:no (?:hay|habra|abra|hubo|habran|tendremos|tenemos"
    r"|tienen|van a tener) clases?|son feriados?|estan en feriado|de feriado|feriados?|libres"
    r"|sin clases?|no laborables?)\b"
    r"|\b(?:que|cuales|cuantos|hay) (?:son (?:los )?)?(?:feriados|dias feriados|dias libres"
    r"|dias sin clases|dias no laborables)\b"
    r"|\b(?:lista|calendario) de (?:feriados|dias sin clases)\b"
)


async def _dias_sin_clases(contexto: Contexto, consultas: Consultas) -> Respuesta:
    """De hoy al fin del año escolar (hasta 120 días): los días de lunes a viernes sin clases o
    con cambios, como el calendario de un periodo."""
    lineas: list[str] = []
    desde, fin = contexto.hoy, contexto.hoy + timedelta(days=120)
    terminado = False
    while desde <= fin and not terminado:  # la consulta acepta hasta 31 días
        hasta = min(desde + timedelta(days=30), fin)
        calendario = await consultas.calendario(desde, hasta)
        for dia in calendario.dias:
            if any(e.origen == "FUERA_DEL_ANIO" for e in dia.excepciones):
                lineas.append(f"Desde el {fecha_larga(dia.fecha)}: terminó el año escolar.")
                terminado = True
                break
            if dia.fecha.weekday() >= 5 or not dia.excepciones:
                continue
            for linea in _excepciones_del_dia(dia, calendario.aulas):
                lineas.append(
                    f"{fecha_larga(dia.fecha).capitalize()}: {linea[0].lower()}{linea[1:]}"
                )
        desde = hasta + timedelta(days=1)
    texto = (
        "De hoy en adelante, días de lunes a viernes sin clases o con cambios:"
        if lineas
        else "De hoy en adelante no hay feriados ni cambios en los próximos cuatro meses."
    )
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.CALENDARIO,
        texto=texto,
        lineas=_recortar(lineas),
        atajos=[_PANTALLA_CALENDARIO],
    )


async def _proximo_sin_clases(contexto: Contexto, consultas: Consultas) -> Respuesta:
    """«¿Cuándo es el próximo feriado?»: el próximo día de semana sin clases (60 días)."""
    desde = contexto.hoy + timedelta(days=1)
    for _ in range(2):
        hasta = desde + timedelta(days=30)
        calendario = await consultas.calendario(desde, hasta)
        for dia in calendario.dias:
            if dia.fecha.weekday() < 5 and dia.lectivas == 0:
                motivo = next((e.motivo for e in dia.excepciones if e.motivo), None)
                texto = f"El próximo día sin clases es el {_dia_corto(dia.fecha)}" + (
                    f" ({motivo})." if motivo else "."
                )
                return Respuesta(
                    tipo="respuesta",
                    intencion=Intencion.CALENDARIO,
                    texto=texto,
                    atajos=[_PANTALLA_CALENDARIO],
                )
        desde = hasta + timedelta(days=1)
    return Respuesta(
        tipo="respuesta",
        intencion=Intencion.CALENDARIO,
        texto="No hay días sin clases (de lunes a viernes) en los próximos dos meses.",
        atajos=[_PANTALLA_CALENDARIO],
    )


# ------------------------------------------------------------------ dos preguntas en una
_PALABRA_PREGUNTA = (
    r"(?:tambi[eé]n\s+)?(?:qui[eé]nes|qui[eé]n|cu[aá]nt[oa]s|c[oó]mo|cu[aá]les?|hay|"
    r"a qu[eé] hora|d[oó]nde|cu[aá]ndo|en qu[eé]|de qu[eé]|qu[eé] (?:alumnos|estudiantes|aula|"
    r"aulas|d[ií]as|hora|mes))\b"
)
_DIVISION = re.compile(
    r"\s*[?;]\s*(?:y\s+)?(?=\S)|\s+y\s+(?=" + _PALABRA_PREGUNTA + ")", re.IGNORECASE
)


def dividir_preguntas(frase: str) -> list[str]:
    """«¿Cuántos faltaron y quiénes llegaron tarde?» → dos preguntas. Solo se divide en dos y
    si cada parte tiene al menos dos palabras («faltas y tardanzas de 5A» no se divide)."""
    texto = frase.strip().lstrip("¿").rstrip("?").strip()
    coincide = _DIVISION.search(texto)
    if coincide is None:
        return [frase]
    primera, segunda = texto[: coincide.start()].strip(), texto[coincide.end() :].strip()
    segunda = segunda.lstrip("¿").rstrip("?").strip()
    if len(primera.split()) < 2 or len(segunda.split()) < 2:
        return [frase]
    return [primera, segunda]


def _interpretacion_de(respuesta: Respuesta) -> Interpretacion | None:
    if respuesta.intencion is None or respuesta.intencion in (
        Intencion.AYUDA,
        Intencion.NO_ENTENDIDA,
        Intencion.NO_PERMITIDA,
    ):
        return None
    datos = {
        k: v
        for k, v in respuesta.parametros.items()
        if k in RELEVANTES[respuesta.intencion] and v is not None
    }
    try:
        return Interpretacion.model_validate({"intencion": respuesta.intencion.value, **datos})
    except ValueError:
        return None


def _juntar(primera: Respuesta, segunda: Respuesta) -> Respuesta:
    """Las dos respuestas en una: la segunda empieza con «Además:»."""
    atajos = list(primera.atajos)
    for atajo in segunda.atajos:
        if atajo not in atajos:
            atajos.append(atajo)
    lineas = [*primera.lineas, f"Además: {segunda.texto}", *segunda.lineas]
    return primera.model_copy(
        update={
            "lineas": lineas,
            "atajos": atajos,
            "candidatos": primera.candidatos or segunda.candidatos,
        }
    )
