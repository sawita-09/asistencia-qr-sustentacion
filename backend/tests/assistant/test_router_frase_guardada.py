"""La frase que se guarda 90 días va sin nombres del personal ni de los apoderados, sin correos ni
números de 7 cifras (hallazgo 22, 15-12-2026). Supabase y modelo simulados; datos ficticios."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from app.modules.assistant.clasificador import preparar
from tests.assistant.test_router import _preparar
from tests.conftest import CABECERAS, SupabaseFalso

PERSONAS = [
    {"nombres": "Ramiro", "apellidos": "Gutiérrez Paredes"},
    {"nombres": "Carmen", "apellidos": "Salazar Ugaz"},
]
FRASE = "la mamá Carmen Salazar (carmen@correo.pe, 4123456) habló con el profe Ramiro Gutierrez"


def _registro(supabase: SupabaseFalso) -> dict[str, Any]:
    return next(p for n, p, _ in supabase.llamadas if n == "asistente_registrar")


def test_la_frase_guardada_tapa_personal_apoderados_correo_y_documento(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    modelo = _preparar(cliente, supabase, {"intencion": "casos_revision"})
    supabase.respuestas["asistente_nombres_personas"] = PERSONAS

    respuesta = cliente.post(
        "/api/v1/asistente/preguntar", headers=CABECERAS, json={"frase": FRASE}
    )

    assert respuesta.status_code == 200
    # Los nombres de las cuentas se piden con la clave secreta, no con la sesión de la persona.
    assert ("asistente_nombres_personas", {}, "service_role") in supabase.llamadas
    guardada = _registro(supabase)["p_frase"]
    assert guardada == ("la mamá [PERSONA] ([CORREO], [DOCUMENTO]) habló con el profe [PERSONA]")
    for dato in ("Carmen", "Salazar", "Ramiro", "Gutierrez", "correo.pe", "4123456"):
        assert dato not in str(_registro(supabase))
    # El modelo sí recibe el nombre del personal (lo necesitan las preguntas sobre el
    # personal), pero no el correo ni el documento.
    assert modelo.frases == [
        "la mamá Carmen Salazar ([CORREO], [DOCUMENTO]) habló con el profe Ramiro Gutierrez"
    ]


def test_sin_los_nombres_de_las_cuentas_se_registra_sin_la_frase(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    _preparar(cliente, supabase, {"intencion": "casos_revision"})
    supabase.respuestas["asistente_nombres_personas"] = ApiError(503, "servicio_no_disponible", "x")

    respuesta = cliente.post(
        "/api/v1/asistente/preguntar", headers=CABECERAS, json={"frase": FRASE}
    )

    # La respuesta no se pierde; la frase no se guarda sin tapar.
    assert respuesta.status_code == 200
    assert _registro(supabase)["p_frase"] is None


def test_la_marca_persona_no_aporta_rasgos_al_comparar_frases_corregidas() -> None:
    assert preparar("que aulas tiene el profe [PERSONA]") == preparar("que aulas tiene el profe")
