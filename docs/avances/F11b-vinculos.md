# F11b — Vínculos de apoderados: bandeja de aprobación (E3)

- **Fecha:** 2026-10-23
- **Rama:** `fase-11b/vinculos` (desde `main` en `2195b5e`, con F11a fusionada)
- **Objetivo:** RF-APO-03 (el personal aprueba o rechaza; nunca se aprueba solo), RF-APO-04
  (cada vínculo es independiente; revocar uno no afecta a los demás) y el invariante 9 (revocar
  corta el acceso en la siguiente petición), con N-118 (nadie aprueba lo suyo). Reglas que
  faltaban: **N-120 a N-132**.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-120 a N-131 (v2.32); N-132 surgió al implementar y la usuaria la confirmó |
| B1 · Base de datos (`20261108100000`) | El vínculo guarda en columnas propias quién aprobó y cómo verificó (N-120), y suma el estado RETIRADO. Aprobar (con verificación, aula vigente N-127 y correo confirmado N-132), rechazar y revocar (motivo interno N-121), retiro por el apoderado (N-122). La primera resolución gana (N-128). Bandeja por antigüedad con días hábiles (N-124), contador (N-125), detalle para decidir (N-126), apoderados del estudiante (N-129). «Mi familia» deja de recibir el motivo |
| B2 · API | `/vinculos` (bandeja, contador, detalle, aprobar, rechazar, revocar, apoderados de un estudiante) y `POST /familia/vinculos/{id}/retirar` |
| B3 · Interfaz | «Solicitudes de apoderados» con contador en el menú, detalle con aprobar, rechazar y revocar, sección «Apoderados» en la ficha y retiro en «Mi familia». La solicitud propia se marca y no ofrece «Aprobar» (N-131) |
| B4 · Playwright | `e2e/vinculos.spec.ts`: aprobar con verificación y revocar desde la ficha; rechazo con texto fijo; correo sin confirmar y solicitud propia |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint; **52 archivos, 1358 pgTAP** (nueva: 51 con 43; las 48 a 50 se adaptan al modelo nuevo); concurrencia **8/8** (nueva: `vinculos.sh`, aprobar y rechazar a la vez) |
| Backend | ruff, mypy, **210 pytest** (5 nuevas) |
| Frontend | oxlint, Prettier, tipos, **277 Vitest** (7 nuevas), build |
| Playwright | **35/35** en una pila recién creada, con la CSP |
| Mutaciones | aprobar o rechazar lo propio, resolver lo ya resuelto, aprobar sin correo confirmado, mostrar el motivo a la familia, quitar el bloqueo de la fila (concurrencia), no reenviar la verificación, confundir rechazar con revocar, aprobar sin pedir la verificación, quitar el texto fijo del rechazo, ocultar la marca de solicitud propia, no consultar el contador, seguir mostrando el estudiante tras revocar: todas se detectan |

## Hallazgos

- **Correo sin confirmar (N-132):** sin esta regla, aprobar a alguien que nunca abrió su enlace
  dejaba un vínculo aprobado que la limpieza de 48 horas borraría con la cuenta.
- **Quién aprobó:** con una sola columna «resuelto por», una revocación habría borrado quién
  aprobó y cómo verificó. Ahora se guarda aparte y la prueba lo comprueba.
- **Prueba de carnets inestable (anterior a F11b):** `getByLabel('Aula')` coincidía también con
  la región «Estudiantes del aula» según cuánto tardara la página. Se corrigió con
  `exact: true`.
- **zsh y las copias de respaldo:** en zsh una variable con varios archivos no se separa en
  palabras; las copias de una tanda de mutaciones no se hicieron y tres cambios quedaron en
  archivos reales. Se revirtieron uno por uno y se comprobó el formato y las pruebas.

## Despliegue

Trae **1 migración** (`20261108100000`), que modifica la tabla de vínculos. En producción está
vacía porque el registro de familias sigue cerrado (N-119). Orden: respaldo,
`db push --dry-run` (solo esa), `db push`, **fusionar** y, con F11b publicada, poner
`TURNSTILE_SECRET_KEY` en Render (`docs/operacion/registro-familias.md`, paso 3): desde ese
momento las familias pueden registrarse.

## Límites

- Sin aviso por correo al aprobar (N-130): la familia lo ve en «Mi familia»; el aviso al celular
  llega con Web Push (F11e).
- La familia todavía no consulta la asistencia de su hijo: eso es F11c.
- Los días hábiles cuentan de lunes a viernes, sin feriados ni el calendario escolar.

## Siguiente fase

**F11c — consulta del apoderado** (RF-APO-05): asistencia, justificaciones y movimientos del año
actual de sus vinculados, en el celular.
