# F13b-2 — Ficha del personal y varias aulas por asignación

- **Fecha:** 2026-10-24
- **Rama:** `fase-13b/ficha-personal` (desde `main` en `12247a4`, con F13b-1 fusionada)
- **Objetivo:** U2 y U5 (a y b) de la [revisión de la usuaria](../auditoria/2026-10-revision-usuaria.md):
  ver a una persona del personal en un solo lugar (datos, aulas, actividad y auditoría) y asignar
  varias aulas a un docente de una vez. Reglas: **N-175** y **N-177** (Base v2.39, registradas en
  F13b-1). Segunda y última parte de F13b.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B1 · Base de datos (`20261115100000`) | `api.personal_obtener` (datos, roles, estado, último ingreso y última actividad): el administrador abre cualquier ficha, el auxiliar solo la suya y el docente no tiene. `api.personal_actualizar_datos`: el auxiliar corrige sus propios nombres, con motivo. `api.asignaciones_docentes_crear`: varias aulas del mismo año con el mismo tipo y fechas, **todas o ninguna**, con un mensaje que nombra todas las aulas que impiden guardar y un registro de auditoría por aula (hasta 40; las repetidas cuentan una vez). La RPC de una sola aula usa la misma regla (`app.crear_asignaciones_docentes`) y conserva su respuesta y sus mensajes |
| B2 · Concurrencia | `tests/concurrencia/asignaciones.sh`: listas que se cruzan para el mismo docente, las mismas aulas en orden inverso para dos docentes (con una tercera sesión que fuerza la espera cruzada) y asignar mientras se inhabilita el aula |
| B3 · API | `GET /personal/{id}`; `POST /asignaciones-docentes` recibe `aula_ids` (1 a 40) y devuelve todas las asignaciones |
| B4 · Interfaz | `/personal/:id` con pestañas **Datos y roles**, **Aulas** (si es docente y quien mira es administrador), **Actividad** (conteos y sesiones), **Cambios que hizo** y **Cambios en su cuenta** (solo el administrador). El nombre en la lista del personal abre la ficha; el menú ofrece **Mi ficha** al administrador y al auxiliar. «Nueva asignación» con casillas agrupadas por grado y las aulas ya asignadas de ese tipo deshabilitadas, desde la ficha (docente ya elegido) y desde Asignaciones docentes (que se queda como vista por aula) |
| B5 · Playwright | `e2e/ficha-personal.spec.ts`: el administrador asigna dos aulas desde la ficha de un docente nuevo; el auxiliar corrige su apellido en «Mi ficha» y no abre fichas ajenas; el docente no tiene ficha |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint sin avisos; **61 archivos, 1624 pgTAP** (nueva: 60 con 30); concurrencia **12/12** (nueva: `asignaciones.sh`) |
| Backend | ruff, mypy, **233 pytest** (+4) |
| Frontend | oxlint, Prettier, tipos, **339 Vitest** (+11), build |
| Edge Function | sin cambios |
| Playwright | **46/46** con pila recién creada (+3), y la integración del despacho |
| Pruebas rojas | Las de B1, B3 y B4 fallaron antes de cada implementación |
| Mutaciones | SQL: el auxiliar ve fichas ajenas, el auxiliar corrige a otros, sin comprobar solapes, el mensaje nombra solo la primera, sin límite, aulas de distintos años, sin revisar inhabilitadas. Concurrencia: aulas en el orden recibido (`deadlock detected`). Backend: solo la primera aula, ficha sin id. Frontend: «Cambios en su cuenta» para el auxiliar, el auxiliar sin «Corregir nombres», «ya asignada» sin mirar el tipo, «Mi ficha» para el docente, historial sin filtros, enlace sin la persona. Playwright: solo la primera aula. Todas detectadas |

## Hallazgos

- **Mutaciones equivalentes (anotadas, no son fallos):** quitar las repetidas no cambia nada,
  porque el bucle de inserción ya recorre cada aula una vez (sirve para el límite y para que el
  reintento sea estable). Quitar el bloqueo de la cuenta o de las aulas tampoco cambia el caso de
  listas cruzadas: el bloqueo del año (`app.anio_o_error`) ya serializa todas las asignaciones de
  un mismo año, y la clave foránea hace esperar a quien inhabilita el aula. El único orden que
  importa es el de las aulas, que se bloquean antes que el año: eso sí lo detecta la prueba.
- La primera versión del caso «orden inverso» no podía fallar (el primero ya tenía las dos aulas
  cuando empezaba el segundo); se rehízo con una tercera sesión que retiene un aula.

## Despliegue

Trae **1 migración** (`20261115100000`). Orden: respaldo, `db push --dry-run` (solo esa),
`db push` y **fusionar**. `POST /asignaciones-docentes` cambia (`aula_ids` en lugar de
`aula_id`): entre el `db push` y la publicación de la interfaz nueva, crear asignaciones desde el
sitio da error unos minutos; la RPC de una sola aula sigue en la base.

## Límites

- La ficha muestra la actividad de los últimos 30 días por defecto (se puede cambiar el periodo,
  hasta un año).
- Las aulas «ya asignadas» se calculan con lo que había al abrir el diálogo; si otro administrador
  asigna a la vez, el servidor rechaza y nombra las aulas.

## Siguiente fase

Plan F13 (Base §15): **ficha del estudiante como centro** (U7, U11 a U14).
