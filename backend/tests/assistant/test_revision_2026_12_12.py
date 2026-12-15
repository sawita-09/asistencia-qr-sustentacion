"""Hallazgos 12, 19, 23 y 24 de la revisión del 12-12-2026 (asistente). Datos ficticios."""

import asyncio
from datetime import date
from typing import Any
from uuid import UUID

import httpx
import pytest

from app.core.errors import ApiError
from app.core.supabase import BaseSaturadaError, error_desde_postgrest
from app.modules.assistant import extraer
from app.modules.assistant.fechas import FechaInvalidaError, resolver
from app.modules.assistant.filtro import MARCA_DOCUMENTO, filtrar, tapar_documentos
from app.modules.assistant.frecuentes import frase_de
from app.modules.assistant.intenciones import Interpretacion
from app.modules.assistant.interprete_local import InterpreteLocal
from app.modules.assistant.servicio import (
    DE_QUE_ESTUDIANTE,
    MAX_CONSULTAS_SIMULTANEAS,
    MUCHAS_CONSULTAS,
    Alcance,
)
from app.modules.attendance.schemas import RelacionDiaria
from app.modules.reports.schemas import Estadisticas
from app.modules.students.schemas import MesEstudiante
from tests.assistant.test_servicio import (
    A4B,
    A5A,
    ANA,
    HOY,
    JUAN,
    LUIS,
    ROSA,
    ConsultasFalsas,
    _fila,
    contexto,
    preguntar,
)

# ------------------------------------------------------------------ 19: fechas con año


@pytest.mark.parametrize(
    "frase",
    [
        "faltas del 08-11-2026",
        "faltas del 08.11.2026",
        "faltas del 8/11/2026",
        "faltas del 2026-11-08",
        "faltas del 2026/11/08",
    ],
)
def test_una_fecha_con_anio_no_se_tapa_como_documento(frase: str) -> None:
    assert tapar_documentos(frase) == frase


@pytest.mark.parametrize(
    ("frase", "esperado"),
    [
        ("dni 70123456", f"dni {MARCA_DOCUMENTO}"),
        ("dni 45.678.901", f"dni {MARCA_DOCUMENTO}"),
        # Con forma de fecha pero imposible: sigue siendo un número de 8 cifras.
        ("el 45-13-2026", f"el {MARCA_DOCUMENTO}"),
        ("el 08-11-2026 y el dni 70123456", f"el 08-11-2026 y el dni {MARCA_DOCUMENTO}"),
    ],
)
def test_los_documentos_se_siguen_tapando(frase: str, esperado: str) -> None:
    assert tapar_documentos(frase) == esperado


@pytest.mark.parametrize(
    ("frase", "cuando"),
    [
        ("cuantos faltaron el 08-11-2026", "fecha:8-11-2026"),
        ("cuantos faltaron el 08.11.2026", "fecha:8-11-2026"),
        ("cuantos faltaron el 2026-11-08", "fecha:8-11-2026"),
        # Antes: el 11 de agosto.
        ("cuantos faltaron el 2026/11/08", "fecha:8-11-2026"),
        # Antes: el año se ignoraba.
        ("cuantos faltaron el 8/11/2025", "fecha:8-11-2025"),
        ("cuantos faltaron el 8/11/25", "fecha:8-11-2025"),
        # Antes: el 8 del mes en curso (diciembre).
        ("cuantos faltaron el 8.11", "fecha:8-11"),
        ("cuantos faltaron el 8.11.", "fecha:8-11"),
        ("cuantos faltaron el 3/11", "fecha:3-11"),
    ],
)
def test_lee_la_fecha_con_su_anio(frase: str, cuando: str) -> None:
    assert extraer.cuando(extraer.normalizar(frase)) == cuando


