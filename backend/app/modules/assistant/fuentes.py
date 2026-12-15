"""De dónde salen los datos del asistente: las RPC de Supabase (F17-B2).

- El contexto de quien pregunta, con SU sesión (api.asistente_contexto).
- Los nombres de TODOS los estudiantes, con la clave secreta del backend
  (api.asistente_nombres): solo para taparlos en la frase; nunca se devuelven a nadie.
- Los nombres de todas las cuentas (personal y apoderados), también con la clave secreta
  (api.asistente_nombres_personas): solo para taparlos en la frase que se guarda.
- Las consultas de datos, siempre con el JWT de la persona (ADR-04).
"""

import time
from collections import Counter
from datetime import date
from typing import Any
from uuid import UUID

from pydantic import BaseModel

from app.core.errors import ApiError
from app.core.supabase import SupabaseClient
from app.modules.access.schemas import PaginaPersonal, Personal
from app.modules.alerts.schemas import Alerta, Bandeja
from app.modules.assistant.filtro import EstudianteNombre, IndiceNombres
from app.modules.assistant.servicio import (
    Alcance,
    AulaVisible,
    CalendarioAulas,
    ConteoIncidencias,
    ConteoPersonal,
    ConteoSolicitudes,
    Contexto,
    RankingFaltas,
    SituacionEstudiante,
)
from app.modules.attendance.schemas import RelacionDiaria
from app.modules.corrections.schemas import (
    BandejaCasos,
    PaginaJustificaciones,
    Suspension,
    SuspensionesVigentes,
)
from app.modules.credentials.schemas import Credencial, ListadoCarnets
from app.modules.movements.schemas import FueraAhora, PendientesSalida
from app.modules.reports.schemas import Actividad, Estadisticas, PaginaAuditoria
from app.modules.risk.schemas import ListaRiesgo, RiesgoEstudiante
from app.modules.school.schemas import AsignacionDocente, HorarioEfectivo
from app.modules.students.schemas import (
    ApoderadosDelEstudiante,
    EstudianteDetalle,
    MesEstudiante,
    PaginaEstudiantes,
)


class _Nombre(BaseModel):
    id: UUID
    apellidos: str
    nombres: str
    aula: str | None = None


class _AulaContexto(BaseModel):
    id: UUID
    grado: int
    seccion: str
    nombre: str


class _ContextoBase(BaseModel):
    hoy: date
    roles: list[str]
    todos_visibles: bool
    aulas: list[_AulaContexto]
    estudiantes: list[_Nombre]


def _mostrar(estudiante: _Nombre) -> str:
    aula = f" — {estudiante.aula}" if estudiante.aula else ""
    return f"{estudiante.apellidos}, {estudiante.nombres}{aula}"


class NombresEnMemoria:
    """Los nombres de todos los estudiantes. Por defecto se leen en CADA pregunta: con una copia
    de minutos, un estudiante recién matriculado no se tapaba y su nombre quedaba en la frase
    guardada 90 días (lo detectó la e2e del 05-12-2026). `segundos` > 0 solo para pruebas."""

    def __init__(self, segundos: float = 0) -> None:
        self._segundos = segundos
        self._guardado: tuple[float, list[_Nombre]] | None = None

    async def obtener(self, cliente: SupabaseClient, request_id: str) -> list[_Nombre]:
        if self._guardado and time.monotonic() - self._guardado[0] < self._segundos:
            return self._guardado[1]
        crudos = await cliente.rpc_servicio("asistente_nombres", {}, request_id)
        nombres = [_Nombre.model_validate(n) for n in crudos or []]
        self._guardado = (time.monotonic(), nombres)
        return nombres


class PersonasEnMemoria:
    """Nombres y apellidos de todas las cuentas (personal y apoderados), para taparlos en la frase
    que se guarda (hallazgo 22). Como los de los estudiantes, se leen en CADA pregunta: una
    cuenta recién creada también se tapa. Solo la clave secreta los lee."""

    async def obtener(self, cliente: SupabaseClient, request_id: str) -> IndiceNombres:
        crudos = await cliente.rpc_servicio("asistente_nombres_personas", {}, request_id)
        return IndiceNombres.de_personas(
            (str(p.get("nombres") or ""), str(p.get("apellidos") or ""))
            for p in crudos or []
            if isinstance(p, dict)
        )


