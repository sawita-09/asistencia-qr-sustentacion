"""El asistente completo con un modelo y consultas simulados (Base §6.17). Datos ficticios."""

from datetime import date, timedelta
from typing import Any
from uuid import UUID

import pytest

from app.core.errors import ApiError
from app.modules.access.schemas import Personal
from app.modules.alerts.schemas import Bandeja
from app.modules.assistant.filtro import EstudianteNombre, IndiceNombres
from app.modules.assistant.intenciones import Interpretacion
from app.modules.assistant.modelo import ModeloNoDisponibleError
from app.modules.assistant.servicio import (
    DE_QUE_ESTUDIANTE,
    Alcance,
    Asistente,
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
from app.modules.school.schemas import AsignacionDocente, HorarioEfectivo
from app.modules.students.schemas import (
    ApoderadosDelEstudiante,
    MesEstudiante,
    PaginaEstudiantes,
)

HOY = date(2026, 12, 1)
A5A = AulaVisible(UUID(int=51), 5, "A", "5.º A")
A5B = AulaVisible(UUID(int=52), 5, "B", "5.º B")
A4B = AulaVisible(UUID(int=42), 4, "B", "4.º B")
ANA = EstudianteNombre(UUID(int=1), "Quispe Rojas", "Ana Lucía")
LUIS = EstudianteNombre(UUID(int=2), "Mamani Flores", "Luis")
JUAN = EstudianteNombre(UUID(int=3), "García Torres", "Juan")
ROSA = EstudianteNombre(UUID(int=4), "García Paz", "Rosa")
TODOS = [ANA, LUIS, JUAN, ROSA]


def contexto(roles: set[str] | None = None, visibles: set[UUID] | None = None) -> Contexto:
    return Contexto(
        hoy=HOY,
        indice=IndiceNombres(TODOS),
        visibles=frozenset(visibles) if visibles is not None else None,
        nombres={e.id: f"{e.apellidos}, {e.nombres}" for e in TODOS},
        aulas=(A5A, A5B, A4B),
        roles=frozenset(roles or {"AUXILIAR"}),
    )


class ModeloFalso:
    def __init__(self, respuesta: dict[str, Any] | None = None, caido: bool = False) -> None:
        self.respuesta = respuesta
        self.caido = caido
        self.frases: list[str] = []
        self.anteriores: list[Interpretacion | None] = []
        self.con_estudiante: list[bool] = []

    async def interpretar(
        self, frase: str, anterior: Interpretacion | None = None, con_estudiante: bool = False
    ) -> Interpretacion | None:
        self.frases.append(frase)
        self.anteriores.append(anterior)
        self.con_estudiante.append(con_estudiante)
        if self.caido:
            raise ModeloNoDisponibleError("HTTP 503")
        return Interpretacion.model_validate(self.respuesta) if self.respuesta else None


def _fila(
    e: EstudianteNombre, aula: AulaVisible, estado: str, hora: str | None = None
) -> dict[str, Any]:
    return {
        "estudiante_id": str(e.id),
        "codigo": f"EST-{e.id.int:06d}",
        "apellidos": e.apellidos,
        "nombres": e.nombres,
        "documento": None,
        "aula_id": str(aula.id),
        "aula": aula.nombre,
        "grado": aula.grado,
        "seccion": aula.seccion,
        "estado": estado,
        "origen": None,
        "ingreso": {"hora": hora} if hora else None,
        "salida": None,
    }


def _conteo(faltas: int, **otros: Any) -> dict[str, Any]:
    return {
        "puntuales": 10,
        "tardanzas": 1,
        "tardanzas_justificadas": 0,
        "faltas": faltas,
        "justificadas": 0,
        "pendientes": 0,
        "porcentaje": 90.0,
        **otros,
    }


class ConsultasFalsas:
    def __init__(self, prohibido: bool = False) -> None:
        self.llamadas: list[tuple[Any, ...]] = []
        self.prohibido = prohibido
        self.sin_personal = False
        self.dias_sin_cerrar = 0
        self.anio: tuple[date, date] | None = (date(2026, 3, 9), date(2026, 12, 18))

    async def anio_escolar(self) -> tuple[date, date] | None:
        return self.anio

    def _revisar(self) -> None:
        if self.prohibido:
            raise ApiError(
                403, "permiso_denegado", "El docente solo consulta la asistencia de hoy."
            )

    async def relacion(
        self, fecha: date, aula_id: UUID | None, grado: int | None
    ) -> RelacionDiaria:
        self.llamadas.append(("relacion", fecha, aula_id, grado))
        self._revisar()
        return RelacionDiaria.model_validate(
            {
                "fecha": fecha,
                "generado_en": "2026-12-01T13:00:00Z",
                "aulas": [
                    {
                        "aula_id": str(a.id),
                        "aula": a.nombre,
                        "grado": a.grado,
                        "seccion": a.seccion,
                        "lectivo": True,
                        "cerrada": a is not A5A,
                    }
                    for a in (A5A, A4B)
                ],
                "filas": [
                    _fila(ANA, A5A, "FALTA"),
                    _fila(LUIS, A5A, "SIN_INGRESO"),
                    _fila(JUAN, A4B, "TARDANZA", "07:52:10"),
                    _fila(ROSA, A4B, "FALTA"),
                ],
            }
        )

    async def salidas(
        self, fecha: date, aula_id: UUID | None, grado: int | None
    ) -> tuple[FueraAhora, PendientesSalida]:
        self.llamadas.append(("salidas", fecha, aula_id, grado))
        hecho = {
            "id": str(UUID(int=900)),
            "tipo": "SALIDA_TEMPORAL",
            "origen": "MANUAL",
            "fecha": fecha,
            "hora_observada": "10:15:00",
            "registrada_en": "2026-12-01T15:15:00Z",
            "clasificacion": None,
            "motivo_codigo": None,
            "nota": None,
            "motivo": None,
            "aula_id": str(A4B.id),
            "aula": A4B.nombre,
        }
        fuera = {
            "fecha": fecha,
            "generado_en": "2026-12-01T15:00:00Z",
            "filas": [
                {
                    "estudiante_id": str(JUAN.id),
                    "codigo": "EST-000003",
                    "apellidos": JUAN.apellidos,
                    "nombres": JUAN.nombres,
                    "aula_id": str(A4B.id),
                    "aula": A4B.nombre,
                    "salida": hecho,
                    "hora_prevista_retorno": "11:00:00",
                    "minutos_retraso": 20,
                }
            ],
        }
        pendientes = {
            "fecha": fecha,
            "generado_en": "2026-12-01T15:00:00Z",
            "alcance": "SECUNDARIA",
            "conteos": {"SIN_SALIDA": 1},
            "filas": [
                {
                    "estudiante_id": str(LUIS.id),
                    "codigo": "EST-000002",
                    "apellidos": LUIS.apellidos,
                    "nombres": LUIS.nombres,
                    "aula_id": str(A5A.id),
                    "aula": A5A.nombre,
                    "categoria": "SIN_SALIDA",
                    "ingreso": None,
                    "ultimo": None,
                    "minutos_retraso": None,
                    "permanencia": None,
                }
            ],
        }
        return FueraAhora.model_validate(fuera), PendientesSalida.model_validate(pendientes)

    async def casos(self) -> BandejaCasos:
        self.llamadas.append(("casos",))
        return BandejaCasos.model_validate(
            {"total": 0, "abiertos": 0, "limite": 10, "desplazamiento": 0, "filas": []}
        )

    async def horario(self, aula_id: UUID, fecha: date) -> HorarioEfectivo:
        self.llamadas.append(("horario", aula_id, fecha))
        return HorarioEfectivo.model_validate(
            {
                "aula_id": str(aula_id),
                "fecha": fecha,
                "origen": "GENERAL",
                "version_id": None,
                "version_numero": 1,
                "excepcion_id": None,
                "apertura": "06:30:00",
                "entrada": "07:30:00",
                "tolerancia_minutos": 10,
                "limite_qr": "08:30:00",
                "salida_regular": "13:00:00",
                "fin_salida": "14:00:00",
            }
        )

    async def estadisticas(
        self, desde: date, hasta: date, alcance: Alcance, aula_id: UUID | None, grado: int | None
    ) -> Estadisticas:
        self.llamadas.append(("estadisticas", desde, hasta, alcance, aula_id, grado))
        self._revisar()
        return Estadisticas.model_validate(
            {
                "desde": desde,
                "hasta": hasta,
                "alcance": alcance,
                "total": _conteo(7),
                "grados": [{**_conteo(4), "grado": 4}, {**_conteo(3), "grado": 5}],
                "aulas": [
                    {**_conteo(1, porcentaje=97.0), "aula_id": str(A5A.id), "aula": "5.º A"},
                    {**_conteo(6, porcentaje=80.0), "aula_id": str(A4B.id), "aula": "4.º B"},
                ],
                "estudiantes": None,
                "dias_sin_cerrar": self.dias_sin_cerrar,
            }
        )

    async def estudiante_mes(self, estudiante_id: UUID, mes: date) -> MesEstudiante:
        self.llamadas.append(("estudiante_mes", estudiante_id, mes))
        self._revisar()
        return MesEstudiante.model_validate(
            {
                "estudiante": {
                    "id": str(ANA.id),
                    "codigo": "EST-000001",
                    "apellidos": ANA.apellidos,
                    "nombres": ANA.nombres,
                },
                "aula": "5.º A",
                "anio": {"anio": 2026, "inicio": "2026-03-02", "fin": "2026-12-18"},
                "mes": mes,
                "dias": [
                    {"fecha": "2026-11-26", "estado": "FALTA"},
                    {"fecha": "2026-12-01", "estado": "PUNTUAL", "hora_ingreso": "07:31:05"},
                ],
                "resumen_mes": _conteo(2, tardanzas=3),
                "resumen_anio": _conteo(5),
            }
        )

    async def justificaciones(
        self, desde: date, hasta: date, aula_id: UUID | None
    ) -> PaginaJustificaciones:
        self.llamadas.append(("justificaciones", desde, hasta, aula_id))
        return PaginaJustificaciones.model_validate(
            {"total": 0, "limite": 50, "desplazamiento": 0, "filas": []}
        )

    async def ranking(
        self, desde: date, hasta: date, aula_id: UUID | None, grado: int | None
    ) -> RankingFaltas:
        self.llamadas.append(("ranking", desde, hasta, aula_id, grado))
        self._revisar()
        return RankingFaltas.model_validate(
            {
                "desde": desde,
                "hasta": hasta,
                "filas": [
                    {
                        "estudiante_id": str(ANA.id),
                        "apellidos": ANA.apellidos,
                        "nombres": ANA.nombres,
                        "aula": "5.º A",
                        "faltas": 3,
                    },
                    {
                        "estudiante_id": str(ROSA.id),
                        "apellidos": ROSA.apellidos,
                        "nombres": ROSA.nombres,
                        "aula": "4.º B",
                        "faltas": 1,
                    },
                ],
            }
        )

    async def calendario(self, desde: date, hasta: date) -> CalendarioAulas:
        """Dos aulas; el 08-12 feriado, el 03-12 sin clases solo en 5.º A y el 04-12 jornada
        especial; sábados y domingos sin clases."""
        self.llamadas.append(("calendario", desde, hasta))
        self._revisar()
        dias = []
        for n in range((hasta - desde).days + 1):
            fecha = desde + timedelta(days=n)
            excepciones: list[dict[str, Any]] = []
            lectivas = 2 if fecha.weekday() < 5 else 0
            if fecha == date(2026, 12, 8):
                lectivas = 0
                excepciones = [
                    {
                        "aula": a,
                        "origen": "EXCEPCION_INSTITUCION",
                        "tipo": "NO_LECTIVO",
                        "motivo": "Inmaculada Concepción",
                    }
                    for a in ("4.º B", "5.º A")
                ]
            elif fecha == date(2026, 12, 3):
                lectivas = 1
                excepciones = [
                    {
                        "aula": "5.º A",
                        "origen": "EXCEPCION_AULA",
                        "tipo": "NO_LECTIVO",
                        "motivo": "Visita de estudios",
                    }
                ]
            elif fecha == date(2026, 12, 4):
                excepciones = [
                    {
                        "aula": "5.º A",
                        "origen": "EXCEPCION_AULA",
                        "tipo": "INTERRUPCION",
                        "hora_interrupcion": "11:00:00",
                        "motivo": "Simulacro",
                    }
                ]
            dias.append({"fecha": fecha, "lectivas": lectivas, "excepciones": excepciones})
        return CalendarioAulas.model_validate({"aulas": 2, "dias": dias})

    async def solicitudes(self) -> ConteoSolicitudes:
        self.llamadas.append(("solicitudes",))
        self._revisar()
        return ConteoSolicitudes(pendientes=3, aprobados=40, rechazados=2, retirados=1)

    async def incidencias(self) -> ConteoIncidencias:
        self.llamadas.append(("incidencias",))
        self._revisar()
        return ConteoIncidencias(vista="RECIBIDAS", pendientes=2, en_atencion=1, resueltas=7)

    async def alertas(self, estudiante_id: UUID | None, aula_id: UUID | None) -> Bandeja:
        self.llamadas.append(("alertas", estudiante_id, aula_id))
        self._revisar()
        filas = [
            _alerta(ANA, A5A, "RACHA_FALTAS", "ALTA"),
            _alerta(None, A4B, "AULA_FALTAS", "MEDIA"),
        ]
        if estudiante_id is not None:
            filas = [
                f for f in filas if f["estudiante"] and f["estudiante"]["id"] == str(estudiante_id)
            ]
        return Bandeja.model_validate(
            {
                "total": len(filas),
                "abiertas": len(filas),
                "limite": 5,
                "desplazamiento": 0,
                "filas": filas,
            }
        )

    async def suspendidos(self, fecha: date) -> SuspensionesVigentes:
        self.llamadas.append(("suspendidos", fecha))
        self._revisar()
        fila = _suspension(ANA.id, date(2026, 11, 30), date(2026, 12, 2)) | {
            "estudiante": {
                "id": str(ANA.id),
                "codigo": "EST-000001",
                "apellidos": ANA.apellidos,
                "nombres": ANA.nombres,
                "aula": "5.º A",
            }
        }
        return SuspensionesVigentes.model_validate({"fecha": fecha, "total": 1, "filas": [fila]})

    async def situacion(self, estudiante_id: UUID) -> SituacionEstudiante:
        self.llamadas.append(("situacion", estudiante_id))
        self._revisar()
        return SituacionEstudiante(
            nombre="Quispe Rojas, Ana Lucía",
            suspensiones=[
                Suspension.model_validate(
                    _suspension(estudiante_id, date(2026, 12, 7), date(2026, 12, 9))
                )
            ],
            carnets=[
                Credencial.model_validate(
                    {
                        "id": str(UUID(int=900)),
                        "estudiante_id": str(estudiante_id),
                        "estado": "ACTIVA",
                        "lote_id": str(UUID(int=901)),
                        "emitida_en": "2026-03-20T15:00:00Z",
                        "revocada_en": None,
                        "motivo_revocacion": None,
                        "credencial_anterior_id": None,
                    }
                )
            ],
            apoderados=ApoderadosDelEstudiante(aprobados=1, pendientes=0),
            parentescos=["madre"],
        )

    async def mis_asignaciones(self) -> list[AsignacionDocente]:
        self.llamadas.append(("mis_asignaciones",))
        return [
            _asignacion(A5A, "TUTORIA"),
            _asignacion(A4B, "CURSO"),
            _asignacion(A5A, "CURSO"),
        ]

    async def carnets(self, aula_id: UUID) -> ListadoCarnets | None:
        self.llamadas.append(("carnets", aula_id))
        if aula_id == A4B.id:
            return None  # el rol no la ve
        filas = []
        if aula_id == A5A.id:
            filas = [
                _carnet(ANA, activo=True),
                _carnet(LUIS, activo=False),
            ]
        return ListadoCarnets.model_validate({"aula_id": aula_id, "fecha": HOY, "filas": filas})

    async def personal(self) -> ConteoPersonal | None:
        self.llamadas.append(("personal",))
        if self.sin_personal:
            return None
        return ConteoPersonal(total=8, administradores=1, auxiliares=2, docentes=6)

    async def personal_lista(self) -> list[Personal] | None:
        self.llamadas.append(("personal_lista",))
        if self.sin_personal:
            return None
        base = {"correo": None, "estado": "ACTIVA", "creada_en": "2026-03-01T15:00:00Z"}
        return [
            Personal.model_validate(
                {
                    **base,
                    "id": str(UUID(int=5)),
                    "nombres": "Rosa",
                    "apellidos": "Ramírez Vega",
                    "roles": ["DOCENTE"],
                    "activacion_pendiente": False,
                    "ultimo_ingreso": "2026-11-30T13:05:00Z",
                }
            ),
            Personal.model_validate(
                {
                    **base,
                    "id": str(UUID(int=6)),
                    "nombres": "Jorge",
                    "apellidos": "Mendoza Ríos",
                    "roles": ["AUXILIAR"],
                    "activacion_pendiente": True,
                    "ultimo_ingreso": None,
                }
            ),
        ]

    async def asignaciones(self, aula_id: UUID | None) -> list[AsignacionDocente] | None:
        self.llamadas.append(("asignaciones", aula_id))
        if self.sin_personal:
            return None
        todas = [_asignacion(A5A, "TUTORIA"), _asignacion(A4B, "CURSO")]
        return [a for a in todas if aula_id is None or a.aula.id == aula_id]

    async def sin_apoderado(
        self, filtro: str, aula_id: UUID | None, grado: int | None
    ) -> PaginaEstudiantes | None:
        self.llamadas.append(("sin_apoderado", filtro, aula_id, grado))
        return PaginaEstudiantes.model_validate(
            {
                "total": 1,
                "limite": 100,
                "desplazamiento": 0,
                "fecha": HOY,
                "filas": [
                    {
                        "id": str(LUIS.id),
                        "codigo": "EST-000002",
                        "apellidos": LUIS.apellidos,
                        "nombres": LUIS.nombres,
                        "aula": None,
                    }
                ],
            }
        )

    async def meses_abiertos(self) -> list[dict[str, Any]] | None:
        self.llamadas.append(("meses_abiertos",))
        return [
            {"mes": "2026-10-01", "aulas": ["5.º A"]},
            {"mes": "2026-11-01", "aulas": ["4.º B", "5.º A"]},
        ]

    async def permanencias(self, fecha: date) -> dict[str, Any] | None:
        self.llamadas.append(("permanencias", fecha))
        return {
            "fecha": fecha,
            "permanencias": [
                {
                    "hora_limite": "15:30:00",
                    "motivo": "Ensayo de danza",
                    "situacion": [
                        {"estudiante_id": str(ANA.id), "estado": "DENTRO", "aula": "5.º A"},
                        {"estudiante_id": str(JUAN.id), "estado": "SALIO", "aula": "4.º B"},
                    ],
                }
            ],
        }

    async def incidencias_lista(self) -> list[dict[str, Any]]:
        self.llamadas.append(("incidencias_lista",))
        base = {
            "curso": None,
            "autor": "Rosa Ramírez Vega",
            "autor_id": str(UUID(int=5)),
            "responsable": None,
            "estudiantes": 1,
        }
        return [
            {
                **base,
                "fecha": "2026-11-30",
                "estado": "PENDIENTE",
                "aula": "4.º B",
                "curso": "Matemática",
                "estudiantes": 2,
            },
            {**base, "fecha": "2026-11-29", "estado": "RESUELTA", "aula": "4.º B"},
            {**base, "fecha": "2026-11-28", "estado": "PENDIENTE", "aula": "5.º A"},
            {
                **base,
                "fecha": "2026-11-27",
                "estado": "EN_ATENCION",
                "aula": "5.º A",
                "autor": "Carlos Soto",
                "autor_id": str(UUID(int=9)),
                "nombres": ["Mamani Flores, Luis"],
                "responsable": "Jorge Mendoza Ríos",
            },
        ]

    async def rachas(self, aula_id: UUID | None) -> Bandeja:
        self.llamadas.append(("rachas", aula_id))
        siete = {
            **_alerta(LUIS, A4B, "RACHA_FALTAS", "ALTA"),
            "id": str(UUID(int=801)),
            "desde": "2026-11-20",
            "explicacion": "Lleva 7 días evaluables seguidos con falta sin justificar.",
        }
        filas = [_alerta(ANA, A5A, "RACHA_FALTAS", "ALTA"), siete]
        if aula_id is not None:
            filas = [f for f in filas if f["aula"]["id"] == str(aula_id)]
        return Bandeja.model_validate(
            {
                "total": len(filas),
                "abiertas": len(filas),
                "limite": 50,
                "desplazamiento": 0,
                "filas": filas,
            }
        )

    async def auditoria(self, desde: date, hasta: date) -> PaginaAuditoria | None:
        self.llamadas.append(("auditoria", desde, hasta))
        return PaginaAuditoria.model_validate(
            {
                "total": 2,
                "limite": 100,
                "desplazamiento": 0,
                "filas": [
                    {
                        "id": 1,
                        "ocurrido_en": "2026-11-27T14:10:00Z",
                        "tipo_actor": "USUARIO",
                        "actor_id": str(UUID(int=6)),
                        "actor": "Jorge Mendoza Ríos",
                        "accion": "asistencia.regularizar",
                        "entidad": "regularizacion",
                        "entidad_id": "77",
                        "objeto": None,
                        "motivo": "Llegó con permiso de la dirección",
                        "antes": {"estudiante_id": str(ANA.id), "estado": "FALTA"},
                        "despues": {"estado": "PUNTUAL"},
                        "request_id": None,
                    },
                    {
                        "id": 2,
                        "ocurrido_en": "2026-11-27T15:00:00Z",
                        "tipo_actor": "USUARIO",
                        "actor": "Otra Persona",
                        "accion": "asistencia.regularizar",
                        "entidad": "regularizacion",
                        "entidad_id": "78",
                        "objeto": None,
                        "motivo": None,
                        "antes": {"estudiante_id": str(LUIS.id)},
                        "despues": {},
                        "request_id": None,
                    },
                ],
            }
        )

    async def actividad(self, desde: date, hasta: date) -> Actividad | None:
        self.llamadas.append(("actividad", desde, hasta))
        if self.sin_personal:
            return None
        return Actividad.model_validate(
            {
                "desde": desde,
                "hasta": hasta,
                "automaticos": None,
                "personas": [
                    {
                        "cuenta_id": str(UUID(int=6)),
                        "nombre": "Jorge Mendoza Ríos",
                        "ingresos_qr": 120,
                        "ingresos_manuales": 4,
                        "salidas": 30,
                        "correcciones": 2,
                        "cierres_diarios": 5,
                        "cierres_mensuales": 0,
                    }
                ],
            }
        )


def _asignacion(aula: AulaVisible, tipo: str) -> AsignacionDocente:
    return AsignacionDocente.model_validate(
        {
            "id": str(UUID(int=600 + aula.grado * 10 + (tipo == "CURSO"))),
            "cuenta": {
                "id": str(UUID(int=5)),
                "nombres": "Rosa",
                "apellidos": "Ramírez Vega",
                "correo": None,
            },
            "aula": {
                "id": str(aula.id),
                "anio_id": str(UUID(int=1)),
                "anio": 2026,
                "nombre": aula.nombre,
                "estado": "ACTIVA",
            },
            "tipo": tipo,
            "inicio": "2026-03-16",
            "fin": "2026-12-18",
            "vigente": True,
            "vigente_al_empezar": True,
            "motivo_termino": None,
            "creada_en": "2026-03-01T15:00:00Z",
        }
    )


def _carnet(e: EstudianteNombre, activo: bool) -> dict[str, Any]:
    return {
        "estudiante_id": str(e.id),
        "codigo": "EST-1",
        "apellidos": e.apellidos,
        "nombres": e.nombres,
        "credencial": None
        if not activo
        else {
            "id": str(UUID(int=910)),
            "estudiante_id": str(e.id),
            "estado": "ACTIVA",
            "lote_id": str(UUID(int=911)),
            "emitida_en": "2026-03-20T15:00:00Z",
            "revocada_en": None,
            "motivo_revocacion": None,
            "credencial_anterior_id": None,
        },
        "total_emitidas": 1 if activo else 0,
    }


def _suspension(estudiante_id: UUID, desde: date, hasta: date) -> dict[str, Any]:
    return {
        "id": str(UUID(int=800)),
        "estudiante_id": str(estudiante_id),
        "desde": desde,
        "hasta": hasta,
        "hasta_efectivo": hasta,
        "referencia": "Oficio 1",
        "motivo": "Disciplina",
        "creada_en": "2026-11-28T15:00:00Z",
        "creada_por": "Dirección",
        "levantada_desde": None,
        "levantada_en": None,
        "motivo_levantamiento": None,
        "excepciones": [],
    }


def _alerta(e: EstudianteNombre | None, aula: AulaVisible, tipo: str, nivel: str) -> dict[str, Any]:
    return {
        "id": str(UUID(int=700 + aula.grado)),
        "tipo": tipo,
        "estado": "ABIERTA",
        "nivel": nivel,
        "desde": "2026-11-25",
        "hasta": "2026-12-01",
        "explicacion": "Lleva 3 días evaluables seguidos con falta sin justificar (26/11 a 30/11).",
        "detectada_en": "2026-12-01T05:00:00Z",
        "actualizada_en": "2026-12-01T05:00:00Z",
        "actualizaciones": 0,
        "cerrada_en": None,
        "cerrada_por": None,
        "nota": None,
        "motivo": None,
        "motivo_caducidad": None,
        "estudiante": None
        if e is None
        else {"id": str(e.id), "codigo": "EST-1", "apellidos": e.apellidos, "nombres": e.nombres},
        "aula": {"id": str(aula.id), "nombre": aula.nombre},
        "anio": {"id": str(UUID(int=1)), "anio": 2026, "estado": "ACTIVO"},
    }


async def preguntar(
    frase: str,
    respuesta: dict[str, Any] | None,
    consultas: ConsultasFalsas | None = None,
    **opciones: Any,
) -> tuple[Any, ModeloFalso, ConsultasFalsas]:
    modelo = ModeloFalso(respuesta)
    consultas = consultas or ConsultasFalsas()
    estudiante_id = opciones.pop("estudiante_id", None)
    anterior = opciones.pop("anterior", None)
    resultado = await Asistente(modelo).responder(
        frase,
        contexto(**opciones),
        consultas,
        estudiante_id=estudiante_id,
        anterior=Interpretacion.model_validate(anterior) if anterior else None,
    )
    return resultado, modelo, consultas


async def test_cuantos_faltaron_hoy_por_grado_y_avisa_lo_no_cerrado() -> None:
    r, _, consultas = await preguntar(
        "Cuantos alumnos faltaron hoy?", {"intencion": "faltas_cuantas", "cuando": "hoy"}
    )
    assert consultas.llamadas == [("relacion", HOY, None, None)]
    # Ana y Rosa faltaron; Juan vino tarde; Luis aún sin registro.
    assert r.texto.startswith(
        "Secundaria, hoy, martes 1 de diciembre: por ahora vinieron 1 (1 con tardanza) y "
        "faltaron 2, de 4 estudiantes (1 sin registro). El día no está cerrado en 1 aula:"
    )
    assert r.lineas == ["4.º: 1", "5.º: 1"]
    assert r.atajos[0].ruta == "/asistencia/relacion?fecha=2026-12-01"


async def test_quienes_faltaron_en_un_aula_con_atajos_para_justificar() -> None:
    r, _, consultas = await preguntar(
        "q alumnos faltaron en el 4B ayer",
        {"intencion": "faltas_quienes", "cuando": "ayer", "aula": "4B"},
    )
    assert consultas.llamadas == [("relacion", date(2026, 11, 30), A4B.id, None)]
    assert "García Paz, Rosa — 4.º B" in r.lineas
    # El atajo abre ese día, esa aula y solo las faltas (antes había que volver a filtrar).
    assert r.atajos[0].ruta == f"/asistencia/relacion?fecha=2026-11-30&aula={A4B.id}&estado=FALTA"
    rutas = [a.ruta for a in r.atajos]
    assert f"/asistencia/correccion?estudiante={ROSA.id}&fecha=2026-11-30" in rutas


async def test_el_docente_no_ve_atajos_para_corregir() -> None:
    r, _, _ = await preguntar(
        "quienes faltaron hoy", {"intencion": "faltas_quienes"}, roles={"DOCENTE"}
    )
    assert all("correccion" not in a.ruta for a in r.atajos)


async def test_tardanzas_con_la_hora() -> None:
    r, _, _ = await preguntar("quienes llegaron tarde hoy", {"intencion": "tardanzas_quienes"})
    assert r.lineas == ["García Torres, Juan — 4.º B — 07:52"]


async def test_el_nombre_no_sale_y_se_reconoce_al_estudiante() -> None:
    r, modelo, consultas = await preguntar(
        "Se encuentra ana quipse en el colegio?", {"intencion": "estudiante_dia"}
    )
    assert modelo.frases == ["Se encuentra [ESTUDIANTE] en el colegio?"]
    assert consultas.llamadas == [("estudiante_mes", ANA.id, date(2026, 12, 1))]
    assert (
        r.texto
        == "Quispe Rojas, Ana Lucía, hoy, martes 1 de diciembre: puntual, llegó a las 07:31."
    )


async def test_falta_de_un_dia_pasado_con_atajo_para_justificar() -> None:
    r, _, _ = await preguntar(
        "quiero justificar la falta del jueves de Ana Quispe",
        {"intencion": "estudiante_dia", "cuando": "dia:jueves"},
    )
    assert r.texto.endswith("jueves 26 de noviembre: falta.")
    assert r.atajos[0].ruta == f"/asistencia/correccion?estudiante={ANA.id}&fecha=2026-11-26"


async def test_dos_estudiantes_con_el_mismo_apellido_pide_elegir() -> None:
    r, _, consultas = await preguntar("garcia vino hoy?", {"intencion": "estudiante_dia"})
    assert r.tipo == "elegir_estudiante"
    assert {c.id for c in r.candidatos} == {JUAN.id, ROSA.id}
    assert consultas.llamadas == []


async def test_nombre_completo_que_no_existe_ofrece_los_parecidos() -> None:
    # Lo vio un compañero de la usuaria: «Juan Pérez» no existía y el asistente decía «hay más
    # de un estudiante con ese nombre» mezclando a los Juan y a los Pérez.
    r, _, consultas = await preguntar("Juan Mamani vino hoy?", {"intencion": "estudiante_dia"})
    assert r.tipo == "elegir_estudiante"
    assert r.texto.startswith("No encontré a ningún estudiante con ese nombre completo.")
    assert "parecido" in r.texto
    assert [c.id for c in r.candidatos] == [JUAN.id, LUIS.id]  # por nombre: García, Mamani
    assert consultas.llamadas == []


async def test_nombre_completo_que_existe_responde_sin_preguntar() -> None:
    r, _, consultas = await preguntar("Juan Garcia vino hoy?", {"intencion": "estudiante_dia"})
    assert r.tipo == "respuesta"
    assert consultas.llamadas[0][1] == JUAN.id


async def test_parecidos_solo_entre_los_que_puede_ver() -> None:
    r, _, _ = await preguntar(
        "Juan Mamani vino hoy?", {"intencion": "estudiante_dia"}, visibles={LUIS.id}
    )
    assert r.texto.startswith(
        "No encontré a ningún estudiante con ese nombre completo entre los que puedes ver."
    )
    assert [c.id for c in r.candidatos] == [LUIS.id]


async def test_con_el_estudiante_elegido_responde() -> None:
    r, _, consultas = await preguntar(
        "garcia vino hoy?", {"intencion": "estudiante_dia"}, estudiante_id=ANA.id
    )
    assert r.tipo == "respuesta"
    assert consultas.llamadas[0][1] == ANA.id


async def test_no_responde_sobre_un_estudiante_que_no_puede_ver() -> None:
    r, modelo, consultas = await preguntar(
        "Ana Quispe vino?", {"intencion": "estudiante_dia"}, visibles={LUIS.id}
    )
    assert modelo.frases == ["[ESTUDIANTE] vino?"]  # el nombre tampoco sale
    assert r.tipo == "elegir_estudiante"
    assert r.texto == DE_QUE_ESTUDIANTE
    assert consultas.llamadas == []
    r, _, _ = await preguntar(
        "vino hoy?", {"intencion": "estudiante_dia"}, visibles={LUIS.id}, estudiante_id=ANA.id
    )
    assert r.tipo == "sin_permiso"


async def test_faltas_del_mes_de_un_estudiante() -> None:
    r, _, _ = await preguntar(
        "cuantas faltas tiene Ana este mes",
        {"intencion": "estudiante_mes", "cuando": "este_mes", "indicador": "faltas"},
    )
    assert r.texto == "Quispe Rojas, Ana Lucía, diciembre, hasta hoy: 2 faltas sin justificar."
    assert r.atajos[0].ruta == f"/estudiantes/{ANA.id}"


async def test_que_aula_falto_mas_ordena_las_aulas() -> None:
    r, _, consultas = await preguntar(
        "que aula falto mas esta semana", {"intencion": "estadisticas", "cuando": "esta_semana"}
    )
    assert consultas.llamadas == [
        ("estadisticas", date(2026, 11, 30), HOY, "SECUNDARIA", None, None)
    ]
    assert r.lineas[0].startswith("4.º B: 6 faltas")
    assert r.atajos[0].ruta == (
        "/reportes/estadisticas?desde=2026-11-30&hasta=2026-12-01&alcance=SECUNDARIA"
    )


async def test_un_aula_que_no_es_suya() -> None:
    r, _, consultas = await preguntar(
        "cuantos faltaron en 3C", {"intencion": "faltas_cuantas", "aula": "3C"}
    )
    assert r.texto == "No hay un aula 3.º C este año. Las aulas son: 5.º A, 5.º B, 4.º B."
    assert consultas.llamadas == []
    # Al docente se le dicen sus aulas (observación del 02-12-2026).
    r, _, _ = await preguntar(
        "cuantos faltaron en 3C",
        {"intencion": "faltas_cuantas", "aula": "3C"},
        roles={"DOCENTE"},
        visibles={ANA.id},
    )
    assert r.texto == "3.º C no es una de tus aulas. Tus aulas son: 5.º A, 5.º B, 4.º B."


async def test_el_permiso_lo_decide_la_base() -> None:
    r, _, _ = await preguntar(
        "faltas de ayer",
        {"intencion": "faltas_cuantas", "cuando": "ayer"},
        consultas=ConsultasFalsas(prohibido=True),
        roles={"DOCENTE"},
    )
    assert r.tipo == "sin_permiso"
    assert "solo consulta la asistencia de hoy" in r.texto


async def test_ayuda_lleva_al_capitulo() -> None:
    r, _, consultas = await preguntar(
        "que hago si se va el internet", {"intencion": "ayuda", "tema": "sin_internet"}
    )
    # Explica la pantalla con sus pasos, como la ayuda (04-12-2026), sin consultar datos.
    assert r.texto.startswith("«Escáner QR»: ")
    assert r.lineas[0].startswith("1. ")
    assert [a.ruta for a in r.atajos] == [
        "/asistencia/escaner",
        "/asistencia/escaner?recorrido=1",
        "/ayuda/escaner",
    ]
    assert consultas.llamadas == []


async def test_no_permitida_y_no_entendida() -> None:
    r, _, consultas = await preguntar("que notas tiene Ana", {"intencion": "no_permitida"})
    assert r.tipo == "no_permitida"
    r, _, _ = await preguntar("jajaja", None)
    assert r.tipo == "no_entendida"
    assert r.sugerencias
    assert consultas.llamadas == []


async def test_sin_servicio_ofrece_botones() -> None:
    modelo = ModeloFalso(caido=True)
    r = await Asistente(modelo).responder("cuantos faltaron", contexto(), ConsultasFalsas())
    assert r.tipo == "sin_servicio"
    assert r.sugerencias
    r = await Asistente(None).responder("cuantos faltaron", contexto(), ConsultasFalsas())
    assert r.tipo == "sin_servicio"


async def test_la_misma_frase_no_se_envia_dos_veces() -> None:
    modelo = ModeloFalso({"intencion": "alertas"})
    asistente = Asistente(modelo)
    for frase in ("hay alertas nuevas", "Hay  alertas nuevas"):
        r = await asistente.responder(frase, contexto(), ConsultasFalsas())
        assert r.atajos[0].ruta == "/asistencia/alertas"
    assert modelo.frases == ["hay alertas nuevas"]


async def test_una_fecha_que_no_existe() -> None:
    r, _, consultas = await preguntar(
        "faltas del 31 de febrero", {"intencion": "faltas_cuantas", "cuando": "fecha:31-2"}
    )
    assert r.texto == "El 31 de febrero no existe."
    assert consultas.llamadas == []


async def test_ranking_de_faltas_en_lo_que_va_del_anio() -> None:
    r, _, consultas = await preguntar(
        "quien es el alumno que mas falta en secundaria", {"intencion": "ranking_faltas"}
    )
    assert consultas.llamadas == [("ranking", date(2026, 1, 1), HOY, None, None)]
    assert r.texto.startswith("Secundaria, en lo que va del año: estudiantes con más faltas")
    assert r.lineas == [
        "1. Quispe Rojas, Ana Lucía — 5.º A: 3 faltas",
        "2. García Paz, Rosa — 4.º B: 1 falta",
    ]
    assert r.atajos[0].ruta == "/asistencia/alertas"


async def test_registra_lo_entendido_sin_el_estudiante() -> None:
    r, _, _ = await preguntar(
        "cuantas faltas tiene Ana este mes",
        {"intencion": "estudiante_mes", "cuando": "este_mes", "indicador": "faltas"},
    )
    assert r.parametros == {"cuando": "este_mes", "indicador": "faltas"}


async def test_el_docente_ve_tus_aulas_y_no_secundaria() -> None:
    r, _, _ = await preguntar(
        "quienes faltaron hoy",
        {"intencion": "faltas_quienes"},
        roles={"DOCENTE"},
        visibles={ANA.id},
    )
    assert r.texto.startswith("Tus aulas, hoy")


async def test_el_nombre_completo_de_otra_aula_no_elige_a_otro() -> None:
    # Rosa García no es visible: no se responde por Juan García (otro García); solo se le ofrece
    # como parecido, igual que si no existiera ninguna Rosa (hallazgo 12).
    r, _, consultas = await preguntar(
        "Rosa Garcia vino?", {"intencion": "estudiante_dia"}, visibles={JUAN.id, ANA.id}
    )
    assert r.tipo == "elegir_estudiante"
    assert [c.id for c in r.candidatos] == [JUAN.id]
    assert "parecido" in r.texto
    assert consultas.llamadas == []


async def test_la_pregunta_anterior_llega_al_modelo_y_cuenta_para_la_memoria() -> None:
    modelo = ModeloFalso({"intencion": "estudiante_mes", "cuando": "mes:11"})
    asistente = Asistente(modelo)
    anterior = Interpretacion.model_validate({"intencion": "estudiante_mes", "cuando": "este_mes"})
    await asistente.responder("y en noviembre?", contexto(), ConsultasFalsas(), ANA.id, anterior)
    assert modelo.anteriores == [anterior]
    # La misma frase con otra pregunta anterior es otra pregunta: se vuelve a enviar.
    otra = Interpretacion.model_validate({"intencion": "faltas_cuantas", "cuando": "hoy"})
    await asistente.responder("y en noviembre?", contexto(), ConsultasFalsas(), None, otra)
    assert len(modelo.frases) == 2


async def test_al_docente_no_se_le_ofrece_una_pantalla_que_no_abre() -> None:
    # El horario se le da con datos (04-12-2026), pero sin el atajo a «Horarios», que no abre.
    r, _, _ = await preguntar(
        "a que hora es la entrada?", {"intencion": "horario"}, roles={"DOCENTE"}
    )
    assert r.atajos == []
    assert "Entrada: 07:30 (puntual hasta las 07:40)" in r.lineas
    r, _, _ = await preguntar(
        "hay casos en revision", {"intencion": "casos_revision"}, roles={"DOCENTE"}
    )
    assert r.atajos == []
    assert "administrador y el auxiliar" in r.texto
    r, _, _ = await preguntar("hay alertas", {"intencion": "alertas"}, roles={"DOCENTE"})
    assert r.atajos[0].ruta == "/asistencia/alertas"


async def test_faltas_de_un_estudiante_en_lo_que_va_del_anio() -> None:
    r, _, consultas = await preguntar(
        "cuantas faltas tiene Ana durante todo el año",
        {"intencion": "estudiante_mes", "cuando": "este_anio", "indicador": "faltas"},
    )
    # Pide el mes actual (el año escolar puede no empezar en enero) y usa el resumen del año.
    assert consultas.llamadas == [("estudiante_mes", ANA.id, date(2026, 12, 1))]
    assert r.texto == "Quispe Rojas, Ana Lucía, en lo que va del año: 5 faltas sin justificar."


async def test_saluda_y_agradece_sin_consultar_datos() -> None:
    r, _, consultas = await preguntar("Hola, como estas?", {"intencion": "saludo"})
    assert r.texto.startswith("¡Hola! Muy bien, gracias.")
    r, _, _ = await preguntar("gracias", {"intencion": "agradecimiento"})
    assert r.texto.startswith("¡De nada!")
    assert consultas.llamadas == []


async def test_sin_cupo_lo_dice_sin_prometer_una_hora() -> None:
    class SinCupo(ModeloFalso):
        async def interpretar(
            self, frase: str, anterior: Interpretacion | None = None, con_estudiante: bool = False
        ) -> Interpretacion | None:
            raise ModeloNoDisponibleError("HTTP 429", cupo_agotado=True)

    r = await Asistente(SinCupo()).responder("cuantos faltaron", contexto(), ConsultasFalsas())
    assert r.tipo == "sin_servicio"
    assert "se agotó el cupo gratuito" in r.texto and "mañana" in r.texto
    assert "19:00" not in r.texto


async def test_la_lista_de_estudiantes_abre_estudiantes_filtrado() -> None:
    r, _, consultas = await preguntar(
        "podrias darme la lista de los estudiantes de 5A",
        {"intencion": "lista_estudiantes", "aula": "5A"},
    )
    # La relación falsa trae 4 estudiantes (no filtra por aula).
    assert r.texto == "5.º A: 4 estudiantes. La lista está en «Estudiantes»."
    assert r.atajos[0].ruta == f"/estudiantes?aula={A5A.id}"
    r, _, _ = await preguntar(
        "lista de alumnos de quinto", {"intencion": "lista_estudiantes", "grado": 5}
    )
    assert r.atajos[0].ruta == "/estudiantes?grado=5"
    # El docente también abre «Estudiantes» (la pantalla le muestra solo sus aulas).
    r, _, _ = await preguntar(
        "lista de mis alumnos", {"intencion": "lista_estudiantes"}, roles={"DOCENTE"}
    )
    assert r.atajos[0].ruta == "/estudiantes"
    # Solo lectura: la relación de hoy, para contar.
    assert {c[0] for c in consultas.llamadas} == {"relacion"}


async def test_que_significa_una_alerta_abre_el_capitulo_de_alertas() -> None:
    r, _, _ = await preguntar(
        "que significa esto: faltó en promedio el 10 % … lo habitual es 3 %",
        {"intencion": "ayuda", "tema": "alertas"},
    )
    assert r.texto.startswith("«Alertas de asistencia»: ")
    assert r.atajos[-1].ruta == "/ayuda/alertas"


async def test_el_lunes_23_no_se_va_a_otro_mes() -> None:
    r, _, _ = await preguntar(
        "solo el Lunes 23", {"intencion": "faltas_cuantas", "cuando": "fecha:23-10"}
    )
    assert "lunes 23 de noviembre" in r.texto


async def test_una_alerta_pegada_se_explica_sin_el_modelo() -> None:
    frase = (
        "que significa esto? En 5.º A faltó en promedio el 10.0 % de los estudiantes en sus "
        "últimos 5 días cerrados (25/11–01/12); lo habitual en el aula es 3.0 % (± 4.3) en los "  # noqa: RUF001
        "30 días anteriores."
    )
    r, modelo, consultas = await preguntar(frase, {"intencion": "no_entendida"})
    assert modelo.frases == []  # ni el modelo ni el cupo
    assert consultas.llamadas == []
    assert r.texto.startswith("Es una alerta de «Caída del aula»")
    assert len(r.lineas) >= 4
    assert [a.ruta for a in r.atajos] == [
        "/asistencia/alertas",
        f"/reportes/estadisticas?desde=2026-11-25&hasta=2026-12-01&alcance=AULA&aula={A5A.id}",
        "/ayuda/alertas",
    ]
    assert r.parametros == {"tema": "alertas"}


async def test_manana_hay_clases() -> None:
    r, _, consultas = await preguntar(
        "mañana abra clases?", {"intencion": "calendario", "cuando": "manana"}
    )
    assert consultas.llamadas == [("calendario", date(2026, 12, 2), date(2026, 12, 2))]
    assert r.texto == "Sí. Mañana, miércoles 2 de diciembre: hay clases en la secundaria."
    assert r.atajos[0].ruta == "/organizacion/calendario"


async def test_un_feriado_dice_el_motivo() -> None:
    r, _, _ = await preguntar("hay clases el 8?", {"intencion": "calendario", "cuando": "fecha:8"})
    assert r.texto == "No. Martes 8 de diciembre no hay clases en la secundaria."
    assert r.lineas == ["Sin clases en todas las aulas: Inmaculada Concepción."]


async def test_sin_clases_solo_en_un_aula_y_fin_de_semana() -> None:
    r, _, _ = await preguntar(
        "el jueves hay clases?", {"intencion": "calendario", "cuando": "dia:jueves"}
    )
    assert r.texto == "Jueves 3 de diciembre: hay clases en 1 de 2 aulas."
    assert r.lineas == ["Sin clases en 5.º A: Visita de estudios."]
    r, _, _ = await preguntar(
        "el sabado hay clases?", {"intencion": "calendario", "cuando": "dia:sabado"}
    )
    assert r.texto == "No. Sábado 5 de diciembre no hay clases: no es un día hábil."


async def test_el_calendario_de_un_periodo_lista_solo_los_cambios() -> None:
    r, _, _ = await preguntar(
        "hay feriados este mes?", {"intencion": "calendario", "cuando": "este_mes"}
    )
    assert r.lineas == [
        "Jueves 3 de diciembre: sin clases en 5.º A: Visita de estudios.",
        "Viernes 4 de diciembre: clases interrumpidas a las 11:00 en 5.º A: Simulacro.",
        "Martes 8 de diciembre: sin clases en todas las aulas: Inmaculada Concepción.",
    ]


async def test_el_docente_ve_el_calendario_de_sus_aulas_sin_atajo() -> None:
    r, _, _ = await preguntar(
        "mañana hay clases?",
        {"intencion": "calendario", "cuando": "manana"},
        roles={"DOCENTE"},
        visibles={ANA.id},
    )
    assert r.texto == "Sí. Mañana, miércoles 2 de diciembre: hay clases en tus aulas."
    assert r.atajos == []


async def test_solicitudes_de_apoderados_con_numeros() -> None:
    r, _, _ = await preguntar("cuantas estan aprobadas?", {"intencion": "solicitudes_familia"})
    assert r.texto == (
        "Solicitudes de apoderados: 3 pendientes por revisar; 40 aprobadas, 2 rechazadas, "
        "1 retirada por la familia."
    )
    assert r.atajos[0].ruta == "/apoderados/solicitudes"


async def test_incidencias_pendientes() -> None:
    r, _, consultas = await preguntar(
        "hay alguna incidencia pendiente?", {"intencion": "incidencias"}
    )
    assert consultas.llamadas == [("incidencias",), ("incidencias_lista",)]
    assert r.texto == (
        "Incidencias dirigidas a ti: 2 pendientes (nadie las asumió todavía) y 1 en atención."
    )
    # Quién la reportó y quién la atiende (pedido de la responsable, 05-12-2026).
    assert r.lineas == [
        "30/11 — 4.º B, Matemática: pendiente; la reportó Rosa Ramírez Vega (2 estudiantes)",
        "28/11 — 5.º A: pendiente; la reportó Rosa Ramírez Vega (1 estudiante)",
        "27/11 — 5.º A: en atención; la reportó Carlos Soto; la atiende Jorge Mendoza Ríos"
        " — Mamani Flores, Luis",
        "Resueltas: 7. Canceladas: 0.",
    ]
    assert r.atajos[0].ruta == "/incidencias"


async def test_incidencias_de_un_aula_con_quien_la_reporto() -> None:
    # El aula llegaba como objeto y nunca coincidía con el nombre (05-12-2026).
    r, _, _ = await preguntar("incidencias de 5A", {"intencion": "incidencias", "aula": "5A"})
    assert r.texto == "2 incidencias de 5.º A."
    assert r.lineas[0] == "28/11 — 5.º A: pendiente; la reportó Rosa Ramírez Vega (1 estudiante)"


@pytest.mark.parametrize(
    ("frase", "minimo", "cuantos"),
    [
        ("que estudiante tiene mas de 4 faltas consecurivas?", 5, 1),
        ("que estudaintes tiene 3 o mas faltas seguidas?", 3, 2),
        ("quienes faltan varios dias seguidos", 1, 2),
    ],
)
async def test_faltas_seguidas_son_las_rachas_abiertas(
    frase: str, minimo: int, cuantos: int
) -> None:
    r, _, consultas = await preguntar(frase, {"intencion": "ranking_faltas"})
    assert ("rachas", None) in consultas.llamadas
    assert r.lineas[0].startswith("Mamani Flores, Luis — 4.º B: 7 días seguidos (20/11 a 01/12)")
    assert len(r.lineas) == cuantos + 1  # más la nota de qué son las rachas
    assert ("de 5 o más días" in r.texto) == (minimo == 5)


async def test_nadie_con_una_racha_tan_larga() -> None:
    r, _, _ = await preguntar(
        "quien tiene mas de 10 faltas seguidas", {"intencion": "ranking_faltas"}
    )
    assert r.texto == (
        "En la secundaria: nadie lleva ahora una racha de 11 o más días de faltas seguidas sin"
        " justificar."
    )


async def test_porcentaje_de_faltas_de_la_secundaria() -> None:
    r, _, _ = await preguntar(
        "quiero saber el porcentaje de faltas de secundaria del año completo",
        {"intencion": "estadisticas", "cuando": "este_anio", "indicador": "faltas"},
    )
    assert "% de faltas (" in r.texto
    assert "Sin justificar:" in r.texto
    assert r.lineas and all(" %" in linea for linea in r.lineas)


async def test_avisa_si_el_periodo_tiene_dias_sin_cerrar() -> None:
    # Las faltas nacen al cerrar el día: sin el cierre, el porcentaje solo cuenta a quienes
    # llegaron (revisión del 12-12-2026).
    consultas = ConsultasFalsas()
    consultas.dias_sin_cerrar = 2
    pregunta = "porcentaje de asistencia de secundaria del año completo"
    interpretado = {"intencion": "estadisticas", "cuando": "este_anio", "indicador": "asistencia"}
    r, _, _ = await preguntar(pregunta, interpretado, consultas)
    assert "2 días siguen sin cerrar" in r.texto
    assert "puede bajar" in r.texto
    # Sin pedir porcentaje (el resumen) también; y con todo cerrado no se dice nada.
    r, _, _ = await preguntar(
        "estadísticas de secundaria del año",
        {"intencion": "estadisticas", "cuando": "este_anio"},
        consultas,
    )
    assert "2 días siguen sin cerrar" in r.texto
    consultas.dias_sin_cerrar = 1
    r, _, _ = await preguntar(pregunta, interpretado, consultas)
    assert "1 día sigue sin cerrar" in r.texto
    r, _, _ = await preguntar(pregunta, interpretado)
    assert "sin cerrar" not in r.texto


async def test_con_la_ficha_abierta_la_secundaria_es_de_todos() -> None:
    # Con la ficha de Ana abierta, «de secundaria» no es sobre Ana (05-12-2026).
    r, modelo, consultas = await preguntar(
        "porcentaje de asistencia de secundaria del año completo",
        {"intencion": "estadisticas", "cuando": "este_anio", "indicador": "asistencia"},
        estudiante_id=ANA.id,
    )
    assert modelo.con_estudiante == [False]  # el modelo no la ve como pregunta sobre Ana
    assert r.intencion is not None and r.intencion.value == "estadisticas"
    assert not any(c[0] == "estudiante_mes" for c in consultas.llamadas)
    _, modelo, _ = await preguntar(
        "faltas de 5A este mes", {"intencion": "faltas_cuantas"}, estudiante_id=ANA.id
    )
    assert modelo.con_estudiante == [False]
    # «su porcentaje» sigue siendo de Ana.
    r, modelo, _ = await preguntar(
        "su porcentaje de asistencia del año",
        {"intencion": "estudiante_mes", "cuando": "este_anio", "indicador": "asistencia"},
        estudiante_id=ANA.id,
    )
    assert r.texto.startswith("Quispe Rojas, Ana Lucía")
    assert modelo.con_estudiante == [True]


async def test_justificaciones_activas_son_de_hoy_en_adelante() -> None:
    r, _, consultas = await preguntar(
        "cuantas justificaciones hay activas?", {"intencion": "justificaciones"}
    )
    llamada = next(c for c in consultas.llamadas if c[0] == "justificaciones")
    assert llamada[1:3] == (HOY, HOY + timedelta(days=90))
    assert "de hoy en adelante" in r.texto
    # Si no hay, cuántas hubo los últimos 30 días (las del falso: 0).
    assert r.texto.endswith("En los últimos 30 días hubo 0 justificaciones (ya pasaron).")


async def test_justificaciones_para_el_lunes_es_el_proximo() -> None:
    _, _, consultas = await preguntar(
        "hay justificaciones para el lunes?",
        {"intencion": "justificaciones", "cuando": "dia:lunes"},
    )
    llamada = next(c for c in consultas.llamadas if c[0] == "justificaciones")
    assert llamada[1] == date(2026, 12, 7)  # hoy es martes 1: el lunes que viene


async def test_que_dias_no_habra_clases() -> None:
    r, _, consultas = await preguntar("que dias no abra clases?", {"intencion": "calendario"})
    assert r.texto.startswith("De hoy en adelante, días de lunes a viernes sin clases")
    assert any("Martes 8 de diciembre: sin clases en todas las aulas" in x for x in r.lineas)
    # Por tramos de hasta 31 días (lo que acepta la consulta).
    tramos = [c for c in consultas.llamadas if c[0] == "calendario"]
    assert all((c[2] - c[1]).days <= 30 for c in tramos) and len(tramos) >= 4


async def test_feriados_de_un_mes_es_el_mes_entero() -> None:
    _, _, consultas = await preguntar(
        "que feriados hay en diciembre?", {"intencion": "calendario", "cuando": "mes:12"}
    )
    llamada = next(c for c in consultas.llamadas if c[0] == "calendario")
    assert llamada[1:] == (date(2026, 12, 1), date(2026, 12, 31))


async def test_algun_padre_cancelo_su_vinculo() -> None:
    r, _, _ = await preguntar(
        "algun padre cancelo su vinculo?", {"intencion": "solicitudes_familia"}
    )
    assert "0 revocadas por el colegio" in r.texto
    assert "1 retirada por la familia" in r.texto
    # Sin bajas, se dice igual que no hubo (y sin preguntarlo, no se menciona).
    from app.modules.assistant.servicio import ConteoSolicitudes, _solicitudes

    sin_bajas = ConteoSolicitudes(aprobados=1)
    assert _solicitudes(sin_bajas, "algun padre retiro su solicitud?").texto.endswith(
        "0 revocadas por el colegio, 0 retiradas por la familia."
    )
    assert "retirada" not in _solicitudes(sin_bajas, "cuantas solicitudes hay").texto


async def test_los_dias_fuera_del_anio_van_en_una_sola_linea() -> None:
    class FinDeAnio(ConsultasFalsas):
        async def calendario(self, desde: date, hasta: date) -> CalendarioAulas:
            dias = []
            for n in range((hasta - desde).days + 1):
                fecha = desde + timedelta(days=n)
                fuera = fecha > date(2026, 12, 18)
                dias.append(
                    {
                        "fecha": fecha,
                        "lectivas": 0 if fuera or fecha.weekday() > 4 else 2,
                        "excepciones": [
                            {"aula": a, "origen": "FUERA_DEL_ANIO"} for a in ("4.º B", "5.º A")
                        ]
                        if fuera
                        else [],
                    }
                )
            return CalendarioAulas.model_validate({"aulas": 2, "dias": dias})

    r, _, _ = await preguntar(
        "hay feriados este mes?", {"intencion": "calendario", "cuando": "este_mes"}, FinDeAnio()
    )
    assert r.lineas == ["Desde el sábado 19 de diciembre: terminó el año escolar."]


async def test_quienes_necesitan_seguimiento_son_las_alertas_abiertas() -> None:
    r, _, consultas = await preguntar(
        "cuantos estudiantes necesitan seguimiento?", {"intencion": "alertas"}
    )
    assert consultas.llamadas == [("alertas", None, None)]
    assert r.texto.startswith("Necesitan seguimiento: 2 alertas abiertas, 1 de nivel alto")
    assert r.lineas == [
        "Quispe Rojas, Ana Lucía — 5.º A: racha de faltas (nivel alta)",
        "4.º B: caída del aula (nivel media)",
    ]


async def test_las_alertas_del_estudiante_elegido() -> None:
    r, _, consultas = await preguntar(
        "tiene alguna alerta?", {"intencion": "alertas"}, estudiante_id=ANA.id
    )
    assert consultas.llamadas == [("alertas", ANA.id, None)]
    assert r.texto.startswith("Quispe Rojas, Ana Lucía: 1 alerta abierta.")
    assert r.lineas[0].startswith("Racha de faltas (nivel alta): Lleva 3 días")
    assert r.atajos[0].ruta == f"/asistencia/alertas/{UUID(int=705)}"


async def test_suspendidos_hoy() -> None:
    r, _, _ = await preguntar(
        "algun estudiante tiene suspencion? cuantos?", {"intencion": "suspensiones"}
    )
    assert r.texto == "Hoy hay 1 estudiante suspendido."
    assert r.lineas == ["Quispe Rojas, Ana Lucía — 5.º A: del 30/11 al 02/12"]
    assert r.atajos[0].ruta == "/asistencia/suspensiones"


async def test_situacion_del_estudiante_con_suspension_carnet_y_apoderados() -> None:
    r, _, consultas = await preguntar(
        "tiene apoderado vinculado?", {"intencion": "estudiante_situacion"}, estudiante_id=ANA.id
    )
    assert consultas.llamadas == [("situacion", ANA.id)]
    assert r.texto == "Quispe Rojas, Ana Lucía:"
    assert r.lineas == [
        "Suspensión: tiene una programada del 07/12 al 09/12.",
        "Carnet: activo, emitido el 20/03/2026.",
        "Apoderados: 1 apoderado vinculado (madre).",
    ]


async def test_con_un_estudiante_elegido_el_modelo_lo_sabe_sin_su_nombre() -> None:
    _, modelo, _ = await preguntar(
        "cuantas faltas tienen en el anterior mes?",
        {"intencion": "estudiante_mes", "cuando": "mes_pasado"},
        estudiante_id=ANA.id,
    )
    assert modelo.con_estudiante == [True]
    assert "Quispe" not in modelo.frases[0]


@pytest.mark.parametrize(
    ("frase", "modelo", "esperada"),
    [
        # El modelo lo tomó como general (02-12-2026): con la ficha abierta es sobre ella.
        ("cuantas faltas tienen en el anterior mes?", "estadisticas", "estudiante_mes"),
        ("cuantas faltas tiene", "faltas_cuantas", "estudiante_mes"),
        # Estas sí son generales, aunque haya un estudiante elegido.
        ("cuantos faltaron hoy?", "faltas_cuantas", "faltas_cuantas"),
        ("que estudiantes tienen mas faltas?", "ranking_faltas", "ranking_faltas"),
        ("cuantas faltas tienen en el 2B?", "estadisticas", "estadisticas"),
    ],
)
async def test_con_la_ficha_abierta_tiene_es_sobre_el_estudiante(
    frase: str, modelo: str, esperada: str
) -> None:
    clasificada: dict[str, Any] = {"intencion": modelo, "cuando": "mes_pasado"}
    if "2B" in frase:
        clasificada["aula"] = "4B"
    r, _, _ = await preguntar(frase, clasificada, estudiante_id=ANA.id)
    assert r.intencion == esperada


async def test_de_que_aula_soy_tutor() -> None:
    r, _, _ = await preguntar(
        "soy tutor de que aula?", {"intencion": "mis_aulas"}, roles={"DOCENTE"}, visibles={ANA.id}
    )
    assert r.texto == "Tienes 2 aulas asignadas."
    assert r.lineas == ["Tutor de: 5.º A.", "Docente de curso en: 4.º B."]
    r, _, _ = await preguntar("cuantas aulas tengo?", {"intencion": "mis_aulas"})
    assert r.texto == "Por tu rol ves todas las aulas del año (3): 5.º A, 5.º B, 4.º B."


async def test_quienes_no_tienen_carnet_activo() -> None:
    r, _, consultas = await preguntar(
        "algun estudiante falta carnet?", {"intencion": "carnets_pendientes"}
    )
    # 4.º B no se ve (403): se omite; 5.º B no tiene estudiantes.
    assert len([c for c in consultas.llamadas if c[0] == "carnets"]) == 3
    assert r.texto == "5.º A, 5.º B: 1 estudiante sin carnet activo."
    assert r.lineas == ["Mamani Flores, Luis — 5.º A"]
    r, _, _ = await preguntar(
        "falta carnet en 4B?", {"intencion": "carnets_pendientes", "aula": "4B"}
    )
    assert r.tipo == "sin_permiso"


async def test_como_hago_una_incidencia_lleva_a_la_ayuda_y_a_la_pantalla() -> None:
    r, _, _ = await preguntar(
        "como puedo hacer una incidencia?",
        {"intencion": "ayuda", "tema": "incidencias"},
        roles={"DOCENTE"},
    )
    assert [a.ruta for a in r.atajos] == ["/incidencias", "/ayuda/incidencias"]
    r, _, _ = await preguntar(
        "como justifico?", {"intencion": "ayuda", "tema": "justificar"}, roles={"DOCENTE"}
    )
    # El docente no justifica: se explica, se dice quién lo hace y no se ofrece la pantalla.
    assert [a.ruta for a in r.atajos] == ["/ayuda/justificaciones"]
    assert "tu cuenta no tiene ese permiso" in r.texto


# 02-12-2026: «el martes de la semana pasada» daba la semana entera (HOY es martes 1-12).
async def test_el_martes_de_la_semana_pasada_es_ese_dia() -> None:
    r, _, consultas = await preguntar(
        "cuantos estudiantes de 5 faltaron el dia martes de la semana pasada?",
        {"intencion": "faltas_cuantas", "cuando": "semana_pasada", "grado": 5},
    )
    assert consultas.llamadas == [("relacion", date(2026, 11, 24), None, 5)]
    assert r.parametros["cuando"] == "fecha:24-11"
    assert "martes 24 de noviembre" in r.texto


async def test_el_martes_de_la_semana_anterior_aunque_el_modelo_diga_dia() -> None:
    _, _, consultas = await preguntar(
        "cuantos faltaron el martes de la semana anterior",
        {"intencion": "faltas_cuantas", "cuando": "dia:martes", "aula": "5A"},
    )
    assert consultas.llamadas == [("relacion", date(2026, 11, 24), A5A.id, None)]


async def test_solo_el_martes_sigue_a_la_semana_pasada_y_conserva_el_grado() -> None:
    _, _, consultas = await preguntar(
        "solo el martes",
        {"intencion": "faltas_cuantas", "cuando": "dia:martes"},
        anterior={"intencion": "faltas_cuantas", "cuando": "semana_pasada", "grado": 5},
    )
    assert consultas.llamadas == [("relacion", date(2026, 11, 24), None, 5)]


async def test_una_pregunta_general_no_hereda_el_aula_de_la_anterior() -> None:
    _, _, consultas = await preguntar(
        "cuantos estudiantes faltaron el martes?",
        {"intencion": "faltas_cuantas", "cuando": "dia:martes"},
        anterior={"intencion": "faltas_cuantas", "cuando": "hoy", "aula": "5A"},
    )
    # Hoy es martes y la anterior no era de la semana pasada: el martes es hoy, en todas.
    assert consultas.llamadas == [("relacion", HOY, None, None)]


async def test_cuanto_personal_hay_solo_lo_ve_el_administrador() -> None:
    r, _, _ = await preguntar("cuantos docentes hay registrados?", {"intencion": "personal"})
    assert r.texto == (
        "Personal con cuenta activa: 8 personas (1 administrador, 2 auxiliares y 6 docentes)."
        " Una persona puede tener más de un rol, por eso la suma es mayor."
    )
    assert [a.ruta for a in r.atajos] == ["/personal"]
    falsas = ConsultasFalsas()
    falsas.sin_personal = True
    r, _, _ = await preguntar("cuantos auxiliares hay?", {"intencion": "personal"}, falsas)
    assert r.tipo == "sin_permiso"


# Prueba de la responsable (05-12-2026): «¿a qué hora salió… ayer?» y faltó.
async def test_a_que_hora_salio_si_falto() -> None:
    r, _, _ = await preguntar(
        "a que hora salio Ana Quispe el 26 de noviembre",
        {"intencion": "estudiante_dia", "cuando": "fecha:26-11"},
    )
    assert r.texto == (
        "Quispe Rojas, Ana Lucía, jueves 26 de noviembre: falta, no vino, así que no tiene salida."
    )


async def test_a_que_hora_salio_hoy_sin_salida_todavia() -> None:
    r, _, _ = await preguntar(
        "a que hora salio Ana Quispe hoy", {"intencion": "estudiante_dia", "cuando": "hoy"}
    )
    assert r.texto == (
        "Quispe Rojas, Ana Lucía, hoy, martes 1 de diciembre: puntual, llegó a las 07:31,"
        " todavía no marca su salida."
    )
    # Sin preguntar por la salida, no se agrega nada.
    r, _, _ = await preguntar(
        "como le fue a Ana Quispe hoy", {"intencion": "estudiante_dia", "cuando": "hoy"}
    )
    assert r.texto.endswith("puntual, llegó a las 07:31.")


# Tercera prueba de la responsable (05-12-2026).
async def test_a_que_estudiante_reporto_una_docente() -> None:
    r, _, _ = await preguntar("a que estudiante reporto Carlos Soto?", {"intencion": "incidencias"})
    assert r.texto == "Carlos Soto reportó 1 incidencia:"
    assert r.lineas == [
        "27/11 — 5.º A: en atención; la atiende Jorge Mendoza Ríos — Mamani Flores, Luis"
    ]
    # Sin nombrar a nadie del personal, el resumen de siempre.
    r, _, _ = await preguntar("hay incidencias?", {"intencion": "incidencias"})
    assert r.texto.startswith("Incidencias dirigidas a ti:")


async def test_algun_estudiante_necesita_corregir_su_asistencia() -> None:
    r, _, consultas = await preguntar(
        "algun estudiante necesita corregir su asistencia?", {"intencion": "casos_revision"}
    )
    assert ("casos",) in consultas.llamadas
    assert r.texto.startswith("Lo que el sistema dejó para revisar son los casos en revisión")
    assert [a.ruta for a in r.atajos] == ["/asistencia/casos", "/asistencia/correccion"]


async def test_porcentaje_sin_decir_cuando_es_del_anio() -> None:
    r, _, consultas = await preguntar(
        "Porcentaje de ausencias de secundaria",
        {"intencion": "estadisticas", "indicador": "faltas"},
    )
    llamada = next(c for c in consultas.llamadas if c[0] == "estadisticas")
    assert llamada[1:3] == (date(2026, 1, 1), HOY)
    assert "en lo que va del año" in r.texto


async def test_un_nombre_que_no_es_de_ningun_estudiante_no_responde_por_todos() -> None:
    # Informe de la IA (10-12-2026): «faltas de Pedro Ramírez» (nadie se llama así ni parecido)
    # respondía con las faltas de toda la secundaria.
    r, _, consultas = await preguntar(
        "cuantas faltas tiene Pedro Ramírez este mes",
        {"intencion": "faltas_cuantas", "cuando": "este_mes"},
    )
    assert r.texto.startswith("No encontré a ningún estudiante con ese nombre.")
    assert [a.ruta for a in r.atajos] == ["/estudiantes"]
    assert consultas.llamadas == []


async def test_una_pregunta_general_sin_nombre_sigue_respondiendo() -> None:
    r, _, consultas = await preguntar(
        "Cuantos alumnos faltaron hoy?", {"intencion": "faltas_cuantas", "cuando": "hoy"}
    )
    assert r.tipo == "respuesta"
    assert consultas.llamadas


async def test_el_docente_que_pregunta_quienes_faltan_juntos_sabe_por_que_no_lo_ve() -> None:
    # Informe de la IA (10-12-2026): recibía «Sin patrones», como si no hubiera ninguno.
    r, _, consultas = await preguntar(
        "que alumnos faltan juntos", {"intencion": "patrones"}, roles={"DOCENTE"}
    )
    assert r.texto.startswith("Quiénes faltan juntos solo lo ven la dirección y el auxiliar")
    assert consultas.llamadas == []