@pytest.mark.parametrize(
    "frase",
    ["un 10.5 % de faltas", "lo habitual es 3.0 % (± 4.3)", "a las 7.10 llego"],
)
def test_un_decimal_o_una_hora_no_es_fecha(frase: str) -> None:
    assert not (extraer.cuando(extraer.normalizar(frase)) or "").startswith("fecha:")


def test_la_fecha_con_anio_es_valida_para_el_interprete() -> None:
    assert Interpretacion.model_validate(
        {"intencion": "faltas_cuantas", "cuando": "fecha:8-11-2025"}
    )
    resultado = InterpreteLocal().interpretar_sincrono(
        filtrar("cuantos faltaron el 08-11-2026 en 5A", contexto().indice).texto
    )
    assert resultado is not None and resultado.cuando == "fecha:8-11-2026"


def test_resolver_usa_el_anio_escrito() -> None:
    periodo = resolver("fecha:8-11-2025", HOY)
    assert (periodo.desde, periodo.hasta) == (date(2025, 11, 8), date(2025, 11, 8))
    assert periodo.texto == "sábado 8 de noviembre de 2025"
    assert resolver("fecha:8-11-2026", HOY).texto == "domingo 8 de noviembre"
    with pytest.raises(FechaInvalidaError):
        resolver("fecha:31-2-2026", HOY)


def test_sin_anio_un_mes_posterior_es_del_anio_pasado() -> None:
    # En enero, «el 15-12» es el diciembre que pasó (como «mes:12»), no el que viene.
    assert resolver("fecha:15-12", date(2027, 1, 10)).desde == date(2026, 12, 15)
    assert resolver("fecha:15-12", date(2027, 1, 10), futuro=True).desde == date(2027, 12, 15)


def test_la_frecuente_dice_el_anio() -> None:
    assert "8 de noviembre de 2025" in frase_de("faltas_cuantas", {"cuando": "fecha:8-11-2025"})


async def test_fuera_del_anio_escolar_lo_dice_y_no_consulta() -> None:
    r, _, consultas = await preguntar(
        "cuantos faltaron el 08-11-2025",
        {"intencion": "faltas_cuantas", "cuando": "fecha:8-11-2025"},
    )
    assert r.texto.startswith("Solo se consulta el año escolar actual")
    assert "8 de noviembre de 2025 queda fuera" in r.texto
    assert consultas.llamadas == []


async def test_dentro_del_anio_escolar_consulta_ese_dia() -> None:
    r, _, consultas = await preguntar(
        "cuantos faltaron el 08-11-2026",
        {"intencion": "faltas_cuantas", "cuando": "fecha:8-11-2026"},
    )
    assert consultas.llamadas == [("relacion", date(2026, 11, 8), None, None)]
    assert "8 de noviembre" in r.texto


# ------------------------------------------------------------------ 12: nombres de otra aula


async def _texto_docente(frase: str, visibles: set[UUID]) -> tuple[str, str, list[UUID]]:
    r, _, consultas = await preguntar(
        frase, {"intencion": "estudiante_dia"}, roles={"DOCENTE"}, visibles=visibles
    )
    assert consultas.llamadas == []
    return r.tipo, r.texto, [c.id for c in r.candidatos]


@pytest.mark.parametrize(
    ("de_otra_aula", "inexistente"),
    [
        # Rosa García es de otra aula; «Rita García» no existe: misma respuesta.
        ("Rosa Garcia vino?", "Rita Garcia vino?"),
        ("hoy vino Ana Quispe?", "hoy vino Eva Huaman?"),
        ("Ana Quispe vino?", "Eva Huaman vino?"),
        ("ana quispe vino?", "eva huaman vino?"),
    ],
)
async def test_el_docente_no_distingue_un_nombre_de_otra_aula(
    de_otra_aula: str, inexistente: str
) -> None:
    visibles = {JUAN.id, LUIS.id}
    assert await _texto_docente(de_otra_aula, visibles) == await _texto_docente(
        inexistente, visibles
    )


