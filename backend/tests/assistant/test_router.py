"""Rutas del asistente con Supabase y modelo simulados. Datos ficticios."""

from typing import Any
from uuid import UUID

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from app.modules.assistant.frecuentes import frase_de
from app.modules.assistant.fuentes import NombresEnMemoria
from app.modules.assistant.intenciones import Interpretacion
from app.modules.assistant.router import _Limite, obtener_asistente, obtener_limite, obtener_nombres
from app.modules.assistant.servicio import Asistente
from tests.conftest import CABECERAS, SupabaseFalso

ANA = "00000000-0000-0000-0000-000000000001"
A5A = "00000000-0000-0000-0000-000000000051"
USO = "00000000-0000-0000-0000-0000000000aa"
CONTEXTO_AUX = {
    "hoy": "2026-12-01",
    "roles": ["AUXILIAR"],
    "todos_visibles": True,
    "aulas": [{"id": A5A, "grado": 5, "seccion": "A", "nombre": "5.º A"}],
    "estudiantes": [],
}
NOMBRES = [{"id": ANA, "apellidos": "Quispe Rojas", "nombres": "Ana", "aula": "5.º A"}]


class ModeloFalso:
    def __init__(self, respuesta: dict[str, Any] | None) -> None:
        self.respuesta = respuesta
        self.frases: list[str] = []
        self.anteriores: list[Interpretacion | None] = []

    async def interpretar(
        self, frase: str, anterior: Interpretacion | None = None, con_estudiante: bool = False
    ) -> Interpretacion | None:
        self.frases.append(frase)
        self.anteriores.append(anterior)
        return Interpretacion.model_validate(self.respuesta) if self.respuesta else None


def _preparar(
    cliente: TestClient, supabase: SupabaseFalso, respuesta: dict[str, Any] | None
) -> ModeloFalso:
    modelo = ModeloFalso(respuesta)
    app: Any = cliente.app
    app.dependency_overrides[obtener_asistente] = lambda: Asistente(modelo)
    app.dependency_overrides[obtener_nombres] = lambda: NombresEnMemoria()
    app.dependency_overrides[obtener_limite] = lambda: _Limite()
    supabase.respuestas["asistente_contexto"] = CONTEXTO_AUX
    supabase.respuestas["asistente_nombres"] = NOMBRES
    supabase.respuestas["asistente_registrar"] = USO
    supabase.respuestas["casos_revision_listar"] = {
        "total": 0,
        "abiertos": 0,
        "limite": 10,
        "desplazamiento": 0,
        "filas": [],
    }
    return modelo