class EjemplosEnMemoria:
    """Frases corregidas por el administrador (RF-ASE-15). Solo la clave secreta las lee:
    son de todas las personas. Se refrescan cada minuto para que una corrección se note pronto."""

    def __init__(self, segundos: float = 60) -> None:
        self._segundos = segundos
        self._guardado: tuple[float, list[tuple[str, str]]] | None = None

    async def obtener(self, cliente: SupabaseClient, request_id: str) -> list[tuple[str, str]]:
        if self._guardado and time.monotonic() - self._guardado[0] < self._segundos:
            return self._guardado[1]
        crudos = await cliente.rpc_servicio("asistente_ejemplos", {}, request_id)
        ejemplos = [
            (str(e["frase"]), str(e["intencion"]))
            for e in crudos or []
            if isinstance(e, dict) and e.get("frase") and e.get("intencion")
        ]
        self._guardado = (time.monotonic(), ejemplos)
        return ejemplos

    def vencer(self) -> None:
        self._guardado = None


async def construir_contexto(
    cliente: SupabaseClient, token: str, request_id: str, memoria: NombresEnMemoria
) -> Contexto:
    base = _ContextoBase.model_validate(
        await cliente.rpc("asistente_contexto", {}, token, request_id)
    )
    todos = await memoria.obtener(cliente, request_id)
    if base.todos_visibles:
        visibles: frozenset[UUID] | None = None
        mostrables = todos
    else:
        visibles = frozenset(e.id for e in base.estudiantes)
        mostrables = base.estudiantes
    return Contexto(
        hoy=base.hoy,
        indice=IndiceNombres(EstudianteNombre(n.id, n.apellidos, n.nombres) for n in todos),
        visibles=visibles,
        nombres={e.id: _mostrar(e) for e in mostrables},
        aulas=tuple(AulaVisible(a.id, a.grado, a.seccion, a.nombre) for a in base.aulas),
        roles=frozenset(base.roles),
    )


def _iso(valor: date | UUID | None) -> str | None:
    return None if valor is None else str(valor) if isinstance(valor, UUID) else valor.isoformat()


_PARENTESCOS = {
    "MADRE": "madre",
    "PADRE": "padre",
    "TUTOR_LEGAL": "tutor legal",
    "ABUELO": "abuelo/a",
    "TIO": "tío/a",
    "HERMANO_MAYOR": "hermano/a mayor",
}


# Filas de auditoría que el asistente revisa como máximo por pregunta (10 llamadas de 100).
_TOPE_AUDITORIA = 1000