async def test_el_docente_solo_ve_parecidos_entre_sus_estudiantes() -> None:
    _, texto, candidatos = await _texto_docente("Rosa Garcia vino?", {JUAN.id})
    assert candidatos == [JUAN.id] and "parecido" in texto
    _, texto, candidatos = await _texto_docente("Ana Quispe vino?", {LUIS.id})
    assert candidatos == [] and texto == DE_QUE_ESTUDIANTE


async def test_el_administrador_sigue_igual() -> None:
    r, _, _ = await preguntar("hoy vino Eva Huaman?", {"intencion": "estudiante_dia"})
    assert r.texto.startswith("No encontré a ningún estudiante con ese nombre.")
    r, _, consultas = await preguntar("Rosa Garcia vino?", {"intencion": "estudiante_dia"})
    assert consultas.llamadas[0][1] == ROSA.id


# ------------------------------------------------------------------ 23: vinieron y faltaron


class DiaCompleto(ConsultasFalsas):
    async def relacion(
        self, fecha: date, aula_id: UUID | None, grado: int | None
    ) -> RelacionDiaria:
        self.llamadas.append(("relacion", fecha, aula_id, grado))
        otros = [ANA.__class__(UUID(int=100 + i), f"Ficticio{i}", "Estudiante") for i in range(3)]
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
                        "cerrada": True,
                    }
                    for a in (A5A, A4B)
                ],
                "filas": [
                    _fila(ANA, A5A, "PUNTUAL", "07:20:00"),
                    _fila(LUIS, A5A, "PENDIENTE", "07:25:00"),
                    _fila(JUAN, A4B, "TARDANZA_JUSTIFICADA", "07:52:10"),
                    _fila(ROSA, A4B, "FALTA"),
                    _fila(otros[0], A4B, "JUSTIFICADA"),
                    _fila(otros[1], A4B, "JUSTIFICADA"),
                    _fila(otros[2], A4B, "NO_LECTIVO"),
                ],
            }
        )


async def test_vinieron_y_faltaron_cuadran_con_el_total() -> None:
    r, _, _ = await preguntar(
        "cuantos faltaron hoy",
        {"intencion": "faltas_cuantas", "cuando": "hoy"},
        consultas=DiaCompleto(),
    )
    # PENDIENTE vino (decisión de la responsable); NO_LECTIVO no cuenta en el total.
    assert r.texto == (
        "Secundaria, hoy, martes 1 de diciembre: vinieron 3 (1 con tardanza) y faltaron 1"
        " (y 2 con falta justificada), de 6 estudiantes."
    )


async def test_dice_cuantos_siguen_sin_registro() -> None:
    r, _, _ = await preguntar(
        "cuantos faltaron hoy", {"intencion": "faltas_cuantas", "cuando": "hoy"}
    )
    assert ", de 4 estudiantes (1 sin registro)." in r.texto
    assert r.texto.count("sin registro") == 2  # la cifra y el aviso del día sin cerrar


# ------------------------------------------------------------------ 24: muchas consultas


class Lentas(ConsultasFalsas):
    """Mide cuántas consultas corren a la vez."""

    def __init__(self) -> None:
        super().__init__()
        self.en_curso = 0
        self.maximo = 0

    async def _esperar(self) -> None:
        self.en_curso += 1
        self.maximo = max(self.maximo, self.en_curso)
        await asyncio.sleep(0.01)
        self.en_curso -= 1

    async def estadisticas(
        self, desde: date, hasta: date, alcance: Alcance, aula_id: UUID | None, grado: int | None
    ) -> Estadisticas:
        await self._esperar()
        return await super().estadisticas(desde, hasta, alcance, aula_id, grado)

    async def estudiante_mes(self, estudiante_id: UUID, mes: date) -> MesEstudiante:
        await self._esperar()
        return await super().estudiante_mes(estudiante_id, mes)


