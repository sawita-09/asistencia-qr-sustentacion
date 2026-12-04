"""«¿Qué mes faltó más?» (intención faltas_por_mes, pedida por la responsable el 04-12-2026):
de la secundaria, un aula o un estudiante. Datos ficticios."""

from datetime import date
from typing import Any
from uuid import UUID

from app.modules.assistant.servicio import Alcance, Asistente
from app.modules.reports.schemas import Estadisticas
from app.modules.students.schemas import MesEstudiante
from tests.assistant.test_servicio import (
    A5A,
    ANA,
    ConsultasFalsas,
    ModeloFalso,
    _conteo,
    contexto,
)


class ConsultasPorMes(ConsultasFalsas):
    """Octubre es el mes con más faltas; enero y febrero no tienen días evaluados."""

    async def estadisticas(
        self, desde: date, hasta: date, alcance: Alcance, aula_id: UUID | None, grado: int | None
    ) -> Estadisticas:
        base = await super().estadisticas(desde, hasta, alcance, aula_id, grado)
        if desde.month < 3:
            total = _conteo(0, puntuales=0, tardanzas=0, porcentaje=None)
        else:
            total = _conteo(9 if desde.month == 10 else 2, tardanzas=desde.month)
        return base.model_copy(update={"total": base.total.model_validate(total)})

    async def estudiante_mes(self, estudiante_id: UUID, mes: date) -> MesEstudiante:
        base = await super().estudiante_mes(estudiante_id, mes)
        faltas = 5 if mes.month in (10, 11) else 1
        return base.model_copy(
            update={"resumen_mes": base.resumen_mes.model_validate(_conteo(faltas))}
        )


async def _preguntar(frase: str, respuesta: dict[str, Any], **kwargs: Any) -> tuple[Any, Any]:
    consultas = ConsultasPorMes()
    resultado = await Asistente(ModeloFalso(respuesta)).responder(
        frase, contexto(), consultas, **kwargs
    )
    return resultado, consultas


async def test_mes_con_mas_faltas_de_la_secundaria() -> None:
    resultado, consultas = await _preguntar("que mes falto mas", {"intencion": "faltas_por_mes"})
    assert (
        resultado.texto
        == "Secundaria, en lo que va del año: el mes con más faltas fue octubre (9)."
    )
    # Un mes por consulta, de enero a hoy; los meses sin días evaluados no se listan.
    meses = [ll[1].month for ll in consultas.llamadas if ll[0] == "estadisticas"]
    assert sorted(meses) == list(range(1, 13))
    assert resultado.lineas[0] == "Marzo: 2 faltas"
    assert "Enero: 0 faltas" not in resultado.lineas
    # Diciembre llega solo hasta hoy.
    assert ("estadisticas", date(2026, 12, 1), date(2026, 12, 1), "SECUNDARIA", None, None) in (
        consultas.llamadas
    )


async def test_mes_con_mas_tardanzas_de_un_aula() -> None:
    resultado, consultas = await _preguntar(
        "en que mes llegaron mas tarde en 5A",
        {"intencion": "faltas_por_mes", "aula": "5A", "indicador": "tardanzas"},
    )
    assert (
        resultado.texto
        == "5.º A, en lo que va del año: el mes con más tardanzas fue diciembre (12)."
    )
    assert all(ll[3:5] == ("AULA", A5A.id) for ll in consultas.llamadas)


async def test_mes_con_mas_faltas_del_estudiante_de_la_ficha() -> None:
    resultado, consultas = await _preguntar(
        "que mes falto mas", {"intencion": "faltas_por_mes"}, estudiante_id=ANA.id
    )
    assert resultado.texto == (
        "Quispe Rojas, Ana Lucía, en lo que va del año: los meses con más faltas fueron octubre"
        " y noviembre (5 cada uno)."
    )
    # Desde el inicio del año escolar (marzo) hasta el mes actual.
    meses = sorted(ll[2].month for ll in consultas.llamadas if ll[0] == "estudiante_mes")
    assert meses == list(range(3, 13))
    assert resultado.atajos[0].ruta == f"/estudiantes/{ANA.id}"


async def test_estudiante_nombrado_con_varios_parecidos_pide_elegir() -> None:
    resultado, consultas = await _preguntar(
        "en que mes falto mas Garcia", {"intencion": "faltas_por_mes"}
    )
    assert resultado.tipo == "elegir_estudiante"
    assert len(resultado.candidatos) == 2
    assert consultas.llamadas == []