def test_pregunta_registra_la_frase_filtrada_sin_el_estudiante(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    modelo = _preparar(cliente, supabase, {"intencion": "estudiante_mes", "cuando": "este_mes"})
    supabase.respuestas["estudiante_mes"] = {
        "estudiante": {
            "id": ANA,
            "codigo": "EST-000001",
            "apellidos": "Quispe Rojas",
            "nombres": "Ana",
        },
        "aula": "5.º A",
        "anio": {"anio": 2026, "inicio": "2026-03-02", "fin": "2026-12-18"},
        "mes": "2026-12-01",
        "dias": [],
        "resumen_mes": {
            "puntuales": 1,
            "tardanzas": 0,
            "tardanzas_justificadas": 0,
            "faltas": 0,
            "justificadas": 0,
            "pendientes": 0,
            "porcentaje": 100.0,
        },
        "resumen_anio": {
            "puntuales": 1,
            "tardanzas": 0,
            "tardanzas_justificadas": 0,
            "faltas": 0,
            "justificadas": 0,
            "pendientes": 0,
            "porcentaje": 100.0,
        },
    }

    respuesta = cliente.post(
        "/api/v1/asistente/preguntar",
        headers=CABECERAS,
        json={"frase": "como le va a Ana Quispe este mes"},
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["texto"].startswith("Quispe Rojas, Ana, diciembre, hasta hoy")
    assert cuerpo["uso_id"] == USO
    assert modelo.frases == ["como le va a [ESTUDIANTE] este mes"]
    # Los nombres se pidieron con la clave secreta, no con la sesión de la persona.
    assert ("asistente_nombres", {}, "service_role") in supabase.llamadas
    registro = next(p for n, p, _ in supabase.llamadas if n == "asistente_registrar")
    assert registro["p_intencion"] == "estudiante_mes"
    assert registro["p_parametros"] == {"cuando": "este_mes"}
    assert registro["p_entendida"] is True
    # RF-ASE-13: la frase se guarda, pero con el nombre tapado.
    assert registro["p_frase"] == "como le va a [ESTUDIANTE] este mes"
    assert "Ana" not in str(registro) and "Quispe" not in str(registro)


def test_sin_sesion_de_personal_no_llega_al_modelo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    modelo = _preparar(cliente, supabase, {"intencion": "casos_revision"})
    supabase.respuestas["asistente_contexto"] = ApiError(
        403, "permiso_denegado", "No tienes permiso."
    )
    respuesta = cliente.post(
        "/api/v1/asistente/preguntar", headers=CABECERAS, json={"frase": "hay alertas"}
    )
    assert respuesta.status_code == 403
    assert modelo.frases == []


def test_frase_vacia_o_larga(cliente: TestClient, supabase: SupabaseFalso) -> None:
    _preparar(cliente, supabase, None)
    ruta = "/api/v1/asistente/preguntar"
    assert cliente.post(ruta, headers=CABECERAS, json={"frase": "   "}).status_code == 422
    assert cliente.post(ruta, headers=CABECERAS, json={"frase": "a" * 301}).status_code == 422


def test_limite_por_hora(cliente: TestClient, supabase: SupabaseFalso) -> None:
    _preparar(cliente, supabase, {"intencion": "casos_revision"})
    limite = _Limite()
    app: Any = cliente.app
    app.dependency_overrides[obtener_limite] = lambda: limite
    ruta = "/api/v1/asistente/preguntar"
    for _ in range(60):
        assert (
            cliente.post(ruta, headers=CABECERAS, json={"frase": "hay alertas"}).status_code == 200
        )
    assert cliente.post(ruta, headers=CABECERAS, json={"frase": "hay alertas"}).status_code == 429


def test_si_no_se_registra_igual_responde(cliente: TestClient, supabase: SupabaseFalso) -> None:
    _preparar(cliente, supabase, {"intencion": "casos_revision"})
    supabase.respuestas["asistente_registrar"] = ApiError(503, "servicio_no_disponible", "x")
    respuesta = cliente.post(
        "/api/v1/asistente/preguntar", headers=CABECERAS, json={"frase": "alertas"}
    )
    assert respuesta.status_code == 200
    assert respuesta.json()["uso_id"] is None


def test_frecuentes_de_la_cuenta_y_generales(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["asistente_frecuentes"] = [
        {"intencion": "faltas_cuantas", "parametros": {"cuando": "hoy", "aula": "5A"}, "veces": 7},
        {"intencion": "ayuda", "parametros": {"tema": "sin_internet"}, "veces": 2},
    ]
    respuesta = cliente.get("/api/v1/asistente/frecuentes", headers=CABECERAS)
    assert respuesta.status_code == 200
    frases = respuesta.json()
    assert frases[:2] == ["¿Cuántos faltaron hoy en 5.º A?", "¿Qué hago si no hay internet?"]
    assert len(frases) == 5


def test_frecuentes_suma_las_recomendadas_del_perfil(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["asistente_frecuentes"] = [
        {"intencion": "faltas_cuantas", "parametros": {"cuando": "hoy", "aula": "5A"}, "veces": 7},
    ]
    supabase.respuestas["asistente_recomendadas"] = {
        "perfil": "AUXILIAR",
        "preguntas": [
            {"intencion": "salidas_fuera", "parametros": {}, "veces": 9, "personas": 3},
            {"intencion": "faltas_cuantas", "parametros": {"cuando": "hoy"}, "veces": 4},
        ],
    }
    frases = cliente.get("/api/v1/asistente/frecuentes", headers=CABECERAS).json()
    # Primero las suyas, luego las de su perfil (sin repetir), luego las generales.
    assert frases[:3] == [
        "¿Cuántos faltaron hoy en 5.º A?",
        "¿Quiénes salieron antes hoy?",
        "¿Cuántos faltaron hoy?",
    ]
    assert len(frases) == 5


def test_valorar(cliente: TestClient, supabase: SupabaseFalso) -> None:
    respuesta = cliente.post(
        f"/api/v1/asistente/usos/{USO}/valoracion", headers=CABECERAS, json={"util": True}
    )
    assert respuesta.status_code == 204
    assert supabase.llamadas[0][:2] == ("asistente_valorar", {"p_id": USO, "p_util": True})


def test_frases_de_las_frecuentes() -> None:
    assert frase_de("estudiante_dia", {}) == "Asistencia de un estudiante hoy"
    assert (
        frase_de("faltas_quienes", {"cuando": "dia:miercoles", "grado": 2})
        == "¿Quiénes faltaron el miércoles en 2.º?"
    )
    assert (
        frase_de("estadisticas", {"aula": "5A", "cuando": "mes:11"})
        == "Porcentaje de asistencia en 5.º A en noviembre"
    )
    assert frase_de("borrar_todo", {}) is None
    assert UUID(USO)


def test_las_fechas_de_las_frecuentes_se_leen_en_palabras() -> None:
    # Antes: «Porcentaje de asistencia el 3/5» (la usuaria no entendió que era el 3 de mayo).
    assert (
        frase_de("estadisticas", {"cuando": "fecha:3-5"}) == "Porcentaje de asistencia el 3 de mayo"
    )
    assert frase_de("faltas_cuantas", {"cuando": "fecha:12"}) == "¿Cuántos faltaron el día 12?"
    assert (
        frase_de("estadisticas", {"cuando": "rango:3-5:9-11"})
        == "Porcentaje de asistencia del 3 de mayo al 9 de noviembre"
    )
    assert (
        frase_de("estadisticas", {"cuando": "rango:1-5:u-11"})
        == "Porcentaje de asistencia de mayo a noviembre"
    )
    assert (
        frase_de("faltas_cuantas", {"cuando": "rango:3-5:h"})
        == "¿Cuántos faltaron del 3 de mayo hasta hoy?"
    )
    assert frase_de("faltas_cuantas", {"cuando": "fecha:3-13"}) == "¿Cuántos faltaron?"


def test_la_pregunta_anterior_se_valida_y_se_reenvia(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    modelo = _preparar(cliente, supabase, {"intencion": "casos_revision"})
    ruta = "/api/v1/asistente/preguntar"
    anterior = {"intencion": "estudiante_mes", "cuando": "este_mes", "indicador": "faltas"}
    cliente.post(ruta, headers=CABECERAS, json={"frase": "y en noviembre?", "anterior": anterior})
    cliente.post(
        ruta, headers=CABECERAS, json={"frase": "y ayer?", "anterior": {"intencion": "borrar"}}
    )
    cliente.post(
        ruta, headers=CABECERAS, json={"frase": "y eso?", "anterior": {"intencion": "ayuda"}}
    )
    previa = modelo.anteriores[0]
    assert previa is not None and previa.cuando == "este_mes"
    assert modelo.anteriores[1:] == [None, None]  # inválida, o sin contexto útil
