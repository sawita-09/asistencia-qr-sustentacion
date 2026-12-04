"""El asistente responde sobre los patrones (F18) y el riesgo estimado (F19), en la rama de
integración fase-20/ia-integrada. Quién ve qué lo decide la base (alertas_listar,
alerta_detalle, riesgo_listar, riesgo_estudiante); aquí, con consultas falsas y datos ficticios."""

from typing import Any
from uuid import UUID

from app.modules.alerts.schemas import Alerta, Bandeja
from app.modules.assistant.intenciones import Intencion
from app.modules.assistant.interprete_local import _patron_o_riesgo
from app.modules.risk.schemas import ListaRiesgo, RiesgoEstudiante
from tests.assistant.test_servicio import (
    A4B,
    A5A,
    ANA,
    JUAN,
    LUIS,
    ROSA,
    ConsultasFalsas,
    _alerta,
    preguntar,
)

_MODELO = {
    "id": str(UUID(int=900)),
    "version": "v1",
    "origen_datos": "SIMULADOS",
    "descripcion": "Regresión logística",
    "entrenado_en": "2026-12-03T10:00:00Z",
    "caracteristicas": ["f20", "racha"],
    "umbral_alto": 0.4,
    "umbral_medio": 0.2,
    "metricas": {},
}


def _patron(alumno: Any, aula: Any, tipo: str, explicacion: str, n: int) -> dict[str, Any]:
    return {
        **_alerta(alumno, aula, tipo, "MEDIA"),
        "id": str(UUID(int=800 + n)),
        "explicacion": explicacion,
    }


def _prediccion(alumno: Any, aula: Any, probabilidad: float, nivel: str) -> dict[str, Any]:
    return {
        "estudiante": {
            "id": str(alumno.id),
            "codigo": "EST-1",
            "apellidos": alumno.apellidos,
            "nombres": alumno.nombres,
        },
        "aula": {"id": str(aula.id), "nombre": aula.nombre},
        "probabilidad": probabilidad,
        "nivel": nivel,
        "fecha": "2026-12-01",
        "dias": 120,
        "factores": [
            {"nombre": "f40", "valor": 6, "peso": 0.9, "efecto": "SUBE"},
            {"nombre": "tasa_aula", "valor": 0.12, "peso": 0.2, "efecto": "SUBE"},
            {"nombre": "dias_ultima", "valor": 15, "peso": -0.3, "efecto": "BAJA"},
        ],
        "caracteristicas": {},
        "calculada_en": "2026-12-01T20:30:00Z",
    }


class ConsultasIA(ConsultasFalsas):
    """Ana falta los lunes y falta junto con Luis (5.º A); Luis llega tarde los viernes (4.º B).
    En riesgo: Ana alto (5.º A) y Luis medio (4.º B)."""

    def __init__(self, activa: bool = True, ve_companeros: bool = True) -> None:
        super().__init__()
        self.activa = activa
        self.ve_companeros = ve_companeros

    async def patrones(
        self, estudiante_id: UUID | None, aula_id: UUID | None, tipos: tuple[str, ...]
    ) -> dict[str, Bandeja]:
        self.llamadas.append(("patrones", estudiante_id, aula_id, tipos))
        todas = [
            _patron(ANA, A5A, "DIA_FALTAS", "Faltó sin justificar 5 de 8 lunes evaluables.", 1),
            _patron(LUIS, A4B, "DIA_TARDANZAS", "Llegó tarde 4 de los 7 viernes que asistió.", 2),
            _patron(ANA, A5A, "FALTAN_JUNTOS", "Faltó 4 veces el mismo día que otro.", 3),
        ]
        resultado = {}
        for tipo in tipos:
            filas = [
                a
                for a in todas
                if a["tipo"] == tipo
                and (estudiante_id is None or a["estudiante"]["id"] == str(estudiante_id))
                and (aula_id is None or a["aula"]["id"] == str(aula_id))
            ]
            resultado[tipo] = Bandeja.model_validate(
                {"total": len(filas), "abiertas": len(filas), "limite": 10, "desplazamiento": 0}
                | {"filas": filas}
            )
        return resultado

    async def alerta_detalle(self, alerta_id: UUID) -> Alerta | None:
        self.llamadas.append(("alerta_detalle", alerta_id))
        if not self.ve_companeros:
            return None  # el tutor no ve «faltan juntos» (N-235)
        detalle = _patron(ANA, A5A, "FALTAN_JUNTOS", "Faltó 4 veces el mismo día que otro.", 3)
        detalle["companeros"] = [
            {
                "id": str(LUIS.id),
                "codigo": "EST-2",
                "apellidos": LUIS.apellidos,
                "nombres": LUIS.nombres,
                "juntos": 4,
            }
        ]
        return Alerta.model_validate(detalle)

    async def riesgo(self, aula_id: UUID | None) -> ListaRiesgo:
        self.llamadas.append(("riesgo", aula_id))
        filas = [_prediccion(ANA, A5A, 0.62, "ALTO"), _prediccion(LUIS, A4B, 0.27, "MEDIO")]
        filas = [f for f in filas if aula_id is None or f["aula"]["id"] == str(aula_id)]
        return ListaRiesgo.model_validate(
            {
                "activa": self.activa,
                "modelo": _MODELO,
                "calculada_en": "2026-12-01T20:30:00Z",
                "evaluados": 30,
                "altos": sum(1 for f in filas if f["nivel"] == "ALTO"),
                "medios": sum(1 for f in filas if f["nivel"] == "MEDIO"),
                "total": len(filas),
                "filas": filas,
            }
        )

    async def riesgo_estudiante(self, estudiante_id: UUID) -> RiesgoEstudiante:
        self.llamadas.append(("riesgo_estudiante", estudiante_id))
        prediccion = _prediccion(ANA, A5A, 0.62, "ALTO") if estudiante_id == ANA.id else None
        return RiesgoEstudiante.model_validate(
            {"activa": self.activa, "modelo": _MODELO, "prediccion": prediccion}
        )


