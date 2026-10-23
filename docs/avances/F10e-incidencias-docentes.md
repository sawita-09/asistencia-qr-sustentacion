# F10e — Incidencias docentes (E2)

- **Fecha:** 2026-10-22
- **Rama:** `fase-10e/incidencias` (desde `main` en `56abd2a`, con F10d fusionada)
- **Objetivo:** §6.12, RF-INC-01 a RF-INC-05 y las filas de incidencias de la matriz §5: el
  docente comunica una situación a los auxiliares; uno la asume y la resuelve. Nunca cambia la
  asistencia ni llega a las familias. Reglas que faltaban en la Base: **N-84 a N-96** (con Q50
  de los antecedentes: solo resuelve el responsable actual).

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-84 a N-96 (v2.28). N-95 revisa N-58 y N-71: el docente sigue sin ver movimientos ni permanencias |
| B1 · Modelo (`20261106100000`) | `app.incidencia` (una sola aula, curso, fecha y hora, observación, estado, responsable; restricciones de coherencia entre el estado y sus datos), `incidencia_estudiante`, `incidencia_destinatario` (lista fijada al crear), `incidencia_evento` (historial, solo inserciones) y `app.incidencia_visible` |
| B2 · Comandos (`20261106100100`) | Crear, editar y cancelar (el autor, en pendiente), añadir nota (el autor, en atención), asumir (auxiliar destinatario; gana el primero), reasignar (administrador o responsable, con motivo) y resolver (solo el responsable). Idempotentes, con evento y auditoría. Un caso ajeno responde 404. Año cerrado: solo consulta |
| B3 · Consultas (`20261106100200`) | Lista según el rol (todas, recibidas, propias) con las acciones de cada caso, detalle con historial, contador por asumir, aviso previo de duplicado (solo en aulas del docente) y opciones del formulario (sin documento del estudiante) |
| B4 · API | Módulo `incidents`: `GET /incidencias`, `/contador`, `/opciones`, `POST /duplicados`, `GET /{id}`, `POST /incidencias` y `POST /{id}/editar · nota · cancelar · asumir · reasignar · resolver` |
| B5 · Interfaz | **Incidencias** en el menú (las tres funciones de personal) con el contador del auxiliar (N-93). Formulario del docente con fecha de hoy a 7 días atrás y aviso de duplicado; bandeja con «Asumir»; detalle con historial y solo las acciones que permite el servidor |
| B6 · Playwright | `e2e/incidencias.spec.ts`: el docente reporta, el auxiliar asume y resuelve, el docente ve el resultado; aviso de duplicado; el auxiliar no reporta y el docente no pide la vista de todas |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint; **48 archivos, 1238 pgTAP** (nuevas: 45 con 24, 46 con 58, 47 con 31); concurrencia **7/7** (nueva: `incidencias.sh`, dos auxiliares asumen a la vez) |
| Backend | ruff, mypy, **191 pytest** (8 nuevas) |
| Frontend | oxlint, Prettier, tipos, **258 Vitest** (14 nuevas), build |
| Playwright | **29/29** con la CSP, en la pila e2e relanzada con `db reset` |
| Mutaciones | visibilidad abierta, sin coherencia de estados, historial modificable, resolver sin ser responsable, asumir dos veces, sin aviso de duplicado, 7 días ampliados, sin el bloqueo de la fila (concurrencia), lista propia abierta, acciones en un año cerrado, duplicados en aulas ajenas, la ruta que no envía los destinatarios, el diálogo que ofrece al responsable actual y el contador para el docente: todas se detectan |

## Hallazgos

- **Caché de la API de datos en la pila e2e:** al relanzarla con `db reset` sobre una pila ya
  levantada, PostgREST seguía unos segundos sin las funciones nuevas (`PGRST202`, que la API
  traduce a 502). El script ahora pide la recarga y espera a que el registro de PostgREST cuente
  todas las funciones de `api`. En la CI no se veía porque la pila arranca de cero.
- En React Router el cambio de dirección llega antes que la pantalla nueva: la prueba e2e espera
  un elemento propio del detalle antes de buscar textos que también están en la lista.

## Despliegue

Trae **3 migraciones**, que la usuaria **ya subió a la nube** con `db push` antes de fusionar.
Son tablas y funciones nuevas: no cambian nada existente. Quedan congeladas; cualquier corrección
irá en una migración nueva. Falta subir la rama y fusionar el PR con la CI en verde.

## Límites

- No hay avisos por correo ni push de las incidencias (RF-NOT-03, N-93): el auxiliar las ve en
  el contador del menú, que se revisa al cambiar de pantalla.
- La lista muestra las 200 más recientes por vista (abiertas primero); no hay paginación.
- Las pruebas no cubren con Playwright a dos docentes distintos (la semilla tiene uno); lo cubre
  pgTAP (`46`, `47`).

## Siguiente fase

E2 queda completa (F10b a F10e). Siguiente: **F11 — E3**, apoderados, vínculos y Web Push (§6.13).
