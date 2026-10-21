# F9b — Completar el Corte 2: estudiantes sin aula, año nuevo y compensar un lote

- **Fecha:** 2026-10-20
- **Rama:** `fase-09b/corte-2` (desde `main` en `2f4c3dc`, que ya contiene F9, la auditoría y sus correcciones)
- **Objetivo (Base Maestra §15):** lo que faltaba del Corte 2: RF-EST-10, RF-EST-09 y RF-IMP-09 (N-33), con sus flujos Playwright.
- **Decisiones de la usuaria en esta fase:** N-36 (alcance de la lista de estudiantes sin aula), N-37 (preparar el año nuevo importando e incorporando uno a uno, sin bloque), N-38 (compensar un lote anula sus asignaciones; estudiantes y documentos se conservan) y N-39 (las dependencias bloquean, todo o nada; las F derivadas del cierre no bloquean). Base v2.18.

## Qué se hizo

### Base de datos (2 migraciones)

| Migración | Contenido |
|---|---|
| `20261031100000_estudiantes_sin_asignacion` | `api.estudiantes_sin_asignacion(año, fecha)` (RF-EST-10): con alguna asignación en el año consultado o en el anterior, o sin ninguna aula (N-36); excluye a quien tiene asignación vigente o futura en el año; situación «aún no asignado» o «asignación terminada» con su causa; última aula o «Sin aula anterior registrada». Filtros por situación, grado de la última aula y búsqueda (nombre, ID, documento); paginada. ADMIN y AUXILIAR (este, sin años cerrados). Sin fecha: hoy dentro del año, o su inicio si aún no empieza |
| `20261101100000_compensar_lote_de_importacion` | RF-IMP-09 (N-38, N-39): `app.asignacion_anulada` (historial completo de asignaciones anuladas) y `app.compensacion_lote` (una por lote). `api.lotes_importacion_listar`, `api.lote_compensacion_vista_previa` (dependencias por fila) y `api.lote_compensar` (solo ADMIN, motivo, idempotente, todo o nada). Al compensar: se bloquean las asignaciones del lote, se reevalúa, cada asignación pasa a `asignacion_anulada` y sale de `asignacion_estudiante` (deja de contar en todo el sistema), se quitan sus F derivadas del cierre con historial, se descartan sus casos de incorporación retroactiva y se audita. La ficha muestra las asignaciones anuladas |

**RF-EST-09** no necesitó estructura nueva: importar la nómina del año nuevo o incorporar a un estudiante en un aula de un año en `PREPARACION` ya funcionaba y no toca su asignación del año anterior (sin promoción automática; que no figure en una nómina no lo retira). Lo prueba la pgTAP 34.

### Backend

`GET /estudiantes/sin-asignacion` (declarada antes de `/estudiantes/{id}`), `GET /importaciones/lotes`, `GET` y `POST /importaciones/lotes/{id}/compensacion` (motivo obligatorio, campos de más rechazados). La ficha incluye `asignaciones_anuladas`.

### Frontend

- **Estudiantes sin aula** (`/estudiantes/sin-aula`, ADMIN y AUXILIAR; enlace en Estudiantes): filtros, situación con su causa, última aula y botón **Incorporar** por fila, que abre el diálogo existente con el año de la lista preelegido (N-37).
- **Lotes importados** (`/estudiantes/importar/lotes`, solo ADMIN; enlace en Importar nómina): lotes del año con conteos y estado; la revisión explica en palabras qué bloquea cada fila o cuántas F del cierre se quitarán, y solo entonces ofrece **Compensar lote** (con motivo, reintento con la misma clave).
- **Ficha:** sección «Asignaciones anuladas».

## Verificación

| Verificación | Resultado |
|---|---|
| Batería SQL en base efímera (`npm run db:test:aislado`) | Lint limpio, **883 pgTAP** (36 archivos; F9b aporta 34: 22 y 35: 30) y **6 scripts de concurrencia** |
| Pruebas que detectan fallos | pgTAP 34 comprueba explícitamente que el egresado antiguo, el vigente y el futuro no figuran; pgTAP 35 con la mutación «las justificaciones no bloquean» falla en 2 casos |
| Backend | ruff, formato, mypy, **161 pytest** |
| Frontend | oxlint, Prettier, tipos, **197 Vitest**, build |
| Playwright (`DETENER=1 bash supabase/e2e/entorno_e2e.sh`) | **16/16**: nuevos `sin-aula` (estudiante sin aula, incorporarlo lo saca de la lista) y `lotes` (403 al auxiliar; el administrador compensa el lote importado; la ficha muestra la anulación). Se estabilizó una espera de `mensual` (pulsaba «Reabrir» con la vista del alcance anterior) |

## Decisiones técnicas

- **Anular moviendo la fila.** Unas 40 funciones leen `asignacion_estudiante`. Una columna «anulada» obligaba a filtrarla en todas (riesgo alto de olvidar una). La asignación anulada se copia completa a `asignacion_anulada` (mismo id) y se quita de la tabla viva: nada se pierde (la ficha la muestra y la auditoría registra la compensación) y ninguna consulta existente la cuenta. Por eso `lote_fila.asignacion_id` dejó de ser clave foránea.
- **Las F derivadas del cierre no bloquean** (N-39): sin asignación no se exige asistencia (invariante 8), así que se quitan con su historial en lugar de obligar a deshacer cierres diarios de toda el aula.
- **Concurrencia:** la compensación bloquea las filas de las asignaciones del lote antes de evaluar; un ingreso simultáneo (que referencia la asignación) espera o queda visto y bloquea. El disparador del mes cerrado y su bloqueo compartido también rigen al quitar la asignación.

## Límites conocidos

- La anulación de **una sola** asignación registrada por error (límite de F4) existe en la base, pero solo se usa al compensar un lote; no hay pantalla para anular una asignación suelta. Decidir si hace falta en el uso.
- No hay prueba de concurrencia específica para «compensar y registrar un ingreso a la vez» (cubierto por el bloqueo de filas y la clave foránea, sin prueba dedicada).
- La pantalla de lotes no tiene vista móvil propia (tabla con desplazamiento).

## Para declarar el Corte 2

El software del Corte 2 está completo. Falta **validar el Excel impreso** con el monitor y el auxiliar (Base §6.10.1) y la primera corrida verde de la CI de esta rama.

## Siguiente

F10 — E2 (movimientos, permanencias, salida y cierre automáticos con `pg_cron`, incidencias). Antes de publicar con datos reales: D03, D02 (N-35) y D04.
