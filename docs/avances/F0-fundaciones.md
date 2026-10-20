# F0 — Fundaciones

- **Fecha:** 2026-10-19
- **Rama:** `fase-00/fundaciones`
- **Objetivo (Base Maestra §15):** proyecto vacío que compila y pasa la CI.

## Qué se hizo

| Commit | Contenido |
|---|---|
| `chore: inicializar repositorio…` | `.gitignore` que bloquea `.env`, nóminas, fotos y exportaciones; LF en todo el repositorio; `.editorconfig`; README |
| `docs: agregar Base Maestra…` | `docs/BASE_MAESTRA.md` (copia vigente) y ADR-01 a ADR-12 |
| `chore(db): inicializar configuración…` | `supabase/config.toml` endurecido (solo esquema `api`, sin exposición automática, sin realtime ni storage, registro público desactivado); guía de migraciones |
| `feat(backend): crear esqueleto…` | FastAPI con `/api/v1/health`, `X-Request-ID`, configuración, `uv.lock`, ruff, mypy estricto, pytest |
| `feat(frontend): crear esqueleto…` | React + TypeScript estricto + Vite + Tailwind, oxlint, Prettier, Vitest |
| `ci: agregar integración continua…` | GitHub Actions: backend, frontend y gitleaks |

## Verificación local

- Backend: `ruff check`, `ruff format --check` y `mypy app` sin observaciones; `pytest`: 4 pruebas aprobadas (Python 3.14 local; la CI usa 3.13).
- Frontend: `lint`, `format:check`, `typecheck`, `test` (1 prueba) y `build` correctos.
- La CI de GitHub **todavía no se ha ejecutado**: lo hará al subir la rama.

## Observaciones

- `starlette.testclient` avisa que el uso de `httpx` en el cliente de pruebas está obsoleto. No afecta; se revisará al actualizar dependencias.
- La base local de Supabase (`npx supabase start`) se levantará en F1, cuando exista la primera migración. La primera vez descarga varias imágenes de Docker.
- El proyecto Supabase en la nube (plan gratuito) se crea cuando haga falta desplegar; las claves irán solo en variables de entorno, nunca en el repositorio.

## Siguiente fase

**F1 — Núcleo de datos y seguridad:** esquemas `app` y `api`, configuración institucional, fecha escolar, auditoría, operaciones idempotentes, privilegios base y pruebas pgTAP que demuestren que `anon` y `authenticated` no acceden a las tablas.
