"""Configuración de la API, leída de variables de entorno (ver `.env.example`)."""

from functools import lru_cache
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: Literal["local", "test", "staging", "production"] = "local"
    app_version: str = "0.1.0"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    # json en producción (RNF-16): una línea JSON por evento, con request_id.
    log_formato: Literal["texto", "json"] = "texto"

    # Supabase. Los valores por defecto apuntan a la base local (`npm run db:start`).
    supabase_url: str = "http://127.0.0.1:54321"
    # Clave pública: identifica el proyecto ante la API de datos; el permiso real
    # lo da el JWT del usuario que se reenvía en cada RPC (ADR-04).
    supabase_publishable_key: str = ""
    # Clave secreta: SOLO para administrar Auth (invitar o eliminar usuarios).
    supabase_secret_key: SecretStr = SecretStr("")
    supabase_timeout_segundos: float = 10.0

    # URL pública del frontend (enlaces de invitación y recuperación).
    frontend_url: str = "http://127.0.0.1:5173"

    # Cloudflare Turnstile (CAPTCHA del registro de familias, N-101). En pruebas
    # (APP_ENV=test) no se verifica; sin ella, solo el registro responde 503 (N-119).
    # Para desarrollo local sirve la clave de prueba de Cloudflare que siempre aprueba.
    turnstile_secret_key: SecretStr = SecretStr("")

    # Secreto compartido con la función de Cloudflare Pages (hallazgo P1). Con él, la API solo
    # cree la IP que manda el sitio (X-Cliente-IP) si llega también X-Proxy-Secreto; quien llame
    # a Render directamente no puede inventar su IP para esquivar el límite del registro de
    # familias (N-112). Vacío: se cree la cabecera, como antes (desarrollo y pruebas).
    proxy_secreto: SecretStr = SecretStr("")

    # Clave pública VAPID de los avisos Web Push (F11e). Es pública: el navegador la usa
    # para suscribirse. Sin ella, los avisos figuran como no disponibles (como N-119).
    vapid_public_key: str = ""

    # Asistente de consultas (F17). «local» (por defecto): clasificador propio entrenado, sin
    # servicios externos; la frase no sale del sistema. «workers_ai»: Cloudflare Workers AI
    # (ADR-18); sin cuenta o sin token, solo los botones de preguntas frecuentes (RF-ASE-08).
    asistente_interprete: Literal["local", "workers_ai"] = "local"
    cloudflare_account_id: str = ""
    cloudflare_ai_token: SecretStr = SecretStr("")
    asistente_modelo: str = "@cf/mistralai/mistral-small-3.1-24b-instruct"

    def asistente_configurado(self) -> bool:
        if self.asistente_interprete == "local":
            return True
        return bool(
            self.cloudflare_account_id.strip()
            and self.cloudflare_ai_token.get_secret_value().strip()
        )

    def captcha_obligatorio(self) -> bool:
        return self.app_env != "test"

    def problema_clave_secreta(self) -> str | None:
        """Explica por qué la clave secreta no sirve para administrar Auth (sin revelarla).

        Una clave publicable en su lugar hace que Auth responda 401 al invitar,
        aunque las RPC (que usan el JWT del usuario) funcionen.
        """
        clave = self.supabase_secret_key.get_secret_value().strip()
        if not clave:
            return "SUPABASE_SECRET_KEY está vacía"
        if clave.startswith("sb_publishable_") or clave == self.supabase_publishable_key.strip():
            return "SUPABASE_SECRET_KEY contiene la clave publicable, no la secreta (sb_secret_…)"
        return None


@lru_cache
def get_settings() -> Settings:
    return Settings()
