# F11c — Consulta de la asistencia por la familia (E3)

- **Fecha:** 2026-10-23
- **Rama:** `fase-11c/consulta-apoderado` (desde `main` en `fa884c1`, con F11b fusionada)
- **Objetivo:** RF-APO-05 (la familia consulta el año actual de sus vinculados:
  clasificaciones, justificaciones y movimientos permitidos; no edita ni exporta), con la
  matriz §5 (solo vínculos aprobados y año actual) y el invariante 9. Reglas que faltaban:
  **N-133 a N-144**, que además revisa N-116 (sesión de las familias).

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-133 a N-144 (v2.33) |
| B1 · Base de datos (`20261109100000`) | `app.dia_familia`: clasificación vigente, hora de ingreso y de salida, movimientos con tipo y hora, qué cubre una justificación; «Aún sin registro» antes del cierre, días sin clases, sin aula o futuros. Nunca quién registró, motivos, autorizaciones ni referencias. `api.familia_estudiantes`, `api.familia_mes` y `api.familia_dia`, solo del año actual y con el vínculo aprobado comprobado en cada consulta. El resumen del año usa la fórmula de las estadísticas. Sesión de 7 días para las cuentas solo de familia (N-143) |
| B2 · API | `GET /familia/estudiantes`, `/familia/estudiantes/{id}/mes` y `/familia/estudiantes/{id}/dia` |
| B3 · Interfaz | En «Mi familia», cada hijo aprobado con su estado de hoy. Asistencia del hijo: calendario del mes (letra y color por día), detalle del día, resúmenes del mes y del año, y la nota de que el registro oficial es el reporte mensual. Pensada primero para el celular |
| B4 · Playwright | `e2e/familia-consulta.spec.ts` con aula y estudiante propios: «Aún sin registro» → ingreso y salida temporal visibles sin el motivo → revocar corta el acceso; un estudiante ajeno no se ve |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint; **53 archivos, 1390 pgTAP** (nueva: 52 con 32); concurrencia 8/8 |
| Backend | ruff, mypy, **213 pytest** (3 nuevas) |
| Frontend | oxlint, Prettier, tipos, **283 Vitest** (6 nuevas), build |
| Playwright | **37/37** en una pila recién creada, con la CSP |
| Mutaciones | mostrar el motivo de una salida, aceptar un vínculo revocado, dar 7 días al personal, ignorar los días sin clases, no avisar «Aún sin registro», no reenviar la fecha, no mostrar los movimientos, enlazar al lugar equivocado: todas se detectan (las del motivo y la revocación, también con Playwright) |

## Hallazgos

- **Sesión por tipo de cuenta:** la duración salía de una función sin argumentos usada en tres
  sitios. Ahora depende de la cuenta. Se reemplazaron `exigir_sesion`, `resumen_cuenta` y
  `sesion_registrar_actividad` con la misma firma, y se volvieron a correr todas las pruebas de
  sesión.
- **Pruebas e2e independientes:** la prueba nueva crea su propia aula y su estudiante. Así no
  choca con las pruebas de asistencia que registran ingresos a los estudiantes de la semilla.
- **`/tmp` se limpia solo:** el ayudante de pruebas SQL desapareció entre sesiones y se recreó en
  `/tmp/f11/`.

## Despliegue

Trae **1 migración** (`20261109100000`). Orden: respaldo, `db push --dry-run` (solo esa),
`db push` y **fusionar**. Al publicarse, las familias que ya tengan un vínculo aprobado ven la
asistencia de sus hijos, y sus sesiones pasan a durar 7 días sin actividad.

## Límites

- Los días hábiles y «Sin clases» siguen el calendario escolar; si un día lectivo no tiene
  cierre ni registro, se ve «Sin registro».
- La familia no recibe avisos al celular todavía: llegan con F11d (outbox) y F11e (Web Push).
- Solo el año escolar actual (N-138); los años anteriores no se consultan.

## Siguiente fase

**F11d — outbox** (RF-NOT-02): registrar cada aviso en la misma transacción que el hecho
(ingreso, falta al cierre, salidas y retornos, correcciones), con deduplicación, todavía sin
enviar nada.
