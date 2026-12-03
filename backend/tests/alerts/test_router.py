"""Contrato HTTP de las alertas tempranas de asistencia (F14, Base §6.16). Las reglas
(detección, quién ve, ciclo de vida) se prueban con pgTAP; aquí, el reenvío a las RPC."""

from fastapi.testclient import TestClient

from app.core.errors import ApiError
from tests.conftest import CABECERAS, SupabaseFalso

OP = "99999999-0000-0000-0000-000000000f01"
ALERTA = "55555555-0000-0000-0000-000000000001"
AULA = "44444444-0000-0000-0000-000000000001"
EST = "33333333-0000-0000-0000-000000000001"

ALERTA_LISTA = {
    "id": ALERTA,
    "tipo": "FALTAS",
    "estado": "ABIERTA",
    "nivel": "ALTA",
    "desde": "2026-10-14",
    "hasta": "2026-10-28",
    "explicacion": "Faltó 4 de sus últimos 10 días evaluables (14/10 a 28/10).",
    "detectada_en": "2026-10-28T20:30:00+00:00",
    "actualizada_en": "2026-10-29T20:30:00+00:00",
    "actualizaciones": 1,
    "cerrada_en": None,
    "cerrada_por": None,
    "nota": None,
    "motivo": None,
    "motivo_caducidad": None,
    "estudiante": {"id": EST, "codigo": "EST-000007", "apellidos": "Aguilar", "nombres": "Ana"},
    "aula": {"id": AULA, "nombre": "3.º A"},
    "anio": {"id": "22222222-0000-0000-0000-000000000001", "anio": 2026, "estado": "ACTIVO"},
    "cifras": None,
}
CIFRAS = {
    "base": "PROPIA",
    "cola": 0.0000421,
    "reciente": {"n": 10, "x": 4, "desde": "2026-10-14", "hasta": "2026-10-28"},
    "propia": {"n": 40, "x": 1, "desde": "2026-08-18", "hasta": "2026-10-13", "usable": True},
    "aula": {"dias": 40, "n": 440, "x": 4, "desde": "2026-08-18", "hasta": "2026-10-13"},
}
DETALLE = {**ALERTA_LISTA, "cifras": CIFRAS, "acciones": {"revisar": True, "descartar": True}}
EJECUCION = {
    "id": "66666666-0000-0000-0000-000000000001",
    "instante": "2026-10-29T01:30:00+00:00",
    "fecha": "2026-10-28",
    "origen": "PG_CRON",
    "actor": None,
    "estado": "HECHA",
    "estudiantes": 612,
    "aulas": 20,
    "nuevas": 3,
    "actualizadas": 5,
    "caducadas": 1,
    "duracion_ms": 840,
    "error": None,
}


