# F13c-1 — La ficha del estudiante como centro

- **Fecha:** 2026-10-24
- **Rama:** `fase-13c/ficha-estudiante` (desde `main` en `843ef94`, con F13b completa)
- **Objetivo:** U7 y U11 a U14 de la [revisión de la usuaria](../auditoria/2026-10-revision-usuaria.md):
  que suspender, justificar, corregir un día y atender los casos en revisión nazcan del
  estudiante, y escribir por WhatsApp a su apoderado. Reglas: **N-178 a N-180** (Base v2.40);
  aquí se implementan N-178 y N-179. Las cajas de Inicio (N-180) van en F13c-2.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-178 (acciones desde la ficha, «Corregir asistencia»), N-179 (WhatsApp), N-180 (cajas de Inicio, para F13c-2) |
| B1 · Base de datos (`20261116100000`) | `api.casos_revision_listar` recibe `p_estudiante_id` (al final; las llamadas por posición siguen valiendo). Versión nueva del aviso de privacidad, **todavía borrador**, que informa del contacto por WhatsApp; las familias registradas conservan la que aceptaron |
| B2 · API | `GET /asistencia/casos-revision?estudiante_id=` |
| B3 · Interfaz | En la ficha (administrador y auxiliar): el estado de suspensión arriba, sus **casos en revisión** (se cierran ahí), **Suspensiones** y **Justificaciones** con todas sus acciones (levantar y autorizar excepciones, solo el administrador) y **Corregir asistencia**. Los paneles salen de sus pantallas (`PanelSuspensiones`, `PanelJustificaciones`, `DialogoResolverCaso`), sin duplicar reglas. Suspensiones, Justificaciones y Corregir asistencia toman el estudiante (y la fecha) de la dirección. «Corrección del día» pasa a llamarse **«Corregir asistencia»**. La relación diaria enlaza **Corregir** en cada fila; el registro manual ofrece, dentro de «Más…», **Registrar una justificación…**. **WhatsApp** junto a cada apoderado aprobado, con el texto inicial |
| B4 · Playwright | `e2e/ficha-estudiante.spec.ts`: el auxiliar suspende desde la ficha y no puede levantar; el administrador levanta; «Corregir» desde la relación diaria |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint sin avisos; **62 archivos, 1633 pgTAP** (nueva: 61 con 9; 48 ajustada); concurrencia 12/12 (sin cambios) |
| Backend | ruff, mypy, **233 pytest** (la prueba de la bandeja se amplió) |
| Frontend | oxlint, Prettier, tipos, **352 Vitest** (+13), build |
| Edge Function | sin cambios |
| Playwright | **49/49** con pila recién creada (+3), y la integración del despacho |
| Pruebas rojas | Las de B1, B2 y B3 fallaron antes de cada implementación |
| Mutaciones | SQL: total y filas sin filtrar por estudiante, aviso sin WhatsApp. Backend: sin el estudiante. Frontend: el auxiliar levanta, WhatsApp a vínculos pendientes, casos de toda la institución en la ficha, sin estudiante o fecha de la dirección, estado y «Corregir» para el docente, sin el atajo del registro manual. Playwright: el auxiliar ve «Levantar». Todas detectadas |

## Hallazgos

- El enlace del menú y el de la ficha se llaman igual («Corregir asistencia»): en Playwright se
  busca dentro del contenido principal.
- Los casos de aula (por ejemplo, un cambio de calendario) no tienen estudiante: siguen solo en
  la bandeja, no en la ficha.

## Despliegue

Trae **1 migración** (`20261116100000`). Orden: respaldo, `db push --dry-run` (solo esa),
`db push` y **fusionar**. La firma de `api.casos_revision_listar` cambia: entre el `db push` y el
backend nuevo, la bandeja de casos da error unos minutos. Las familias que se registren desde
ese momento aceptan la versión nueva del aviso (sigue siendo borrador, N-115).

## Límites

- WhatsApp se abre desde el celular o la computadora de quien toca el botón: el apoderado verá
  ese número. El sistema no sabe si el mensaje se envió.
- La e2e no cubre WhatsApp (necesita un vínculo aprobado); lo cubren las pruebas de la interfaz.

## Siguiente fase

**F13c-2 — lo que hay que mirar hoy, en Inicio** (N-180): suspendidos hoy, casos por revisar,
últimas justificaciones y sus listas, y el contador de casos en el menú.