async def test_las_alertas_de_patron_no_rompen_la_bandeja() -> None:
    """Antes de la integración, un tipo de F18 en la bandeja daba KeyError."""

    class ConPatron(ConsultasIA):
        async def alertas(self, estudiante_id: UUID | None, aula_id: UUID | None) -> Bandeja:
            fila = _patron(ANA, A5A, "FALTAN_JUNTOS", "Faltó 4 veces el mismo día que otro.", 3)
            return Bandeja.model_validate(
                {"total": 1, "abiertas": 1, "limite": 5, "desplazamiento": 0, "filas": [fila]}
            )

    r, _, _ = await preguntar("hay alertas", {"intencion": "alertas"}, ConPatron())
    assert r.lineas == ["Quispe Rojas, Ana Lucía — 5.º A: faltan juntos (nivel media)"]


async def test_patrones_de_toda_la_secundaria_con_el_dia() -> None:
    r, _, consultas = await preguntar("que patrones hay", {"intencion": "patrones"}, ConsultasIA())
    assert consultas.llamadas == [
        ("patrones", None, None, ("DIA_FALTAS", "DIA_TARDANZAS", "FALTAN_JUNTOS"))
    ]
    assert r.texto.startswith("Patrones de asistencia: 3 alertas abiertas.")
    assert r.lineas == [
        "Quispe Rojas, Ana Lucía — 5.º A: falta los lunes",
        "Mamani Flores, Luis — 4.º B: llega tarde los viernes",
        "Quispe Rojas, Ana Lucía — 5.º A: faltan juntos",
    ]


async def test_la_frase_elige_el_tipo_de_patron() -> None:
    casos = {
        "quienes faltan juntos": ("FALTAN_JUNTOS",),
        "quien llega tarde siempre los viernes": ("DIA_TARDANZAS",),
        "quien falta siempre los lunes": ("DIA_FALTAS",),
    }
    for frase, tipos in casos.items():
        _, _, consultas = await preguntar(frase, {"intencion": "patrones"}, ConsultasIA())
        assert consultas.llamadas[0][3] == tipos, frase


async def test_patrones_de_un_aula_y_de_un_grado() -> None:
    r, _, consultas = await preguntar(
        "patrones en 4B", {"intencion": "patrones", "aula": "4B"}, ConsultasIA()
    )
    assert consultas.llamadas[0][2] == A4B.id
    assert r.lineas == ["Mamani Flores, Luis — 4.º B: llega tarde los viernes"]
    r, _, _ = await preguntar(
        "patrones de quinto", {"intencion": "patrones", "grado": 5}, ConsultasIA()
    )
    assert r.texto.startswith("Patrones de asistencia en 5.º: 2 alertas abiertas.")


async def test_con_quien_falta_un_estudiante() -> None:
    r, _, consultas = await preguntar(
        "con quien falta", {"intencion": "patrones"}, ConsultasIA(), estudiante_id=ANA.id
    )
    assert ("alerta_detalle", UUID(int=803)) in consultas.llamadas
    assert r.texto.startswith("Quispe Rojas, Ana Lucía: 1 patrón abierto.")
    assert r.lineas[-1] == "Falta junto con: Mamani Flores, Luis (4 veces)."
    # Quien no ve el detalle (el tutor) recibe el patrón sin el nombre del compañero.
    r, _, _ = await preguntar(
        "con quien falta",
        {"intencion": "patrones"},
        ConsultasIA(ve_companeros=False),
        estudiante_id=ANA.id,
    )
    assert not any("Mamani" in linea for linea in r.lineas)


