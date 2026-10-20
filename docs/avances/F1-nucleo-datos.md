# F1 — Núcleo de datos y seguridad

- **Fecha:** 2026-10-19
- **Rama:** `fase-01/nucleo-datos` (parte de `fase-00/fundaciones`)
- **Objetivo (Base Maestra §15):** núcleo SQL y pruebas que demuestren que `anon` y `authenticated` no acceden a las tablas.

## Qué se hizo

| Commit | Contenido |
|---|---|
| `chore(db): fijar la versión de Supabase CLI…` | `package.json` raíz con supabase 2.121.0 y scripts `db:*` |
| `fix(db): mantener activo el inicio de sesión…` | Corrige la configuración de F0 (ver «Hallazgos») |
| `feat(db): crear esquemas app y api…` | Esquemas, privilegios mínimos, `app.lanzar()` y prueba de seguridad global |
| `feat(db): agregar institución y fecha escolar…` | `app.institucion`, fecha y hora escolar, `api.reloj_escolar()` |
| `feat(db): agregar auditoría inmutable…` | `app.auditoria`, actor (usuario o sistema), `request_id`, inmutabilidad |
| `feat(db): agregar registro de operaciones idempotentes` | `app.operacion_idempotente` e `idempotencia_iniciar` / `idempotencia_registrar` |
| `ci: verificar migraciones, lint SQL y pruebas pgTAP` | Nuevo trabajo de base de datos en la CI |

## Verificación local

- `supabase db reset`: las 4 migraciones se aplican desde cero sin errores.
- `supabase db lint` (app, api): sin advertencias.
- `supabase test db`: **49 pruebas aprobadas** (00: 17, 01: 10, 02: 13, 03: 9).
- **Prueba de que las pruebas detectan fallos:** al conceder a propósito `SELECT` sobre `app.auditoria` a `authenticated` y crear una función de `api` sin `SECURITY DEFINER`, la prueba 00 falló en 3 comprobaciones (cambios revertidos).
- **Prueba de punta a punta con la API local:**
  - `anon` → `rpc/reloj_escolar`: 401.
  - `anon` → tablas: no existen en la API.
  - Esquema `app`: «Invalid schema» (no expuesto).
  - Usuario autenticado → `rpc/reloj_escolar`: 200 con fecha y hora de Lima.
  - Registro público (`signup`): rechazado.

## Hallazgos

- `[auth.email] enable_signup = false` (puesto en F0) **desactivaba el inicio de sesión por correo**. Se corrigió: el registro público se bloquea solo con `[auth] enable_signup = false`.
- `db lint` detectó que `app.actor_actual` no podía ser `STABLE` (puede lanzar error). Se corrigió antes del commit.
- En este equipo, Docker se usa mediante `newgrp docker` hasta que la sesión reconozca el grupo (ver la guía de migraciones).

## Siguiente fase

**F2 — Acceso:** cuentas de personal y roles, asignaciones docentes, invitación por correo, inicio de sesión, inactividad de una hora en el servidor, cambio de operador, regla del último administrador e interfaz de inicio.