async def test_no_mas_de_cuatro_consultas_a_la_vez() -> None:
    consultas = Lentas()
    await preguntar("que mes faltaron mas", {"intencion": "faltas_por_mes"}, consultas=consultas)
    llamadas = [ll for ll in consultas.llamadas if ll[0] == "estadisticas"]
    assert len(llamadas) == 10  # de marzo (inicio del año escolar) a diciembre
    assert 1 < consultas.maximo <= MAX_CONSULTAS_SIMULTANEAS


async def test_un_gather_dentro_de_otro_no_se_traba() -> None:
    # Comparar dos periodos de un estudiante: gather de dos grupos de meses.
    consultas = Lentas()
    r, _, _ = await asyncio.wait_for(
        preguntar(
            "compara marzo con noviembre",
            {"intencion": "comparar_periodos", "cuando": "rango:1-3:u-11"},
            consultas=consultas,
            estudiante_id=ANA.id,
        ),
        timeout=5,
    )
    assert r.tipo != "sin_servicio"
    assert consultas.maximo <= MAX_CONSULTAS_SIMULTANEAS


class Saturada(ConsultasFalsas):
    def __init__(self, error: ApiError) -> None:
        super().__init__()
        self.error = error

    async def relacion(self, fecha: date, aula_id: UUID | None, grado: int | None) -> Any:
        raise self.error


async def test_avisa_si_la_base_esta_saturada() -> None:
    saturada = BaseSaturadaError(502, "error_base_datos", "No se pudo completar la operación.")
    r, _, _ = await preguntar(
        "cuantos faltaron hoy",
        {"intencion": "faltas_cuantas", "cuando": "hoy"},
        consultas=Saturada(saturada),
    )
    assert (r.tipo, r.texto) == ("sin_servicio", MUCHAS_CONSULTAS)


async def test_otro_error_de_la_base_no_se_disfraza_de_saturacion() -> None:
    otro = ApiError(502, "error_base_datos", "No se pudo completar la operación.")
    with pytest.raises(ApiError):
        await preguntar(
            "cuantos faltaron hoy",
            {"intencion": "faltas_cuantas", "cuando": "hoy"},
            consultas=Saturada(otro),
        )


@pytest.mark.parametrize(
    ("estado", "codigo", "saturada"),
    [
        (500, "57014", True),  # statement_timeout
        (503, "PGRST001", True),
        (504, "PGRST003", True),
        (429, "", True),
        (500, "53300", True),
        (500, "XX000", False),
        (400, "22P02", False),
    ],
)
def test_el_cliente_distingue_la_saturacion(estado: int, codigo: str, saturada: bool) -> None:
    error = error_desde_postgrest(
        httpx.Response(estado, json={"code": codigo, "message": "x"}), "r"
    )
    # Para el resto de la API no cambia nada: mismo estado y código.
    assert (error.status_code, error.codigo) == (502, "error_base_datos")
    assert isinstance(error, BaseSaturadaError) is saturada


async def test_sin_respuesta_a_tiempo_es_saturacion_y_sin_red_no() -> None:
    from pydantic import SecretStr

    from app.core.config import Settings
    from app.core.supabase import SupabaseClient

    ajustes = Settings(
        supabase_url="http://supabase.prueba",
        supabase_publishable_key="clave-publica",
        supabase_secret_key=SecretStr("clave-secreta"),
    )

    def tarda(_: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("sin respuesta")

    def sin_red(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("sin conexión")

    for manejador, saturada in ((tarda, True), (sin_red, False)):
        cliente = SupabaseClient(
            httpx.AsyncClient(transport=httpx.MockTransport(manejador)), ajustes
        )
        with pytest.raises(ApiError) as exc:
            await cliente.rpc("estadisticas", {}, "t", "r")
        assert (exc.value.status_code, exc.value.codigo) == (503, "servicio_no_disponible")
        assert isinstance(exc.value, BaseSaturadaError) is saturada