async def test_sin_patrones() -> None:
    r, _, _ = await preguntar(
        "quienes faltan juntos en 5B", {"intencion": "patrones", "aula": "5B"}, ConsultasIA()
    )
    assert r.texto == (
        "Sin patrones en 5.º B: nadie falta junto con otro compañero de forma repetida."
    )


async def test_riesgo_de_la_secundaria_con_el_aviso_de_datos_simulados() -> None:
    r, _, consultas = await preguntar(
        "quienes estan en riesgo", {"intencion": "riesgo"}, ConsultasIA()
    )
    assert consultas.llamadas == [("riesgo", None)]
    assert r.texto.startswith("Riesgo estimado: 1 en riesgo alto y 1 en riesgo medio.")
    assert "datos simulados" in r.texto
    assert r.lineas == [
        "Quispe Rojas, Ana Lucía — 5.º A: alto (62 %)",
        "Mamani Flores, Luis — 4.º B: medio (27 %)",
    ]
    assert r.atajos[0].ruta == "/asistencia/riesgo"


async def test_riesgo_alto_solo_y_por_grado() -> None:
    r, _, _ = await preguntar("quienes tienen riesgo alto", {"intencion": "riesgo"}, ConsultasIA())
    assert r.lineas == ["Quispe Rojas, Ana Lucía — 5.º A: alto (62 %)"]
    r, _, _ = await preguntar(
        "riesgo en cuarto", {"intencion": "riesgo", "grado": 4}, ConsultasIA()
    )
    assert r.texto.startswith("Riesgo estimado en 4.º: 0 en riesgo alto y 1 en riesgo medio.")


async def test_por_que_tiene_riesgo_un_estudiante() -> None:
    r, _, consultas = await preguntar(
        "por que tiene riesgo alto", {"intencion": "riesgo"}, ConsultasIA(), estudiante_id=ANA.id
    )
    assert consultas.llamadas == [("riesgo_estudiante", ANA.id)]
    assert r.texto.startswith("Quispe Rojas, Ana Lucía — 5.º A: riesgo alto (62 %)")
    assert r.lineas[:3] == [
        "6 · faltas sin justificar en sus últimos 40 días (sube el riesgo)",
        "12 % · faltas del resto de su aula en los últimos 20 días (sube el riesgo)",
        "15 · días desde su última falta sin justificar (baja el riesgo)",
    ]
    r, _, _ = await preguntar(
        "su riesgo", {"intencion": "riesgo"}, ConsultasIA(), estudiante_id=LUIS.id
    )
    assert r.texto.startswith("Todavía no tiene riesgo estimado")


async def test_prediccion_apagada() -> None:
    r, _, _ = await preguntar(
        "quienes estan en riesgo", {"intencion": "riesgo"}, ConsultasIA(activa=False)
    )
    assert r.texto.startswith("La predicción del riesgo está apagada")
    assert r.lineas == []


def test_las_palabras_propias_deciden_patron_o_riesgo() -> None:
    casos = {
        ("quienes del 5a suelen faltar los martes", Intencion.FALTAS_QUIENES): Intencion.PATRONES,
        ("el sistema encontro amigos que se ausentan juntos", Intencion.AYUDA): Intencion.PATRONES,
        ("que alumnos podrian acumular faltas pronto", Intencion.RANKING_FALTAS): Intencion.RIESGO,
        ("por que le sale alto a [estudiante]", Intencion.AYUDA): Intencion.RIESGO,
        ("que significa riesgo medio", Intencion.RIESGO): Intencion.AYUDA,
        ("por que dice datos simulados en riesgo", Intencion.RIESGO): Intencion.AYUDA,
        # Lo que no es suyo no se toca: «alertas de riesgo» sigue en alertas.
        ("alertas de riesgo de 5c", Intencion.ALERTAS): None,
        ("quienes faltaron hoy", Intencion.FALTAS_QUIENES): None,
        ("tiene carnet el que falta los lunes", Intencion.CARNETS_PENDIENTES): None,
    }
    for (frase, prevista), esperada in casos.items():
        assert _patron_o_riesgo(frase, prevista) == esperada, frase


async def test_un_estudiante_nombrado_con_homonimos_pide_elegir() -> None:
    """«¿Por qué tiene riesgo alto García?» con dos García: se elige, no se da la lista general
    (pasó en la demo integrada, 04-12-2026)."""
    for intencion in ("riesgo", "patrones"):
        r, _, consultas = await preguntar(
            "por que tiene riesgo alto Garcia", {"intencion": intencion}, ConsultasIA()
        )
        assert {c.id for c in r.candidatos} == {JUAN.id, ROSA.id}, intencion
        assert consultas.llamadas == [], intencion
    r, _, consultas = await preguntar(
        "riesgo de Ana Quispe", {"intencion": "riesgo"}, ConsultasIA()
    )
    assert consultas.llamadas == [("riesgo_estudiante", ANA.id)]
