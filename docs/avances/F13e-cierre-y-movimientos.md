# F13e-2 — Operación diaria: cierre con casillas y Movimientos reorganizado

- **Fecha:** 2026-10-27
- **Rama:** `fase-13e/cierre-y-movimientos` (desde `main` en `5d8fec3`, con F13e-1 fusionada)
- **Objetivo:** U16 y U18 de la [revisión de la usuaria](../auditoria/2026-10-revision-usuaria.md):
  cerrar el día marcando aulas con casillas y una pantalla de Movimientos que empiece por lo más
  usado. Reglas: **N-185** y **N-186** (Base v2.42). Con esta parte, F13e y toda la revisión de la
  usuaria quedan implementadas (U9, U15, U17, U19 y U21 no cambiaban nada).

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B1 · Base de datos (`20261119100000`) | `app.cerrar_aulas` reúne la regla del cierre manual (bloqueo por aula y fecha, evaluación, F para quien no ingresó, auditoría), **cada aula por separado**. `api.cierre_diario_ejecutar` (por alcance) conserva firma y respuesta y la usa. `api.cierre_diario_ejecutar_aulas(operation_id, fecha, aula_ids)`: hasta 60 aulas, repetidas una vez, todas deben existir; mismo informe por aula. La vista previa de toda la secundaria ya sirve para las casillas |
| B2 · Concurrencia | `tests/concurrencia/cierre_aulas.sh`: dos auxiliares cierran a la vez listas que se cruzan; un solo cierre por aula y el segundo ve la compartida «ya cerrada» |
| B3 · API | `POST /asistencia/cierres/aulas` con `aula_ids` (1 a 60) |
| B4 · Interfaz | **Cierre del día:** sin selector de alcance; las aulas de toda la secundaria como casillas por grado, con **Todas las aulas** y **Todo el grado**; las que no se pueden cerrar ese día aparecen con su motivo y deshabilitadas; se cierran solo las marcadas; «Deshacer cierre» sigue en cada aula cerrada (administrador). **Movimientos:** buscador arriba con foco inicial y la fecha al lado; al elegir, la tarjeta **Estado de hoy** (estado, desde qué hora, línea de tiempo y solo los botones que aplican); debajo, pestañas **Fuera ahora (N)** y **Permanencias**. Las reglas no cambian |
| B5 · Playwright | `e2e/cierre-y-movimientos.spec.ts` (nueva) y `asistencia.spec.ts` adaptada al cierre con casillas; `permanencias.spec.ts` entra por la pestaña |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint sin avisos; **65 archivos, 1687 pgTAP** (nueva: 64 con 14); concurrencia **13/13** (nueva: `cierre_aulas.sh`) |
| Backend | ruff, mypy, **238 pytest** (+1) |
| Frontend | oxlint, Prettier, tipos, **363 Vitest** (+3, con la del cierre reescrita), build |
| Edge Function | sin cambios |
| Playwright | **56/56** con pila recién creada (+2), y la integración del despacho |
| Pruebas rojas | Las de B1, B3 y B4 fallaron antes de cada implementación |
| Mutaciones | SQL: cierra aulas no listas, sin validar existencia, sin límite, docente cierra. Backend: solo la primera aula. Frontend: no cerrables marcables, cierra todas las cerrables en vez de las marcadas, vista previa de un grado, sin foco inicial, pestaña sin contador. Playwright: cierra todas las cerrables. Todas detectadas |
| Mutaciones equivalentes | SQL «repetidas sin quitar» (el reordenamiento por aula ya quita repetidas) y «sin bloqueo por aula» en la concurrencia (`app.aula_o_error` ya bloquea la fila del aula al validar la lista; el bloqueo por aula y fecha sigue importando para el cierre por alcance, que no valida aulas una por una) |

## Hallazgos

- El cierre por alcance sigue existiendo con su firma: lo usa el cierre automático y no hubo que
  tocarlo; solo comparte la regla.
- Una mutación en la pila e2e deja cerrada 1.º A y la prueba de asistencia falla en la segunda
  corrida por estado, no por código: después de mutar hay que relanzar la pila, no solo
  recompilar.
- Movimientos ahora tiene dos campos «Fecha» (el del estudiante y el de Permanencias): las e2e
  siguen funcionando porque entran por la pestaña y usan regiones con nombre.

## Despliegue

Trae **1 migración** (`20261119100000`). Orden: respaldo, `db push --dry-run` (solo esa),
`db push` y **fusionar**. La RPC por alcance no cambia de firma: entre el `db push` y la
publicación nueva, el cierre sigue funcionando con la interfaz anterior.

## Límites

- «Todas las aulas» marca solo las cerrables en ese momento; si pasa la hora de entrada de otra
  aula mientras la pantalla está abierta, hay que volver a cargar la vista previa.
- El contador de la pestaña «Fuera ahora» consulta la lista aparte del panel (dos lecturas).

## Siguiente fase

Plan (Base §15): **F14 — IA** (N-166), si se aprueba con su ADR; o **F12 — E4** (sin conexión y
limpieza de años cerrados).