class ConsultasSupabase:
    """Las RPC de lectura que ya existen, con el JWT de la persona."""

    def __init__(self, cliente: SupabaseClient, token: str, request_id: str) -> None:
        self._cliente = cliente
        self._token = token
        self._request_id = request_id

    async def _rpc(self, nombre: str, parametros: dict[str, Any]) -> Any:
        return await self._cliente.rpc(nombre, parametros, self._token, self._request_id)

    async def estadisticas(
        self, desde: date, hasta: date, alcance: Alcance, aula_id: UUID | None, grado: int | None
    ) -> Estadisticas:
        resultado = await self._rpc(
            "estadisticas",
            {
                "p_desde": _iso(desde),
                "p_hasta": _iso(hasta),
                "p_alcance": alcance,
                "p_aula_id": _iso(aula_id),
                "p_grado": grado,
            },
        )
        return Estadisticas.model_validate(resultado)

    async def salidas(
        self, fecha: date, aula_id: UUID | None, grado: int | None
    ) -> tuple[FueraAhora, PendientesSalida]:
        fuera = await self._rpc(
            "movimientos_fuera", {"p_fecha": _iso(fecha), "p_aula_id": _iso(aula_id)}
        )
        pendientes = await self._rpc(
            "pendientes_salida",
            {"p_fecha": _iso(fecha), "p_aula_id": _iso(aula_id), "p_grado": grado},
        )
        return FueraAhora.model_validate(fuera), PendientesSalida.model_validate(pendientes)

    async def casos(self) -> BandejaCasos:
        resultado = await self._rpc(
            "casos_revision_listar",
            {"p_estado": "ABIERTO", "p_tipo": None, "p_limite": 10, "p_desplazamiento": 0},
        )
        return BandejaCasos.model_validate(resultado)

    async def horario(self, aula_id: UUID, fecha: date) -> HorarioEfectivo:
        resultado = await self._rpc(
            "horario_efectivo_consultar", {"p_aula_id": _iso(aula_id), "p_fecha": _iso(fecha)}
        )
        return HorarioEfectivo.model_validate(resultado)

    async def relacion(
        self, fecha: date, aula_id: UUID | None, grado: int | None
    ) -> RelacionDiaria:
        resultado = await self._rpc(
            "relacion_diaria",
            {"p_fecha": _iso(fecha), "p_aula_id": _iso(aula_id), "p_grado": grado},
        )
        return RelacionDiaria.model_validate(resultado)

    async def estudiante_mes(self, estudiante_id: UUID, mes: date) -> MesEstudiante:
        resultado = await self._rpc(
            "estudiante_mes", {"p_estudiante_id": _iso(estudiante_id), "p_mes": _iso(mes)}
        )
        return MesEstudiante.model_validate(resultado)

    async def justificaciones(
        self, desde: date, hasta: date, aula_id: UUID | None
    ) -> PaginaJustificaciones:
        resultado = await self._rpc(
            "justificaciones_listar",
            {
                "p_estado": "ACTIVA",
                "p_desde": _iso(desde),
                "p_hasta": _iso(hasta),
                "p_aula_id": _iso(aula_id),
                "p_limite": 50,
                "p_desplazamiento": 0,
            },
        )
        return PaginaJustificaciones.model_validate(resultado)

    async def ranking(
        self, desde: date, hasta: date, aula_id: UUID | None, grado: int | None
    ) -> RankingFaltas:
        resultado = await self._rpc(
            "ranking_faltas",
            {
                "p_desde": _iso(desde),
                "p_hasta": _iso(hasta),
                "p_aula_id": _iso(aula_id),
                "p_grado": grado,
                "p_limite": 5,
            },
        )
        return RankingFaltas.model_validate(resultado)

    async def calendario(self, desde: date, hasta: date) -> CalendarioAulas:
        resultado = await self._rpc(
            "asistente_calendario", {"p_desde": _iso(desde), "p_hasta": _iso(hasta)}
        )
        return CalendarioAulas.model_validate(resultado)

    async def solicitudes(self) -> ConteoSolicitudes:
        resultado = await self._rpc(
            "vinculos_listar", {"p_estado": "PENDIENTE", "p_limite": 1, "p_desplazamiento": 0}
        )
        return ConteoSolicitudes.model_validate(resultado["conteos"])

    async def incidencias(self) -> ConteoIncidencias:
        resultado = await self._rpc("incidencias_listar", {})
        # Solo se cuenta el estado: los nombres y las observaciones no se leen.
        estados = Counter(i["estado"] for i in resultado.get("incidencias", []))
        return ConteoIncidencias(
            vista=resultado.get("vista", ""),
            pendientes=estados["PENDIENTE"],
            en_atencion=estados["EN_ATENCION"],
            resueltas=estados["RESUELTA"],
            canceladas=estados["CANCELADA"],
        )

    async def alertas(self, estudiante_id: UUID | None, aula_id: UUID | None) -> Bandeja:
        resultado = await self._rpc(
            "alertas_listar",
            {
                "p_estado": "ABIERTA",
                "p_aula_id": _iso(aula_id),
                "p_estudiante_id": _iso(estudiante_id),
                "p_limite": 5,
                "p_desplazamiento": 0,
            },
        )
        return Bandeja.model_validate(resultado)

    async def rachas(self, aula_id: UUID | None) -> Bandeja:
        """Las alertas abiertas de racha de faltas (F14): quién lleva días seguidos faltando."""
        resultado = await self._rpc(
            "alertas_listar",
            {
                "p_estado": "ABIERTA",
                "p_tipo": "RACHA_FALTAS",
                "p_aula_id": _iso(aula_id),
                "p_limite": 50,
                "p_desplazamiento": 0,
            },
        )
        return Bandeja.model_validate(resultado)

    async def patrones(
        self, estudiante_id: UUID | None, aula_id: UUID | None, tipos: tuple[str, ...]
    ) -> dict[str, Bandeja]:
        """Las alertas abiertas de cada tipo de patrón (F18). «Faltan juntos» solo lo devuelve
        la base al administrador y al auxiliar (N-235)."""
        resultado: dict[str, Bandeja] = {}
        for tipo in tipos:
            datos = await self._rpc(
                "alertas_listar",
                {
                    "p_estado": "ABIERTA",
                    "p_tipo": tipo,
                    "p_aula_id": _iso(aula_id),
                    "p_estudiante_id": _iso(estudiante_id),
                    "p_limite": 10,
                    "p_desplazamiento": 0,
                },
            )
            resultado[tipo] = Bandeja.model_validate(datos)
        return resultado

    async def alerta_detalle(self, alerta_id: UUID) -> Alerta | None:
        """El detalle (con los compañeros de «faltan juntos»); None si el rol no lo ve."""
        datos = await self._si_puede("alerta_detalle", {"p_alerta_id": str(alerta_id)})
        return None if datos is None else Alerta.model_validate(datos)

    async def riesgo(self, aula_id: UUID | None) -> ListaRiesgo:
        datos = await self._rpc(
            "riesgo_listar", {"p_incluir_bajo": False, "p_aula_id": _iso(aula_id)}
        )
        return ListaRiesgo.model_validate(datos)

    async def riesgo_estudiante(self, estudiante_id: UUID) -> RiesgoEstudiante:
        datos = await self._rpc("riesgo_estudiante", {"p_estudiante_id": str(estudiante_id)})
        return RiesgoEstudiante.model_validate(datos)

    async def suspendidos(self, fecha: date) -> SuspensionesVigentes:
        resultado = await self._rpc("suspensiones_vigentes", {"p_fecha": _iso(fecha)})
        return SuspensionesVigentes.model_validate(resultado)

    async def situacion(self, estudiante_id: UUID) -> SituacionEstudiante:
        """El nombre (de la ficha) y, si el rol los ve, suspensiones, carnets y apoderados."""
        parametro = {"p_estudiante_id": str(estudiante_id)}
        detalle = EstudianteDetalle.model_validate(await self._rpc("estudiante_obtener", parametro))
        suspensiones = await self._si_puede("suspensiones_del_estudiante", parametro)
        carnets = await self._si_puede("credencial_historial", parametro)
        # Solo estado y parentesco: el nombre y el teléfono del apoderado no se leen.
        vinculos = await self._si_puede("estudiante_apoderados", parametro)
        aprobados = [v for v in vinculos or [] if v["estado"] == "APROBADO"]
        return SituacionEstudiante(
            nombre=f"{detalle.apellidos}, {detalle.nombres}",
            suspensiones=None
            if suspensiones is None
            else [Suspension.model_validate(s) for s in suspensiones],
            carnets=None if carnets is None else [Credencial.model_validate(c) for c in carnets],
            apoderados=None
            if vinculos is None
            else ApoderadosDelEstudiante(
                aprobados=len(aprobados),
                pendientes=sum(1 for v in vinculos if v["estado"] == "PENDIENTE"),
            ),
            parentescos=[
                v.get("parentesco_otro") or _PARENTESCOS.get(v["parentesco"], "otro")
                for v in aprobados
            ],
        )

    async def mis_asignaciones(self) -> list[AsignacionDocente]:
        resultado = await self._rpc("mis_asignaciones_docentes", {})
        return [AsignacionDocente.model_validate(a) for a in resultado]

    async def carnets(self, aula_id: UUID) -> ListadoCarnets | None:
        resultado = await self._si_puede("credenciales_listar", {"p_aula_id": str(aula_id)})
        return None if resultado is None else ListadoCarnets.model_validate(resultado)

    async def personal(self) -> ConteoPersonal | None:
        resultado = await self._si_puede(
            "personal_listar", {"p_estado": "ACTIVA", "p_limite": 1, "p_desplazamiento": 0}
        )
        if resultado is None:
            return None
        por_rol = resultado.get("por_rol", {})
        return ConteoPersonal(
            total=resultado["total"],
            administradores=por_rol.get("ADMIN", 0),
            auxiliares=por_rol.get("AUXILIAR", 0),
            docentes=por_rol.get("DOCENTE", 0),
        )

    async def personal_lista(self) -> list[Personal] | None:
        """El personal con sus roles, si activó su cuenta y su último ingreso (solo admin)."""
        resultado = await self._si_puede(
            "personal_listar", {"p_limite": 100, "p_desplazamiento": 0}
        )
        return None if resultado is None else PaginaPersonal.model_validate(resultado).filas

    async def _anio_activo(self) -> dict[str, Any] | None:
        anios = await self._rpc("anios_listar", {})
        return next((a for a in anios or [] if a.get("estado") == "ACTIVO"), None)

    async def anio_escolar(self) -> tuple[date, date] | None:
        """Inicio y fin del año escolar activo (api.anios_listar la puede leer todo el personal)."""
        activo = await self._anio_activo()
        if activo is None or not activo.get("inicio") or not activo.get("fin"):
            return None
        return date.fromisoformat(str(activo["inicio"])), date.fromisoformat(str(activo["fin"]))

    async def meses_abiertos(self) -> list[dict[str, Any]] | None:
        """Meses del año activo con aulas sin cierre mensual (admin y auxiliar)."""
        activo = await self._anio_activo()
        if activo is None:
            return []
        resultado = await self._si_puede("anio_meses_abiertos", {"p_anio_id": activo["id"]})
        return None if resultado is None else list(resultado)

    async def permanencias(self, fecha: date) -> dict[str, Any] | None:
        """Permanencias autorizadas del día, con la situación de cada estudiante."""
        resultado = await self._si_puede("permanencias_listar", {"p_fecha": _iso(fecha)})
        return None if resultado is None else dict(resultado)

    async def incidencias_lista(self) -> list[dict[str, Any]]:
        """Las incidencias que ve la persona: fecha, estado, aula, curso, quién la reportó,
        quién la atiende y a qué estudiantes (sin la observación). El aula y
        las personas llegan como objetos: se toma el nombre (antes se comparaba el objeto
        con el nombre del aula y «incidencias de 1.º A» nunca encontraba nada)."""
        resultado = await self._rpc("incidencias_listar", {})

        def nombre(valor: Any) -> Any:
            return valor.get("nombre") if isinstance(valor, dict) else valor

        return [
            {
                "fecha": i.get("fecha"),
                "estado": i.get("estado"),
                "aula": nombre(i.get("aula")),
                "curso": i.get("curso"),
                "autor": nombre(i.get("autor")),
                "autor_id": (i.get("autor") or {}).get("id"),
                "responsable": nombre(i.get("responsable")),
                "estudiantes": len(i.get("estudiantes") or []),
                # Los mismos nombres que ve en «Incidencias» quien pregunta.
                "nombres": [
                    f"{e.get('apellidos')}, {e.get('nombres')}"
                    for e in i.get("estudiantes") or []
                    if e.get("apellidos")
                ],
            }
            for i in resultado.get("incidencias", [])
        ]

    async def asignaciones(self, aula_id: UUID | None) -> list[AsignacionDocente] | None:
        """Las asignaciones docentes del año activo (solo admin)."""
        activo = await self._anio_activo()
        if activo is None:
            return []
        resultado = await self._si_puede(
            "asignaciones_docentes_listar",
            {"p_anio_id": activo["id"], "p_aula_id": _iso(aula_id), "p_cuenta_id": None},
        )
        if resultado is None:
            return None
        return [AsignacionDocente.model_validate(a) for a in resultado]

    async def actividad(self, desde: date, hasta: date) -> Actividad | None:
        """Cuánto registró cada persona (admin: todos; auxiliar: lo suyo)."""
        resultado = await self._si_puede(
            "actividad_resumen", {"p_desde": _iso(desde), "p_hasta": _iso(hasta)}
        )
        return None if resultado is None else Actividad.model_validate(resultado)

    async def sin_apoderado(
        self, filtro: str, aula_id: UUID | None, grado: int | None
    ) -> PaginaEstudiantes | None:
        """Estudiantes por apoderado: SIN, PENDIENTE o CON (admin, auxiliar y tutor)."""
        resultado = await self._si_puede(
            "estudiantes_buscar",
            {
                "p_aula_id": _iso(aula_id),
                "p_grado": grado,
                "p_apoderado": filtro,
                "p_limite": 100,
                "p_desplazamiento": 0,
            },
        )
        return None if resultado is None else PaginaEstudiantes.model_validate(resultado)

    async def auditoria(self, desde: date, hasta: date) -> PaginaAuditoria | None:
        """Cambios de asistencia y justificaciones registrados en el periodo (admin y auxiliar;
        la base decide el alcance). Solo esos temas: los cierres del día llenarían las filas
        (en la demostración hay cientos) y las correcciones no aparecerían. La base entrega
        100 filas por vez: se piden las siguientes hasta tenerlas todas o llegar al tope; si
        quedan fuera, `total` es mayor que las filas y la respuesta lo avisa."""
        filas: list[Any] = []
        total = 0
        while len(filas) < _TOPE_AUDITORIA:
            resultado = await self._si_puede(
                "auditoria_consultar",
                {
                    "p_desde": _iso(desde),
                    "p_hasta": _iso(hasta),
                    "p_temas": ["asistencia", "justificacion"],
                    "p_limite": 100,
                    "p_desplazamiento": len(filas),
                },
            )
            if resultado is None:
                return None
            pagina = PaginaAuditoria.model_validate(resultado)
            filas.extend(pagina.filas)
            total = pagina.total
            if not pagina.filas or len(filas) >= total:
                break
        return PaginaAuditoria(total=total, limite=len(filas), desplazamiento=0, filas=filas)

    async def _si_puede(self, nombre: str, parametros: dict[str, Any]) -> Any:
        """None si el rol no tiene permiso (el tutor no ve suspensiones ni carnets)."""
        try:
            return await self._rpc(nombre, parametros)
        except ApiError as error:
            if error.status_code == 403:
                return None
            raise
