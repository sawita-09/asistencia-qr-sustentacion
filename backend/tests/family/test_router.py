"""Contrato HTTP de las cuentas de familia (F11a). Las reglas se prueban con pgTAP."""

from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.errors import ApiError
from app.modules.family.captcha import SIN_PROXY, Turnstile, huella_conexion, ip_cliente
from tests.conftest import CABECERAS, CaptchaFalso, SupabaseFalso

OP = "99999999-0000-0000-0000-000000000a01"
USUARIO = "aaaaaaaa-1111-2222-3333-444444444444"
VIEJO = "bbbbbbbb-1111-2222-3333-444444444444"

REGISTRO: dict[str, Any] = {
    "operation_id": OP,
    "captcha": "token-del-widget",
    "correo": "rosa@familia.pe",
    "nombres": "Rosa",
    "apellidos": "Quispe Mamani",
    "tipo_documento": "DNI",
    "numero_documento": "41234567",
    "telefono": "987654321",
    "privacidad_version": "2026-10-22-borrador",
    "estudiante": "70000001",
    "fecha_nacimiento": "2012-05-01",
    "grado": 1,
    "seccion": "A",
    "parentesco": "MADRE",
}


def test_registro_reserva_invita_como_familia_y_confirma(
    cliente: TestClient, supabase: SupabaseFalso, captcha: CaptchaFalso
) -> None:
    supabase.respuestas["familia_registro_reservar"] = {
        "estado": "RESERVADA",
        "correo": "rosa@familia.pe",
        "usuario_id": None,
        "reemplazar_usuario_id": None,
    }
    supabase.respuestas["familia_registro_confirmar"] = {"estado": "CONFIRMADA"}
    respuesta = cliente.post(
        "/api/v1/familia/registro", json=REGISTRO, headers={"X-Cliente-IP": "190.12.34.56"}
    )
    assert respuesta.status_code == 201
    assert respuesta.json() == {"estado": "REGISTRADA", "correo": "rosa@familia.pe"}
    assert captcha.verificados == [("token-del-widget", "190.12.34.56")]
    assert supabase.nombres_llamados() == [
        "familia_registro_reservar",
        "auth.invitar",
        "familia_registro_confirmar",
    ]
    reserva = supabase.llamadas[0]
    assert reserva[2] == "service_role"
    # La IP nunca llega a la base: solo su huella.
    assert "190.12.34.56" not in str(reserva[1])
    assert len(reserva[1]["p_huella_conexion"]) == 64
    assert supabase.llamadas[1][1]["datos"] == {"tipo": "FAMILIA"}
    assert supabase.llamadas[1][1]["redirigir_a"].endswith("/activar")
    assert supabase.llamadas[2][1] == {"p_operation_id": OP, "p_usuario_id": USUARIO}


