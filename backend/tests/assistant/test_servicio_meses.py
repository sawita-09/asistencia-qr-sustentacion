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
    # Un mes por consulta, desde el inicio del año escolar (marzo) hasta hoy, no desde enero
    # (hallazgo 24); los meses sin días evaluados no se listan.
    meses = [ll[1].month for ll in consultas.llamadas if ll[0] == "estadisticas"]
    assert sorted(meses) == list(range(3, 13))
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


class ConsultasConDias(ConsultasFalsas):
    """Días distintos por mes: la última semana de noviembre tiene 2 faltas y el mes, 9."""

    async def estudiante_mes(self, estudiante_id: UUID, mes: date) -> MesEstudiante:
        base = await super().estudiante_mes(estudiante_id, mes)
        dias = {
            11: [
                {"fecha": "2026-11-23", "estado": "FALTA"},
                {"fecha": "2026-11-24", "estado": "FALTA"},
                {"fecha": "2026-11-25", "estado": "PUNTUAL"},
                {"fecha": "2026-11-26", "estado": "TARDANZA"},
                {"fecha": "2026-11-27", "estado": "JUSTIFICADA"},
                {"fecha": "2026-11-30", "estado": "PUNTUAL"},
            ],
            12: [{"fecha": "2026-12-01", "estado": "PUNTUAL"}],
        }.get(mes.month, [])
        return MesEstudiante.model_validate(
            {**base.model_dump(mode="json"), "dias": dias, "resumen_mes": _conteo(9)}
        )


async def _con_dias(frase: str, respuesta: dict[str, Any]) -> tuple[Any, ConsultasConDias]:
    consultas = ConsultasConDias()
    resultado = await Asistente(ModeloFalso(respuesta)).responder(
        frase, contexto(), consultas, estudiante_id=ANA.id
    )
    return resultado, consultas


async def test_las_faltas_de_una_semana_se_cuentan_dia_por_dia_no_con_el_total_del_mes() -> None:
    resultado, _ = await _con_dias(
        "cuantas faltas tiene la semana pasada",
        {"intencion": "estudiante_mes", "cuando": "semana_pasada", "indicador": "faltas"},
    )
    assert resultado.texto.startswith("Quispe Rojas, Ana Lucía, la semana pasada (")
    assert resultado.texto.endswith(": 2 faltas sin justificar.")
    assert "Faltas: 2 (y 1 justificadas)" in resultado.lineas
    assert "Asistencia: 50 %" in resultado.lineas


async def test_sin_fecha_las_cifras_del_estudiante_se_rotulan_con_el_mes_no_con_hoy() -> None:
    resultado, _ = await _con_dias(
        "cuantas faltas tiene", {"intencion": "estudiante_mes", "indicador": "faltas"}
    )
    assert resultado.texto == (
        "Quispe Rojas, Ana Lucía, diciembre, hasta hoy: 9 faltas sin justificar."
    )


async def test_un_mes_entero_sigue_usando_el_resumen_de_la_base() -> None:
    resultado, consultas = await _con_dias(
        "cuantas faltas tiene en noviembre",
        {"intencion": "estudiante_mes", "cuando": "mes:11", "indicador": "faltas"},
    )
    assert resultado.texto.endswith("noviembre de 2026: 9 faltas sin justificar.")
    assert consultas.llamadas == [("estudiante_mes", ANA.id, date(2026, 11, 1))]


async def test_los_dias_del_anio_no_piden_meses_anteriores_al_inicio_del_anio_escolar() -> None:
    resultado, consultas = await _con_dias(
        "que dias falto este año", {"intencion": "estudiante_dias", "cuando": "este_anio"}
    )
    meses = sorted(ll[2].month for ll in consultas.llamadas if ll[0] == "estudiante_mes")
    assert meses == list(range(3, 13))  # el año escolar empieza en marzo: ni enero ni febrero
    assert "faltó 3 días" in resultado.texto


async def test_comparar_dos_semanas_del_estudiante_no_da_igual_por_compartir_el_mes() -> None:
    resultado, _ = await _con_dias(
        "falto mas esta semana que la pasada",
        {"intencion": "comparar_periodos", "cuando": "esta_semana", "indicador": "faltas"},
    )
    assert "igual" not in resultado.texto
    assert "menos que" in resultado.texto
