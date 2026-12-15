"""Composición de la API. Aquí solo se registran middlewares, manejadores y routers."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI

from app.core.config import get_settings
from app.core.errors import registrar_manejadores
from app.core.health import router as health_router
from app.core.limite_cuerpo import LimiteCuerpoMiddleware
from app.core.registro import configurar_registro
from app.core.request_id import RequestIdMiddleware
from app.modules.access.router import router as access_router
from app.modules.alerts.router import router as alerts_router
from app.modules.assistant.router import router as assistant_router
from app.modules.attendance.router import router as attendance_router
from app.modules.corrections.router import router as corrections_router
from app.modules.credentials.router import router as credentials_router
from app.modules.family.avisos_router import router as avisos_router
from app.modules.family.router import router as family_router
from app.modules.family.vinculos_router import router as vinculos_router
from app.modules.imports.router import MAX_CUERPO, MENSAJE_DEMASIADO_GRANDE
from app.modules.imports.router import router as imports_router
from app.modules.incidents.router import router as incidents_router
from app.modules.monthly.router import router as monthly_router
from app.modules.movements.router import router as movements_router
from app.modules.operational_rules.router import router as operational_rules_router
from app.modules.reports.router import router as reports_router
from app.modules.risk.router import router as risk_router
from app.modules.school.router import router as school_router
from app.modules.students.router import router as students_router
from app.modules.tasks.router import router as tasks_router

API_PREFIX = "/api/v1"


@asynccontextmanager
async def ciclo_de_vida(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    problema = settings.problema_clave_secreta()
    if problema:
        logging.getLogger(__name__).error(
            "Configuración: %s. No se podrá invitar personal.", problema
        )
    # N-119: sin la clave de Turnstile la API arranca igual; solo el registro de
    # familias responde 503 hasta configurarla.
    if settings.captcha_obligatorio() and not settings.turnstile_secret_key.get_secret_value():
        logging.getLogger(__name__).error(
            "Configuración: falta TURNSTILE_SECRET_KEY. El registro de familias no está disponible."
        )
    # P1: sin el secreto compartido con el sitio, la IP del registro de familias se toma de una
    # cabecera que cualquiera puede mandar llamando a Render directamente.
    if settings.app_env == "production" and not settings.proxy_secreto.get_secret_value().strip():
        logging.getLogger(__name__).warning(
            "Configuración: falta PROXY_SECRETO. El límite por conexión del registro de familias"
            " se puede esquivar llamando a la API directamente."
        )
    # F17: sin Cloudflare el asistente responde solo con los botones de preguntas frecuentes.
    if not settings.asistente_configurado():
        logging.getLogger(__name__).info(
            "Configuración: sin CLOUDFLARE_ACCOUNT_ID o CLOUDFLARE_AI_TOKEN; el asistente"
            " funciona solo con preguntas frecuentes."
        )
    # Un solo cliente HTTP compartido; la identidad va en cada petición, nunca en el cliente.
    async with httpx.AsyncClient(timeout=settings.supabase_timeout_segundos) as http:
        app.state.http = http
        yield


def create_app() -> FastAPI:
    settings = get_settings()
    configurar_registro(settings.log_level, settings.log_formato)
    app = FastAPI(
        title="Asistencia QR — Alfonso Ugarte",
        version=settings.app_version,
        lifespan=ciclo_de_vida,
        # La documentación interactiva solo se publica fuera de producción.
        docs_url=None if settings.app_env == "production" else f"{API_PREFIX}/docs",
        redoc_url=None,
        openapi_url=None if settings.app_env == "production" else f"{API_PREFIX}/openapi.json",
    )
    # Interior al de X-Request-ID (se agrega antes): su 413 lleva el identificador.
    app.add_middleware(
        LimiteCuerpoMiddleware,
        prefijo=f"{API_PREFIX}/importaciones",
        maximo=MAX_CUERPO,
        mensaje=MENSAJE_DEMASIADO_GRANDE,
    )
    app.add_middleware(RequestIdMiddleware)
    registrar_manejadores(app)
    app.include_router(health_router, prefix=API_PREFIX)
    app.include_router(assistant_router, prefix=API_PREFIX)
    app.include_router(access_router, prefix=API_PREFIX)
    app.include_router(school_router, prefix=API_PREFIX)
    app.include_router(students_router, prefix=API_PREFIX)
    app.include_router(imports_router, prefix=API_PREFIX)
    app.include_router(credentials_router, prefix=API_PREFIX)
    app.include_router(attendance_router, prefix=API_PREFIX)
    app.include_router(corrections_router, prefix=API_PREFIX)
    app.include_router(movements_router, prefix=API_PREFIX)
    app.include_router(operational_rules_router, prefix=API_PREFIX)
    app.include_router(tasks_router, prefix=API_PREFIX)
    app.include_router(incidents_router, prefix=API_PREFIX)
    app.include_router(family_router, prefix=API_PREFIX)
    app.include_router(avisos_router, prefix=API_PREFIX)
    app.include_router(vinculos_router, prefix=API_PREFIX)
    app.include_router(monthly_router, prefix=API_PREFIX)
    app.include_router(reports_router, prefix=API_PREFIX)
    app.include_router(alerts_router, prefix=API_PREFIX)
    app.include_router(risk_router, prefix=API_PREFIX)
    return app


app = create_app()
