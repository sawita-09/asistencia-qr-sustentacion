"""Composición de la API. Aquí solo se registran middlewares y routers; sin lógica de negocio."""

from fastapi import FastAPI

from app.core.config import get_settings
from app.core.health import router as health_router
from app.core.request_id import RequestIdMiddleware

API_PREFIX = "/api/v1"


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Asistencia QR — Alfonso Ugarte",
        version=settings.app_version,
        # La documentación interactiva solo se publica fuera de producción.
        docs_url=None if settings.app_env == "production" else f"{API_PREFIX}/docs",
        redoc_url=None,
        openapi_url=None if settings.app_env == "production" else f"{API_PREFIX}/openapi.json",
    )
    app.add_middleware(RequestIdMiddleware)
    app.include_router(health_router, prefix=API_PREFIX)
    return app


app = create_app()
