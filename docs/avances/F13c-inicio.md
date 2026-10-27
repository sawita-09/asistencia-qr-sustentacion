# F13c-2 — Inicio: lo que hay que mirar hoy

- **Fecha:** 2026-10-27
- **Rama:** `fase-13c/inicio` (desde `main` en `8d22c71`, con F13c-1 fusionada)
- **Objetivo:** U11 a U13 (la parte de Inicio) de la [revisión de la usuaria](../auditoria/2026-10-revision-usuaria.md):
  que los suspendidos, los casos por revisar y las justificaciones recientes se vean donde se
  nota. Regla: **N-180** (Base v2.40). Con esta parte, F13c queda completa.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B1 · Base de datos (`20261117100000`) | `api.suspensiones_vigentes(fecha)`: las suspensiones que rigen un día en toda la institución, con el estudiante y su aula. `api.justificaciones_listar`: estado (vigentes por defecto), fecha justificada, aula; la registrada más recientemente primero; paginada. Solo lectura, administrador y auxiliar |
| B2 · API | `GET /asistencia/suspensiones/vigentes?fecha=` y `GET /asistencia/justificaciones/lista` |
| B3 · Interfaz | En Inicio: **Suspendidos hoy** (lleva a `/asistencia/suspendidos`, con otra fecha a elegir y cada fila a la ficha), **Casos por revisar** (solo si hay alguno) y **Últimas justificaciones** (las cinco vigentes, con «Ver todas» hacia `/asistencia/justificaciones/lista`, que filtra por estado, fechas y aula). El menú muestra los casos abiertos junto a «Casos en revisión», contando con la bandeja misma (una fila). Sin avisos de casos en la campana |
| B4 · Playwright | `e2e/inicio-revisar-hoy.spec.ts`: estudiante propio suspendido y justificado hoy; cajas, listas, filtro por aula y ficha; el docente no las ve |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint sin avisos; **63 archivos, 1656 pgTAP** (nueva: 62 con 23); concurrencia 12/12 (sin cambios) |
| Backend | ruff, mypy, **235 pytest** (+2) |
| Frontend | oxlint, Prettier, tipos, **357 Vitest** (+5), build |
| Edge Function | sin cambios |
| Playwright | **51/51** con pila recién creada (+2), y la integración del despacho |
| Pruebas rojas | Las de B1, B2 y B3 fallaron antes de cada implementación |
| Mutaciones | SQL: sin considerar el levantamiento, sin filtro de estado, sin «hasta», sin filtro por aula, orden invertido, docente ve suspendidos. Backend: sin el aula. Frontend: caja de casos siempre, docente consulta suspendidos, últimas con anuladas, menú sin casos, lista ignora la fecha, lista ignora el aula. Playwright: lista ignora el aula. Todas detectadas |

## Hallazgos

- Una mutación mostró que la prueba SQL no cubría el límite «hasta» del filtro por fecha: se
  agregó la aserción antes de dar la migración por buena.
- El contador del menú no necesita una RPC propia: la bandeja de casos ya devuelve `abiertos`;
  se pide con `limite=1`.

## Despliegue

Trae **1 migración** (`20261117100000`), solo funciones nuevas. Orden: respaldo,
`db push --dry-run` (solo esa), `db push` y **fusionar**. Hasta que se publique la interfaz
nueva, Inicio no muestra las cajas; nada deja de funcionar.

## Límites

- «Suspendidos hoy» y las justificaciones recientes se calculan con la fecha escolar al cargar
  Inicio; no se refrescan solos (se recarga la página).
- La lista de justificaciones filtra por aula según el aula que el estudiante tenía en las fechas
  justificadas, no la de hoy.

## Siguiente fase

Plan F13 (Base §15): **solicitudes de apoderados** (U6, U8) y después la **operación diaria**
(U10, U16, U18, U20).
