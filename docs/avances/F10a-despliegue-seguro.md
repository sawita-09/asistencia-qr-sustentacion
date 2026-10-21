# F10a — Despliegue seguro (D03 y D04)

- **Fecha:** 2026-10-21
- **Rama:** `fase-10a/despliegue-seguro` (desde `main` en `c046ef9`)
- **Objetivo:** dejar el sistema listo para publicarse en Render y Cloudflare Pages (Base §12)
  con lo que la Base exige antes de usar datos reales: sin tokens en la URL, CSP estricta y
  mismo origen (§11.2, §12.1; D03) y logs JSON sin datos sensibles (RNF-16; D04).

## Qué se hizo

| Pieza | Contenido |
|---|---|
| Enlaces de correo (D03) | Las plantillas llevan `{{ .RedirectTo }}?token_hash=…&type=invite\|recovery`. `NuevaContrasenaPage` borra el código de la URL y del historial y lo canjea con `verifyOtp` una sola vez. El cliente usa `flowType: 'pkce'` y no lee sesiones de la URL |
| Cabeceras (D03) | `frontend/despliegue/cabeceras.ts`: CSP (solo el sitio y Supabase; sin `unsafe-inline` ni `unsafe-eval`), `nosniff`, `DENY`, `no-referrer`, cámara solo propia, COOP y HSTS. La compilación escribe `dist/_headers`; `vite preview` sirve las mismas |
| Mismo origen (D03) | `frontend/functions/api/[[ruta]].ts` + `despliegue/proxy.ts`: `/api/*` → `BACKEND_URL`, sin cookies; si la API no responde, error 502 con el formato de la API |
| Logs (D04) | `LOG_FORMATO=json`: una línea JSON con `request_id` por evento; cada petición con ruta **sin consulta**; acceso de Uvicorn apagado; `httpx` solo advertencias |
| Render | `render.yaml` (Blueprint, Free, Virginia, uv fijado, Python 3.13, sin dependencias de desarrollo, `APP_ENV=production`) |
| Ping | `.github/workflows/mantener-activo.yml`: cada 10 min de lunes a viernes, 06:00–15:50 Lima (§12.2) |
| Guía | `docs/operacion/despliegue.md` (paso a paso y lista de comprobación) |

## Verificación

| Verificación | Resultado |
|---|---|
| Batería SQL (`db:test:aislado`) | 883 pgTAP, 6 concurrencia (sin cambios de base) |
| Backend | ruff, formato, mypy, **164 pytest** (formato JSON, ruta sin consulta, acceso apagado) |
| Frontend | oxlint, Prettier, tipos, **207 Vitest** (canje único del código, cabeceras, reenvío), build con `_headers` |
| Playwright | **17/17 con la CSP activa**: un fixture automático hace fallar cualquier prueba con una violación; la invitación real (Mailpit) usa el enlace nuevo |
| Mutaciones (en copias) | CSP sin Supabase → fallan 14 flujos; sin el guardián del canje → falla la prueba del código vencido |
| Comandos de Render | Compilación y arranque en una copia aislada: salud OK, `/docs` 404 en producción, logs JSON. **Hallazgo corregido:** con `--no-access-log`, el acceso de Uvicorn seguía imprimiendo la consulta (`?buscar=<DNI>`) |

## Límites

- No se probó en Render ni en Cloudflare reales (lo hace la usuaria con la guía).
- Sin límite de peticiones propio: los de Supabase Auth protegen el ingreso; en `pages.dev`
  no hay reglas de WAF. Revisar si aparece abuso.
- Los correos enviados con el formato anterior dejan de funcionar.
- D02 (contrato `openapi.json` en la CI y sobre de respuesta) sigue pendiente (N-35).