def test_datos_que_no_coinciden_responden_igual_y_no_crean_nada(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["familia_registro_reservar"] = {"estado": "NO_VERIFICADO"}
    respuesta = cliente.post("/api/v1/familia/registro", json=REGISTRO)
    assert respuesta.status_code == 422
    assert respuesta.json()["error"]["codigo"] == "datos_no_verificados"
    assert supabase.nombres_llamados() == ["familia_registro_reservar"]


@pytest.mark.parametrize(
    ("estado", "http", "codigo"),
    [
        ("LIMITADO", 429, "demasiados_intentos"),
        ("CORREO_EN_USO", 409, "correo_en_uso"),
        ("CORREO_PERSONAL", 409, "correo_personal"),
    ],
)
def test_rechazos_del_registro(
    cliente: TestClient, supabase: SupabaseFalso, estado: str, http: int, codigo: str
) -> None:
    supabase.respuestas["familia_registro_reservar"] = {"estado": estado}
    respuesta = cliente.post("/api/v1/familia/registro", json=REGISTRO)
    assert respuesta.status_code == http
    assert respuesta.json()["error"]["codigo"] == codigo
    assert "auth.invitar" not in supabase.nombres_llamados()


def test_reemplaza_la_cuenta_sin_confirmar_antes_de_invitar(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["familia_registro_reservar"] = {
        "estado": "RESERVADA",
        "correo": "rosa@familia.pe",
        "usuario_id": None,
        "reemplazar_usuario_id": VIEJO,
    }
    supabase.respuestas["familia_registro_confirmar"] = {"estado": "CONFIRMADA"}
    assert cliente.post("/api/v1/familia/registro", json=REGISTRO).status_code == 201
    assert supabase.nombres_llamados()[1:3] == ["auth.eliminar", "auth.invitar"]
    assert supabase.llamadas[1][1] == {"usuario_id": VIEJO}


def test_si_falla_la_confirmacion_se_borra_el_usuario_recien_creado(
    cliente: TestClient, supabase: SupabaseFalso
) -> None:
    supabase.respuestas["familia_registro_reservar"] = {
        "estado": "RESERVADA",
        "correo": "rosa@familia.pe",
        "usuario_id": None,
        "reemplazar_usuario_id": None,
    }
    supabase.respuestas["familia_registro_confirmar"] = ApiError(
        409, "usuario_no_corresponde", "El usuario no corresponde a este registro."
    )
    assert cliente.post("/api/v1/familia/registro", json=REGISTRO).status_code == 409
    assert supabase.nombres_llamados()[-1] == "auth.eliminar"


def test_captcha_rechazado_no_toca_la_base(
    cliente: TestClient, supabase: SupabaseFalso, captcha: CaptchaFalso
) -> None:
    captcha.error = ApiError(422, "captcha_invalido", "Vuelve a marcar la casilla.")
    respuesta = cliente.post("/api/v1/familia/registro", json=REGISTRO)
    assert respuesta.status_code == 422
    assert supabase.llamadas == []


def test_el_registro_valida_la_forma(cliente: TestClient, supabase: SupabaseFalso) -> None:
    sin_captcha = cliente.post("/api/v1/familia/registro", json={**REGISTRO, "captcha": ""})
    grado_seis = cliente.post("/api/v1/familia/registro", json={**REGISTRO, "grado": 6})
    pasaporte = cliente.post(
        "/api/v1/familia/registro", json={**REGISTRO, "tipo_documento": "PASAPORTE"}
    )
    vecino = cliente.post("/api/v1/familia/registro", json={**REGISTRO, "parentesco": "VECINO"})
    extra = cliente.post("/api/v1/familia/registro", json={**REGISTRO, "rol": "ADMIN"})
    assert [r.status_code for r in (sin_captcha, grado_seis, pasaporte, vecino, extra)] == [422] * 5
    assert supabase.llamadas == []


def test_aviso_de_privacidad_publico(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["familia_aviso_privacidad"] = {
        "version": "2026-10-22-borrador",
        "texto": "Aviso…",
        "borrador": True,
    }
    respuesta = cliente.get("/api/v1/familia/aviso-privacidad")
    assert respuesta.json()["borrador"] is True
    assert supabase.llamadas[0][2] == "service_role"


def test_resumen_y_solicitud_desde_la_sesion(cliente: TestClient, supabase: SupabaseFalso) -> None:
    supabase.respuestas["familia_resumen"] = {
        "apoderado": {
            "tipo_documento": "DNI",
            "numero_documento": "41234567",
            "telefono": "987654321",
            "privacidad_version": "2026-10-22-borrador",
        },
        "solicitudes": [
            {
                "id": "cccccccc-1111-2222-3333-444444444444",
                "grado": 1,
                "seccion": "A",
                "parentesco": "MADRE",
                "parentesco_otro": None,
                "estado": "PENDIENTE",
                "solicitado_en": "2026-10-22T15:00:00+00:00",
                "resuelto_en": None,
                "motivo": None,
                "estudiante": None,
            }
        ],
    }
    resumen = cliente.get("/api/v1/familia/resumen", headers=CABECERAS)
    assert resumen.json()["solicitudes"][0]["estudiante"] is None
    assert supabase.llamadas[0][2] != "service_role"

    supabase.respuestas["familia_solicitar_vinculo"] = {
        "estado": "SOLICITADA",
        "solicitud_id": "dddddddd-1111-2222-3333-444444444444",
    }
    datos = {
        k: REGISTRO[k] for k in ("estudiante", "fecha_nacimiento", "grado", "seccion", "parentesco")
    }
    respuesta = cliente.post(
        "/api/v1/familia/vinculos", headers=CABECERAS, json={"operation_id": OP, **datos}
    )
    assert respuesta.status_code == 201
    assert supabase.llamadas[1][1]["p_tipo_documento"] is None

    supabase.respuestas["familia_solicitar_vinculo"] = {"estado": "YA_SOLICITADO"}
    repetida = cliente.post(
        "/api/v1/familia/vinculos", headers=CABECERAS, json={"operation_id": OP, **datos}
    )
    assert repetida.status_code == 409
    sin_sesion = cliente.post("/api/v1/familia/vinculos", json={"operation_id": OP, **datos})
    assert sin_sesion.status_code == 401


def test_huella_de_conexion_estable_y_sin_la_ip() -> None:
    settings = Settings(supabase_secret_key="sb_secret_prueba")  # type: ignore[arg-type]  # noqa: S106 (ficticia)
    huella = huella_conexion("190.12.34.56", settings)
    assert huella == huella_conexion("190.12.34.56", settings)
    assert huella != huella_conexion("190.12.34.57", settings)
    assert "190" not in huella


async def test_turnstile_se_verifica_en_el_servidor() -> None:
    def responder(peticion: httpx.Request) -> httpx.Response:
        cuerpo = peticion.content.decode()
        return httpx.Response(200, json={"success": "response=bueno" in cuerpo})

    http = httpx.AsyncClient(transport=httpx.MockTransport(responder))
    settings = Settings(app_env="production", turnstile_secret_key="clave")  # type: ignore[arg-type]  # noqa: S106 (ficticia)
    verificador = Turnstile(http, settings)
    await verificador.verificar("bueno", "1.2.3.4", "r")
    with pytest.raises(ApiError) as error:
        await verificador.verificar("malo", "1.2.3.4", "r")
    assert error.value.codigo == "captcha_invalido"

    sin_clave = Turnstile(http, Settings(app_env="production"))
    with pytest.raises(ApiError) as falta:
        await sin_clave.verificar("bueno", None, "r")
    assert falta.value.status_code == 503
    # En pruebas no se verifica (N-113).
    await Turnstile(http, Settings(app_env="test")).verificar("cualquiera", None, "r")
    await http.aclose()


def test_sin_clave_de_turnstile_la_api_arranca_y_solo_el_registro_falla(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """N-119: fusionar antes de configurar Render no deja sin sistema al personal."""
    from app.core.config import get_settings
    from app.main import create_app

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("TURNSTILE_SECRET_KEY", "")
    get_settings.cache_clear()
    try:
        with TestClient(create_app()) as cliente_real:
            assert cliente_real.get("/api/v1/health").status_code == 200
            respuesta = cliente_real.post("/api/v1/familia/registro", json=REGISTRO)
            assert respuesta.status_code == 503
            assert respuesta.json()["error"]["codigo"] == "configuracion_incompleta"
    finally:
        get_settings.cache_clear()


def _peticion(cabeceras: dict[str, str]) -> Any:
    """Petición mínima de Starlette para probar `ip_cliente` sin levantar la app."""
    from starlette.requests import Request

    return Request(
        {
            "type": "http",
            "headers": [(k.lower().encode(), v.encode()) for k, v in cabeceras.items()],
            "client": ("10.0.0.9", 1234),
        }
    )


def test_sin_secreto_de_proxy_se_cree_la_ip_del_sitio_como_antes() -> None:
    ajustes = Settings(proxy_secreto="")
    assert ip_cliente(_peticion({"X-Cliente-IP": "190.12.34.56"}), ajustes) == "190.12.34.56"
    assert ip_cliente(_peticion({}), ajustes) == "10.0.0.9"


def test_con_secreto_solo_se_cree_la_ip_que_llega_con_el_secreto() -> None:
    """P1: quien llama a Render directamente no puede inventar su IP."""
    ajustes = Settings(proxy_secreto="secreto-del-sitio")
    con_secreto = {"X-Cliente-IP": "190.12.34.56", "X-Proxy-Secreto": "secreto-del-sitio"}
    assert ip_cliente(_peticion(con_secreto), ajustes) == "190.12.34.56"
    for cabeceras in (
        {"X-Cliente-IP": "1.2.3.4"},
        {"X-Cliente-IP": "1.2.3.4", "X-Proxy-Secreto": "otro"},
        {"X-Proxy-Secreto": ""},
        {},
    ):
        assert ip_cliente(_peticion(cabeceras), ajustes) == SIN_PROXY
    # Todas las llamadas directas comparten una sola huella: el límite por conexión las alcanza.
    assert huella_conexion(SIN_PROXY, ajustes) == huella_conexion(SIN_PROXY, ajustes)
    assert huella_conexion(SIN_PROXY, ajustes) != huella_conexion("1.2.3.4", ajustes)


def test_registro_llamado_directo_no_pasa_una_ip_inventada_al_captcha(
    cliente: TestClient,
    supabase: SupabaseFalso,
    captcha: CaptchaFalso,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """P1: con PROXY_SECRETO, una IP sin el secreto no llega a Turnstile ni a la huella."""
    from app.modules.family import router as modulo

    ajustes = Settings(proxy_secreto="secreto-del-sitio", supabase_secret_key="sb_secret_prueba")  # type: ignore[arg-type]  # noqa: S106 (ficticia)
    monkeypatch.setattr(modulo, "get_settings", lambda: ajustes)
    supabase.respuestas["familia_registro_reservar"] = {"estado": "NO_VERIFICADO"}
    respuesta = cliente.post(
        "/api/v1/familia/registro", json=REGISTRO, headers={"X-Cliente-IP": "1.2.3.4"}
    )
    assert respuesta.status_code == 422  # la respuesta de la reserva da igual aquí
    assert captcha.verificados == [("token-del-widget", None)]
    assert supabase.llamadas[0][1]["p_huella_conexion"] == huella_conexion(SIN_PROXY, ajustes)
