"""Acceso a Supabase: RPC con el JWT del usuario y administración de Auth.

- Las RPC se invocan SIEMPRE con el token del usuario (ADR-04): la base de datos
  verifica el JWT, la sesión, la cuenta y los permisos.
- La clave secreta se usa para invitar o eliminar usuarios en Auth y, como
  service_role, solo para las RPC del registro público de familias (F11a), que no
  tienen un usuario detrás (la base le niega todas las demás).
- Los errores se traducen al formato único de la API (`ApiError`).
"""

import logging
import re
from typing import Any
from uuid import UUID

import httpx
from fastapi import Request

from app.core.config import Settings, get_settings
from app.core.errors import ApiError
from app.core.request_id import REQUEST_ID_HEADER

logger = logging.getLogger(__name__)

_ERROR_NEGOCIO = re.compile(r"^PT(\d{3})$")
_ERRORES_DE_TOKEN = {"PGRST301", "PGRST302", "PGRST303"}
_LIMITES_DE_AUTH = {"over_email_send_rate_limit", "over_request_rate_limit"}


def _sesion_invalida() -> ApiError:
    return ApiError(401, "sesion_invalida", "La sesión no es válida. Inicia sesión nuevamente.")


class BaseSaturadaError(ApiError):
    """La base o la API de datos no dieron abasto: tiempo de espera agotado (57014), sin
    conexiones libres (53300, PGRST000-003), 429, 503 o 504, o el pedido no recibió respuesta a
    tiempo. Para el resto de la API es el mismo error de siempre (mismo estado y código); el
    asistente lo distingue para decir «hay muchas consultas» (hallazgo 24, 12-12-2026)."""


# Estados HTTP y códigos de PostgreSQL / PostgREST que indican saturación, no un fallo de la
# consulta: statement_timeout, demasiadas conexiones y el pool de PostgREST agotado.
_ESTADOS_SATURACION = frozenset({429, 503, 504})
_CODIGOS_SATURACION = frozenset({"57014", "53300", "PGRST000", "PGRST001", "PGRST002", "PGRST003"})


def _servicio_no_disponible(saturado: bool = False) -> ApiError:
    clase = BaseSaturadaError if saturado else ApiError
    return clase(
        503,
        "servicio_no_disponible",
        "El servicio de datos no responde. Intenta nuevamente en unos segundos.",
    )


def _configuracion_incompleta() -> ApiError:
    # Nada llegó a Auth: el rechazo es definitivo (el frontend no lo trata como incierto).
    return ApiError(
        503,
        "configuracion_incompleta",
        "El servidor no está configurado para crear cuentas y no se creó ninguna. "
        "Avisa al responsable técnico.",
    )


def error_desde_postgrest(respuesta: httpx.Response, request_id: str) -> ApiError:
    """Traduce una respuesta de error de la API de datos a `ApiError`."""
    try:
        cuerpo = respuesta.json()
    except ValueError:
        cuerpo = {}
    if not isinstance(cuerpo, dict):
        cuerpo = {}

    codigo_pg = str(cuerpo.get("code") or "")
    negocio = _ERROR_NEGOCIO.match(codigo_pg)
    if negocio:
        # Error de negocio lanzado con app.lanzar(): estado HTTP, código estable y mensaje.
        return ApiError(
            int(negocio.group(1)),
            str(cuerpo.get("hint") or "error_negocio"),
            str(cuerpo.get("message") or "La operación no se pudo completar."),
        )
    if codigo_pg in _ERRORES_DE_TOKEN or respuesta.status_code == 401:
        return _sesion_invalida()
    if codigo_pg == "42501":
        return ApiError(403, "permiso_denegado", "No tienes permiso para realizar esta operación.")

    logger.error(
        "Error no previsto de la API de datos (request_id=%s, estado=%s, codigo=%s)",
        request_id,
        respuesta.status_code,
        codigo_pg,
    )
    saturada = respuesta.status_code in _ESTADOS_SATURACION or codigo_pg in _CODIGOS_SATURACION
    clase = BaseSaturadaError if saturada else ApiError
    return clase(502, "error_base_datos", "No se pudo completar la operación. Intenta nuevamente.")


