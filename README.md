# Sistema de asistencia QR — I. E. N.º 88021 «Alfonso Ugarte»

Sistema web para registrar y consultar la asistencia de los estudiantes de
secundaria: ingresos y salidas por QR o registro manual, justificaciones,
cierres diarios y mensuales, reportes oficiales, portal y avisos para las
familias, y alertas tempranas de patrones de asistencia.

> **Fuente de verdad:** [`docs/BASE_MAESTRA.md`](docs/BASE_MAESTRA.md).
> Léela antes de modificar cualquier cosa. Las decisiones de arquitectura
> están en [`docs/adr/`](docs/adr/).

## Estructura

| Carpeta | Contenido |
|---|---|
| `frontend/` | SPA React + TypeScript + Vite |
| `backend/` | API FastAPI (Python 3.13) |
| `supabase/` | Configuración, migraciones SQL y pruebas pgTAP |
| `docs/` | Base Maestra, ADR, guías, operación (despliegue y puesta en marcha), auditorías y registro de avances por fase |
| `.github/workflows/` | Integración continua |

## Requisitos de desarrollo

- Node.js 24 LTS y npm
- Python 3.13 o superior y [uv](https://docs.astral.sh/uv/)
- Docker (para la base de datos local de Supabase)
- Supabase CLI: fijada en `package.json` de la raíz (`npm ci` en la raíz)

Para probar la aplicación paso a paso (instalación, `.env`, primer administrador y
qué encender), ver [`docs/guias/instalacion-local.md`](docs/guias/instalacion-local.md).

## Comandos

```bash
# Frontend
cd frontend && npm ci && npm run dev        # desarrollo
npm run lint && npm run typecheck && npm test && npm run build

# Backend
cd backend && uv sync && uv run uvicorn app.main:app --reload
uv run ruff check . && uv run ruff format --check . && uv run mypy app && uv run pytest

# Base de datos local
npm run db:start            # levanta PostgreSQL + Auth locales (Docker)
npm run db:reset            # aplica migraciones desde cero
npm run db:test             # ejecuta pruebas pgTAP
npm run db:test:aislado     # TODA la batería SQL en una base efímera (lint, pgTAP, concurrencia)

# Punta a punta (Playwright): pila efímera completa con datos ficticios
DETENER=1 bash supabase/e2e/entorno_e2e.sh   # ver docs/guias/pruebas-punta-a-punta.md
```

## Reglas del repositorio

- **Nunca** se suben datos reales (nóminas, fotos, exportaciones) ni archivos
  `.env`. Las pruebas usan datos ficticios.
- Commits pequeños con [Conventional Commits](https://www.conventionalcommits.org/es/)
  en español, por ejemplo `feat(asistencia): registrar ingreso QR idempotente`.
- Una rama por fase o tarea (`fase-01/nucleo-datos`). Se integra a `main`
  mediante PR revisado. `main` siempre pasa la CI.
- Cada fase termina con un registro en [`docs/avances/`](docs/avances/).