def test_bandeja_reenvia_los_filtros_y_devuelve_la_pagina(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["alertas_listar"] = {
        "total": 1,
        "abiertas": 7,
        "limite": 20,
        "desplazamiento": 0,
        "filas": [ALERTA_LISTA],
    }
    respuesta = cliente.get(
        "/api/v1/asistencia/alertas?estado=ABIERTA&tipo=FALTAS&nivel=ALTA"
        f"&aula_id={AULA}&estudiante_id={EST}&limite=20",
        headers=CABECERAS,
    )
    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["abiertas"] == 7
    assert cuerpo["filas"][0]["estudiante"]["apellidos"] == "Aguilar"
    assert cuerpo["filas"][0]["aula"]["nombre"] == "3.º A"
    assert supabase.llamadas[0][1] == {
        "p_estado": "ABIERTA",
        "p_tipo": "FALTAS",
        "p_nivel": "ALTA",
        "p_aula_id": AULA,
        "p_estudiante_id": EST,
        "p_limite": 20,
        "p_desplazamiento": 0,
    }


def test_bandeja_todas_y_valores_invalidos(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["alertas_listar"] = {
        "total": 0,
        "abiertas": 0,
        "limite": 50,
        "desplazamiento": 0,
        "filas": [],
    }
    todas = cliente.get("/api/v1/asistencia/alertas?estado=TODAS", headers=CABECERAS)
    estado_invalido = cliente.get("/api/v1/asistencia/alertas?estado=OTRA", headers=CABECERAS)
    tipo_invalido = cliente.get("/api/v1/asistencia/alertas?tipo=OTRO", headers=CABECERAS)
    limite_excesivo = cliente.get("/api/v1/asistencia/alertas?limite=500", headers=CABECERAS)
    assert todas.status_code == 200
    assert supabase.llamadas[0][1]["p_estado"] is None
    assert estado_invalido.status_code == 422
    assert tipo_invalido.status_code == 422
    assert limite_excesivo.status_code == 422
    assert len(supabase.llamadas) == 1


def test_sin_sesion_no_llama(cliente: TestClient, supabase: SupabaseFalso) -> None:
    respuesta = cliente.get("/api/v1/asistencia/alertas")
    assert respuesta.status_code == 401
    assert supabase.llamadas == []


def test_detalle_con_cifras_y_acciones(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["alerta_detalle"] = DETALLE
    respuesta = cliente.get(f"/api/v1/asistencia/alertas/{ALERTA}", headers=CABECERAS)
    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["cifras"]["reciente"]["x"] == 4
    assert cuerpo["acciones"] == {"revisar": True, "descartar": True}
    assert supabase.llamadas[0][1] == {"p_alerta_id": ALERTA}


def test_detalle_inexistente_se_propaga(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["alerta_detalle"] = ApiError(
        404, "alerta_no_encontrada", "La alerta no existe."
    )
    respuesta = cliente.get(f"/api/v1/asistencia/alertas/{ALERTA}", headers=CABECERAS)
    assert respuesta.status_code == 404
    assert respuesta.json()["error"]["codigo"] == "alerta_no_encontrada"


def test_estado_del_calculo(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["alertas_estado"] = {
        "activa": True,
        "actualizada_en": "2026-10-01T12:00:00+00:00",
        "actualizada_por": None,
        "configuracion": {"ventana_reciente": 10, "ventana_base": 40, "umbral_probabilidad": 0.02},
        "ultima": EJECUCION,
        "ejecuciones": [EJECUCION],
    }
    respuesta = cliente.get("/api/v1/asistencia/alertas/estado", headers=CABECERAS)
    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["activa"] is True
    assert cuerpo["configuracion"]["ventana_reciente"] == 10
    assert cuerpo["ultima"]["estudiantes"] == 612
    assert supabase.llamadas[0][0] == "alertas_estado"


def test_revisar_con_nota_opcional_y_descartar_con_motivo(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    revisada = {
        **DETALLE,
        "estado": "REVISADA",
        "nota": "Hablé con la familia",
        "cerrada_por": "Auxiliar Uno",
        "acciones": {"revisar": False, "descartar": False},
    }
    supabase.respuestas["alerta_revisar"] = revisada
    supabase.respuestas["alerta_descartar"] = {
        **revisada,
        "estado": "DESCARTADA",
        "nota": None,
        "motivo": "Ya tiene justificación en camino",
    }
    con_nota = cliente.post(
        f"/api/v1/asistencia/alertas/{ALERTA}/revisar",
        headers=CABECERAS,
        json={"operation_id": OP, "nota": "Hablé con la familia"},
    )
    sin_nota = cliente.post(
        f"/api/v1/asistencia/alertas/{ALERTA}/revisar",
        headers=CABECERAS,
        json={"operation_id": OP},
    )
    nota_larga = cliente.post(
        f"/api/v1/asistencia/alertas/{ALERTA}/revisar",
        headers=CABECERAS,
        json={"operation_id": OP, "nota": "a" * 501},
    )
    descartada = cliente.post(
        f"/api/v1/asistencia/alertas/{ALERTA}/descartar",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "Ya tiene justificación en camino"},
    )
    sin_motivo = cliente.post(
        f"/api/v1/asistencia/alertas/{ALERTA}/descartar",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "no"},
    )
    assert con_nota.status_code == 200
    assert con_nota.json()["estado"] == "REVISADA"
    assert sin_nota.status_code == 200
    assert nota_larga.status_code == 422
    assert descartada.status_code == 200
    assert descartada.json()["motivo"] == "Ya tiene justificación en camino"
    assert sin_motivo.status_code == 422
    assert supabase.llamadas[0][1] == {
        "p_operation_id": OP,
        "p_alerta_id": ALERTA,
        "p_nota": "Hablé con la familia",
    }
    assert supabase.llamadas[1][1] == {"p_operation_id": OP, "p_alerta_id": ALERTA, "p_nota": None}
    assert supabase.llamadas[2][1] == {
        "p_operation_id": OP,
        "p_alerta_id": ALERTA,
        "p_motivo": "Ya tiene justificación en camino",
    }
    assert len(supabase.llamadas) == 3


def test_ya_cerrada_se_propaga_como_conflicto(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["alerta_descartar"] = ApiError(
        409, "alerta_ya_cerrada", "La alerta ya fue marcada como revisada por Auxiliar Uno."
    )
    respuesta = cliente.post(
        f"/api/v1/asistencia/alertas/{ALERTA}/descartar",
        headers=CABECERAS,
        json={"operation_id": OP, "motivo": "No corresponde"},
    )
    assert respuesta.status_code == 409
    assert respuesta.json()["error"]["codigo"] == "alerta_ya_cerrada"


def test_recalcular_y_configurar(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["alertas_recalcular"] = {
        "ejecucion_id": EJECUCION["id"],
        "estado": "HECHA",
        "fecha": "2026-10-29",
        "activa": True,
        "estudiantes": 612,
        "aulas": 20,
        "nuevas": 2,
        "actualizadas": 6,
        "caducadas": 0,
        "altas": 1,
        "duracion_ms": 910,
    }
    supabase.respuestas["alertas_configurar"] = {
        "activa": False,
        "actualizada_en": "2026-10-29T15:00:00+00:00",
        "actualizada_por": "Directora Prueba",
    }
    recalculo = cliente.post(
        "/api/v1/asistencia/alertas/recalcular", headers=CABECERAS, json={"operation_id": OP}
    )
    configuracion = cliente.post(
        "/api/v1/asistencia/alertas/configuracion",
        headers=CABECERAS,
        json={"operation_id": OP, "activa": False, "motivo": "Pedido de la dirección"},
    )
    sin_motivo = cliente.post(
        "/api/v1/asistencia/alertas/configuracion",
        headers=CABECERAS,
        json={"operation_id": OP, "activa": False},
    )
    assert recalculo.status_code == 200
    assert recalculo.json()["nuevas"] == 2
    assert configuracion.status_code == 200
    assert configuracion.json()["activa"] is False
    assert sin_motivo.status_code == 422
    assert supabase.llamadas[0] == (
        "alertas_recalcular",
        {"p_operation_id": OP},
        supabase.llamadas[0][2],
    )
    assert supabase.llamadas[1][1] == {
        "p_operation_id": OP,
        "p_activa": False,
        "p_motivo": "Pedido de la dirección",
    }


def test_permiso_denegado_se_propaga(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["alertas_configurar"] = ApiError(
        403, "permiso_denegado", "No tienes permiso para realizar esta operación."
    )
    respuesta = cliente.post(
        "/api/v1/asistencia/alertas/configuracion",
        headers=CABECERAS,
        json={"operation_id": OP, "activa": True, "motivo": "Se retoma"},
    )
    assert respuesta.status_code == 403


def test_patrones_de_f18_se_filtran_y_el_detalle_trae_los_companeros(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    """F18 (§6.18): los tipos nuevos pasan el filtro y «faltan juntos» trae a los compañeros."""
    supabase.respuestas["alertas_listar"] = {
        "total": 0,
        "abiertas": 0,
        "limite": 50,
        "desplazamiento": 0,
        "filas": [],
    }
    for tipo in ("DIA_FALTAS", "DIA_TARDANZAS", "FALTAN_JUNTOS"):
        respuesta = cliente.get(f"/api/v1/asistencia/alertas?tipo={tipo}", headers=CABECERAS)
        assert respuesta.status_code == 200, tipo
    companero = {
        "id": "33333333-0000-0000-0000-000000000002",
        "codigo": "EST-000008",
        "apellidos": "Benites",
        "nombres": "Luis",
        "juntos": 6,
    }
    supabase.respuestas["alerta_detalle"] = {
        **DETALLE,
        "tipo": "FALTAN_JUNTOS",
        "nivel": "MEDIA",
        "cifras": {"pares_aula": 378, "companeros": [{"estudiante_id": companero["id"]}]},
        "companeros": [companero],
    }
    respuesta = cliente.get(f"/api/v1/asistencia/alertas/{ALERTA}", headers=CABECERAS)
    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["tipo"] == "FALTAN_JUNTOS"
    assert cuerpo["companeros"] == [companero]