class SupabaseClient:
    def __init__(self, http: httpx.AsyncClient, settings: Settings) -> None:
        self._http = http
        self._settings = settings

    @property
    def _base(self) -> str:
        return self._settings.supabase_url.rstrip("/")

    async def rpc(
        self, nombre: str, parametros: dict[str, Any], token: str, request_id: str
    ) -> Any:
        """Invoca `api.<nombre>` con el JWT del usuario."""
        if not self._settings.supabase_publishable_key:
            logger.error("Falta SUPABASE_PUBLISHABLE_KEY en la configuración")
            raise _servicio_no_disponible()
        try:
            respuesta = await self._http.post(
                f"{self._base}/rest/v1/rpc/{nombre}",
                json=parametros,
                headers={
                    "apikey": self._settings.supabase_publishable_key,
                    "Authorization": f"Bearer {token}",
                    "Content-Profile": "api",
                    "Accept-Profile": "api",
                    REQUEST_ID_HEADER: request_id,
                },
            )
        except httpx.HTTPError as exc:
            logger.warning(
                "Supabase no respondió (request_id=%s): %s", request_id, type(exc).__name__
            )
            raise _servicio_no_disponible(isinstance(exc, httpx.TimeoutException)) from exc

        if respuesta.is_success:
            return respuesta.json() if respuesta.content else None
        raise error_desde_postgrest(respuesta, request_id)

    async def rpc_servicio(self, nombre: str, parametros: dict[str, Any], request_id: str) -> Any:
        """Invoca `api.<nombre>` como service_role (registro público de familias)."""
        clave = self._cabeceras_admin()["apikey"]
        cabeceras = {
            "apikey": clave,
            "Content-Profile": "api",
            "Accept-Profile": "api",
            REQUEST_ID_HEADER: request_id,
        }
        # Las claves antiguas (JWT de service_role) también van como portador.
        if not clave.startswith("sb_"):
            cabeceras["Authorization"] = f"Bearer {clave}"
        try:
            respuesta = await self._http.post(
                f"{self._base}/rest/v1/rpc/{nombre}", json=parametros, headers=cabeceras
            )
        except httpx.HTTPError as exc:
            logger.warning(
                "Supabase no respondió (request_id=%s): %s", request_id, type(exc).__name__
            )
            raise _servicio_no_disponible() from exc
        if respuesta.is_success:
            return respuesta.json() if respuesta.content else None
        raise error_desde_postgrest(respuesta, request_id)

    def exigir_administracion_auth(self) -> None:
        """Rechaza antes de cualquier efecto si la clave secreta no sirve para Auth."""
        problema = self._settings.problema_clave_secreta()
        if problema:
            logger.error("No se puede administrar Auth: %s", problema)
            raise _configuracion_incompleta()

    def _cabeceras_admin(self) -> dict[str, str]:
        self.exigir_administracion_auth()
        return {"apikey": self._settings.supabase_secret_key.get_secret_value().strip()}

    async def invitar(
        self,
        correo: str,
        redirigir_a: str,
        request_id: str,
        datos: dict[str, str] | None = None,
    ) -> UUID:
        """Crea el usuario en Auth y envía el correo de invitación. Devuelve su id.

        `datos` va a los metadatos del usuario: la plantilla del correo distingue
        con `.Data.tipo` a una familia del personal (N-106).
        """
        try:
            respuesta = await self._http.post(
                f"{self._base}/auth/v1/invite",
                params={"redirect_to": redirigir_a},
                json={"email": correo, **({"data": datos} if datos else {})},
                headers=self._cabeceras_admin(),
            )
        except httpx.HTTPError as exc:
            raise _servicio_no_disponible() from exc

        if respuesta.is_success:
            return UUID(str(respuesta.json()["id"]))

        try:
            cuerpo = respuesta.json()
        except ValueError:
            cuerpo = {}
        if not isinstance(cuerpo, dict):
            cuerpo = {}
        codigo = str(cuerpo.get("error_code") or "")
        if codigo == "email_exists":
            raise ApiError(409, "correo_en_uso", "Ya existe una cuenta con ese correo.")
        # Los mensajes de Auth son genéricos («Error sending invite email»): no
        # contienen el correo. Se recortan por si acaso.
        logger.error(
            "Auth rechazó la invitación (request_id=%s, estado=%s, codigo=%s, mensaje=%s)",
            request_id,
            respuesta.status_code,
            codigo,
            str(cuerpo.get("msg") or cuerpo.get("message") or "")[:120],
        )
        if respuesta.status_code == 429 or codigo in _LIMITES_DE_AUTH:
            raise ApiError(
                429,
                "limite_de_correos",
                "Se alcanzó el límite de envío de correos. Espera unos minutos y vuelve a "
                "intentar: no se creó ninguna cuenta.",
            )
        if respuesta.status_code in (401, 403):
            # La clave no autoriza a administrar Auth: es un problema de configuración.
            raise _configuracion_incompleta()
        if respuesta.status_code < 500:
            # Auth rechazó la petición antes de crear el usuario (la creación y el
            # envío del correo van en una sola transacción): el resultado es cierto.
            raise ApiError(
                502,
                "invitacion_rechazada",
                "El servicio de cuentas rechazó la invitación y no se creó ninguna cuenta. "
                "Si se repite, revisa la configuración del correo del proyecto.",
            )
        # 5xx de Auth (por ejemplo, el servidor de correo no respondió): no se
        # puede asegurar qué ocurrió; reintentar con la misma clave es seguro.
        raise ApiError(
            502, "error_invitacion", "No se pudo enviar la invitación. Intenta nuevamente."
        )

    async def eliminar_usuario(self, usuario_id: UUID, request_id: str) -> bool:
        """Compensación: elimina un usuario de Auth recién invitado. No lanza errores.

        Si el usuario ya tiene cuenta en el sistema, la base de datos impide el
        borrado (clave foránea), de modo que nunca se pierde una cuenta confirmada.
        """
        try:
            respuesta = await self._http.delete(
                f"{self._base}/auth/v1/admin/users/{usuario_id}",
                headers=self._cabeceras_admin(),
            )
        except (httpx.HTTPError, ApiError):
            logger.error("No se pudo compensar la invitación (request_id=%s)", request_id)
            return False
        if not respuesta.is_success:
            logger.error(
                "Auth no eliminó el usuario de la invitación fallida (request_id=%s, estado=%s)",
                request_id,
                respuesta.status_code,
            )
        return respuesta.is_success


def get_supabase(request: Request) -> SupabaseClient:
    http: httpx.AsyncClient = request.app.state.http
    return SupabaseClient(http, get_settings())
