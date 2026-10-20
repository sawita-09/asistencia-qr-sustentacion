# F3 — Organización escolar

- **Fecha:** 2026-10-20
- **Rama:** `fase-03/organizacion-escolar` (parte de `fase-02/acceso` en `4d558cb`, ya estabilizada)
- **Objetivo (Base Maestra §15):** años escolares (preparación y activo), aulas, calendario con patrón semanal y excepciones, horario versionado con excepciones, información institucional editable y asignaciones docentes (movidas desde F2). Cierre: **validaciones de horario y precedencia probadas**.

## Qué se hizo

### Base de datos (5 migraciones nuevas, `20261020100000` a `20261020100400`)

| Commit | Contenido |
|---|---|
| `feat(db): años escolares, catálogo de grados y aulas` | `app.grado` (1–5 con nombre en palabras), `app.anio_escolar` (rango inclusivo, sin solapes, **un solo ACTIVO**; al activar el siguiente, el anterior pasa a `EN_CIERRE`, §7.9), `app.aula` (año + grado + sección, única; se inhabilita, no se borra). RPC: crear/activar/corregir fechas de años, crear aulas, cambiar estado, listar |
| `feat(db): calendario escolar…` | `app.calendario_excepcion` (fecha × alcance INSTITUCION/GRADO/AULA × tipo NO_LECTIVO/JORNADA_ESPECIAL/INTERRUPCION con hora); una sola regla por prioridad y fecha; **`app.dia_escolar(aula, fecha)`** resuelve aula > grado > institución > patrón (lunes–viernes dentro del año). Configuran ADMIN y AUXILIAR con motivo |
| `feat(db): horario general versionado…` | `app.horario_version` (validación §7.3 en RPC y CHECK), `app.horario_excepcion` (misma precedencia), **`app.horario_efectivo(aula, fecha, instante)`**. Sin versión sembrada: se configura al instalar |
| `feat(db): consultar y editar la información institucional` | `api.institucion_consultar` (cualquier personal) y `api.institucion_actualizar` (ADMIN, motivo, auditoría antes/después). La zona horaria no se edita desde la aplicación |
| `feat(db): asignaciones docentes…` | `app.asignacion_docente` (CURSO/TUTORIA, vigencia dentro del año, `EXCLUDE` con `btree_gist` contra solapes), solo cuentas con rol DOCENTE y aulas activas; terminar acorta con motivo; `app.aulas_asignadas` para la autorización por ámbito; inhabilitar un aula exige terminar sus asignaciones |

### Backend

`app/modules/school` (`router.py`, `schemas.py`): rutas `/anios`, `/grados`, `/aulas`, `/calendario`, `/horarios`, `/institucion`, `/asignaciones-docentes`, todas reenviando a las RPC con el JWT del usuario. UUID, fechas y horas viajan como texto ISO.

### Frontend

`features/organizacion/`: **Años y aulas**, **Calendario** (con consulta «¿cómo queda un día?»), **Horarios** (versión vigente, anteriores y excepciones por fecha), **Institución** (solo envía los campos cambiados) y **Docentes**. Piezas comunes: `DialogoMotivo` (bloqueado mientras se escribe; motivo solo cuando la Base lo exige), `Selector`, `CamposAlcance`, `CamposHorario`, `useAnioElegido` (prefiere el año activo). Menú por rol: años, docentes e institución solo ADMIN; calendario y horarios también AUXILIAR (§5).

## Verificación

| Verificación | Resultado |
|---|---|
| Batería SQL en base efímera (`npm run db:test:aislado`) | Migraciones desde cero, `db lint` sin advertencias, **255 pgTAP** (14 archivos; F3 aporta 09: 30, 10: 28, 11: 26, 12: 10, 13: 25), concurrencia OK |
| Pruebas que detectan fallos | Dos mutaciones deliberadas (precedencia del calendario sin orden; horario que acepta límite QR = entrada + tolerancia) hicieron fallar 4 y 12 casos respectivamente; revertidas con `db reset` |
| Backend | ruff, formato, mypy estricto, **52 pytest** |
| Frontend | oxlint, Prettier, TypeScript, **84 Vitest**, build (advertencia de bundle de 569 kB, preexistente) |
| Punta a punta contra Supabase local (backend con claves locales) | Crear y activar 2026, aula 1.º A, interrupción con hora resuelta como `EXCEPCION_GRADO`, versión 1 del horario, horario inválido → 422 `horario_invalido`, horario efectivo `GENERAL`, consulta institucional y listados de asignaciones |

**Escenarios de la Base cubiertos:** tabla de precedencia §7.2 (aula > grado > institución > patrón), validación §7.3 (incluido el instante exacto `entrada + tolerancia = límite_QR`), un solo año ACTIVO también sin pasar por la RPC (índice único), RF-ACC-03 sin solapes y RF-ORG-02 (inhabilitar exige resolver asignaciones).

## Hallazgos y decisiones técnicas

1. La **jornada especial con horario propio** se registra en dos pasos: la excepción del calendario (día lectivo) y una excepción de horario para esa fecha (misma precedencia). La interfaz lo indica.
2. `upper()` de un `daterange` es exclusivo: la regla «terminar siempre acorta» tuvo un desfase de un día que detectó la prueba 13 antes del commit.
3. Los ayudantes de pgTAP que leen funciones internas de `app` mientras se actúa como `authenticated` deben ser `security definer` (propiedad de `postgres`).
4. **Pendiente de decisión (Base N-15):** el logo institucional (RF-ORG-05). Sin Storage en el plan gratuito, las opciones son un archivo estático en el frontend (como el escudo actual) o guardarlo en la base. Mientras tanto, el carnet y los reportes usarán el escudo del repositorio.
5. Lo que la Base reserva para fases posteriores y aquí quedó preparado: cerrar/reabrir años y bloqueos (C2), casos en revisión al cambiar fechas con registros (F7–F9).

## Para la usuaria

- Aplicar en la nube las **8 migraciones nuevas** desde `bafa41b` (3 de la estabilización de F2 + 5 de F3) con `supabase db push` (sin `config push`) antes de desplegar el backend.
- Probar en el navegador: crear el año 2026 con las fechas de la nómina, sus aulas, el horario inicial y un feriado; comprobar «¿cómo queda un día?».

## Siguiente fase

**F4 — Estudiantes:** ID de estudiante (`EST-000001`), documentos con historial, registro individual, asignaciones por fecha con `EXCLUDE` (D/D-1), traslados, retiros y búsqueda paginada (Base §6.3, escenarios E-05 y E-06).
