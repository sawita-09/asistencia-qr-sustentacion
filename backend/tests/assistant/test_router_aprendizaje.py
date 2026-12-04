"""Apartado «Asistente IA» del administrador, aprendizaje por corrección y recomendadas por
perfil (RF-ASE-13 a 16, ADR-21). Supabase simulado y datos ficticios."""

from typing import Any

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from app.modules.assistant.fuentes import EjemplosEnMemoria, NombresEnMemoria
from app.modules.assistant.interprete_local import InterpreteLocal
from app.modules.assistant.router import (
    _Limite,
    obtener_asistente,
    obtener_ejemplos,
    obtener_limite,
    obtener_nombres,
)
from app.modules.assistant.servicio import Asistente
from tests.assistant.test_router import CONTEXTO_AUX, NOMBRES, USO
from tests.conftest import CABECERAS, SupabaseFalso

# Una forma de preguntar que el modelo no conoce (palabras inventadas).
RARA = "plim plam zzz"


def _con_interprete_local(cliente: TestClient, supabase: SupabaseFalso) -> EjemplosEnMemoria:
    ejemplos = EjemplosEnMemoria()
    asistente = Asistente(InterpreteLocal())
    app: Any = cliente.app
    app.dependency_overrides[obtener_asistente] = lambda: asistente
    app.dependency_overrides[obtener_nombres] = lambda: NombresEnMemoria()
    app.dependency_overrides[obtener_limite] = lambda: _Limite()
    app.dependency_overrides[obtener_ejemplos] = lambda: ejemplos
    supabase.respuestas["asistente_contexto"] = CONTEXTO_AUX
    supabase.respuestas["asistente_nombres"] = NOMBRES
    supabase.respuestas["asistente_registrar"] = USO
    supabase.respuestas["horario_efectivo_consultar"] = {
        "aula_id": "00000000-0000-0000-0000-000000000051",
        "fecha": "2026-12-01",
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
    return ejemplos


def _preguntar(cliente: TestClient, frase: str) -> dict[str, Any]:
    respuesta = cliente.post(
        "/api/v1/asistente/preguntar", headers=CABECERAS, json={"frase": frase}
    )
    assert respuesta.status_code == 200
    cuerpo: dict[str, Any] = respuesta.json()
    return cuerpo


def test_una_correccion_se_usa_sin_reentrenar(cliente: TestClient, supabase: SupabaseFalso) -> None:
    ejemplos = _con_interprete_local(cliente, supabase)
    supabase.respuestas["asistente_ejemplos"] = []
    antes = _preguntar(cliente, RARA)
    assert antes["intencion"] != "horario"

    # El administrador corrige: esa forma de preguntar es por el horario.
    supabase.respuestas["asistente_ejemplos"] = [{"frase": RARA, "intencion": "horario"}]
    ejemplos.vencer()
    despues = _preguntar(cliente, RARA)
    assert despues["intencion"] == "horario"
    # Las frases corregidas se piden con la clave secreta, no con la sesión de la persona.
    assert ("asistente_ejemplos", {}, "service_role") in supabase.llamadas


def test_sin_frases_corregidas_igual_responde(cliente: TestClient, supabase: SupabaseFalso) -> None:
    _con_interprete_local(cliente, supabase)
    supabase.respuestas["asistente_ejemplos"] = ApiError(503, "servicio_no_disponible", "x")
    assert _preguntar(cliente, "hola")["intencion"] == "saludo"


def test_recomendadas_con_la_frase_legible(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["asistente_recomendadas"] = {
        "perfil": "TUTOR",
        "preguntas": [
            {
                "intencion": "ranking_faltas",
                "parametros": {"cuando": "este_mes"},
                "veces": 5,
                "personas": 2,
            },
            {"intencion": "inventada", "parametros": {}, "veces": 1, "personas": 1},
        ],
    }
    respuesta = cliente.get("/api/v1/asistente/recomendadas?perfil=TUTOR", headers=CABECERAS)
    assert respuesta.status_code == 200
    assert respuesta.json() == {
        "perfil": "TUTOR",
        "preguntas": [
            {
                "intencion": "ranking_faltas",
                "parametros": {"cuando": "este_mes"},
                "veces": 5,
                "personas": 2,
                "frase": "¿Quiénes faltan más este mes?",
            },
        ],
    }
    assert supabase.llamadas[0][1] == {"p_perfil": "TUTOR", "p_limite": 10}
    otra = cliente.get("/api/v1/asistente/recomendadas?perfil=DIRECTOR", headers=CABECERAS)
    assert otra.status_code == 422


def test_admin_lista_las_preguntas(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["asistente_preguntas"] = {"resumen": {"total": 1}, "preguntas": []}
    respuesta = cliente.get(
        "/api/v1/asistente/admin/preguntas?perfil=AUXILIAR&sin_revisar=true", headers=CABECERAS
    )
    assert respuesta.status_code == 200
    assert respuesta.json()["resumen"] == {"total": 1}
    assert supabase.llamadas[0][1] == {
        "p_perfil": "AUXILIAR",
        "p_solo_sin_revisar": True,
        "p_limite": 200,
    }


def test_quien_no_es_admin_recibe_el_403_de_la_base(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["asistente_preguntas"] = ApiError(403, "permiso_denegado", "No.")
    respuesta = cliente.get("/api/v1/asistente/admin/preguntas", headers=CABECERAS)
    assert respuesta.status_code == 403


def test_admin_corrige_y_la_correccion_se_nota_enseguida(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    ejemplos = EjemplosEnMemoria()
    app: Any = cliente.app
    app.dependency_overrides[obtener_ejemplos] = lambda: ejemplos
    ejemplos._guardado = (0.0, [])
    supabase.respuestas["asistente_corregir"] = {"id": USO, "intencion_correcta": "horario"}
    ruta = f"/api/v1/asistente/admin/preguntas/{USO}/correccion"
    respuesta = cliente.post(ruta, headers=CABECERAS, json={"intencion": "horario"})
    assert respuesta.status_code == 200
    assert supabase.llamadas[0][1] == {"p_id": USO, "p_intencion": "horario"}
    assert ejemplos._guardado is None
    invalida = cliente.post(ruta, headers=CABECERAS, json={"intencion": "borrar_todo"})
    assert invalida.status_code == 422


def test_admin_descarga_las_frases_corregidas(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["asistente_entrenamiento"] = [
        {"frase": "chamba del dia", "intencion": "horario"}
    ]
    respuesta = cliente.get("/api/v1/asistente/admin/entrenamiento", headers=CABECERAS)
    assert respuesta.status_code == 200
    assert "attachment" in respuesta.headers["content-disposition"]
    assert respuesta.headers["cache-control"] == "no-store"
    assert respuesta.json() == [{"frase": "chamba del dia", "intencion": "horario"}]
