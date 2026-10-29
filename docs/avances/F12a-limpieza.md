# F12a — Limpieza autorizada de años cerrados y aviso del límite de almacenamiento

- **Fecha:** 2026-10-29
- **Rama:** `fase-12a/limpieza` (desde `main` en `2f3589d`, con F15 completa)
- **Objetivo:** RF-DAT-01 (E4): limpiar un año cerrado según la política de conservación
  (§11.4, N-09) con vista previa, exportación verificada y autorización del administrador; y
  avisar cuando la base supere el 70 % del límite del plan. Reglas: **N-191**, **N-192**;
  pendiente abierto **N-193** (Base v2.45). Primera fase que **borra datos**: por eso la
  exportación obligatoria, la elegibilidad del servidor y las pruebas de concurrencia.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | v2.45: N-191 (elegibilidad, un solo modo, exportación verificada, año limpiado sin estado nuevo), N-192 (aviso del 70 %), N-193 (abierto), nota en §7.9, F12 dividida en F12a y F12b |
| B1 · Base de datos (`20261120100000`) | `exportacion_anio` (huella SHA-256, tamaño, archivos), `resumen_anio_aula_mes` (agregados que sobreviven), `limpiado_en/por` y `exportacion_id` en `anio_escolar` (con restricción de coherencia), `almacenamiento_estado`. RPC `anio_limpieza_vista_previa` (elegibilidad N-09: `CERRADO`, no limpiado, dos cerrados posteriores; conteos por borrar, por seudonimizar y conservados; exportaciones), `exportacion_anio_registrar` (solo años cerrados, huella hexadecimal de 64), `anio_limpiar` (ADMIN con actividad, motivo, idempotente, fila del año bloqueada antes de revisar, exportación del mismo año y posterior al último cierre, resumen agregado, instantáneas seudonimizadas, borrado en orden de referencias: avisos/entregas, incidencias, casos, movimientos, tareas, suspensiones, regularizaciones, estados e historial, fechas de justificación y justificaciones que quedaron sin fechas, hechos, cierres diarios, lotes y asignaciones anuladas; auditoría con motivo). `anio_reabrir` rechaza un año limpiado. `tamano_base`, `avisar_almacenamiento` (pg_cron 08:45, un aviso por cruce del 70 % a los administradores activos) y `api.almacenamiento` |
| B2 · Concurrencia | `tests/concurrencia/limpieza_anio.sh`: la primera sesión limpia y retiene su transacción; otra limpieza y una reapertura llegan mientras tanto. Queda una sola limpieza; las otras reciben «ya fue limpiado» y «no se puede reabrir» |
| B3 · API | `GET /anios/{id}/limpieza`; `POST /anios/{id}/exportacion` (ZIP con el Excel definitivo de cada aula y mes que tenga reporte + `resumen.json` con la huella de cada archivo; registra la huella del ZIP y lo devuelve con `X-Huella-SHA256` y `X-Exportacion-Id`); `POST /anios/{id}/limpiar` (exige `archivada: true` y motivo); `GET /institucion/almacenamiento` |
| B4 · Interfaz | `/organizacion/anios/:id/limpieza`: vista previa (elegible o por qué no, se borraría, se conserva), paso 1 **Exportar reportes del año** (descarga, huella, exportaciones registradas), paso 2 **Limpiar el año** (declaración de archivo, año escrito, motivo), resultado y estado de un año limpiado. «Exportar y limpiar» en cada año cerrado; sin «Reabrir» si se limpió. Institución: uso de la base con barra y aviso del 70 %. Capítulo «Años escolares y aulas» y frases de auditoría actualizados |
| B5 · Playwright | Semilla con **2023 cerrado y elegible** (aula 5.º Z, dos estudiantes retirados, dos meses cerrados) y 2024–2025 cerrados. `e2e/limpieza.spec.ts`: exportar (descarga del ZIP), limpiar con sus tres exigencias, la API confirma el año limpiado y que 2024 sigue en conservación y no se reabre; el auxiliar recibe 403; Institución muestra el almacenamiento |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint sin avisos; **66 archivos, 1741 pgTAP** (nueva: 65 con 54); concurrencia **14/14** (nueva: `limpieza_anio.sh`) |
| Backend | ruff, mypy, **245 pytest** (+7) |
| Frontend | oxlint, Prettier, tipos, **444 Vitest** (+5), build |
| Edge Function | sin cambios |
| Playwright | **71/71** con pila recién creada (+2); la e2e de la limpieza pasó además sola en otra pila limpia |
| Pruebas rojas | B1 (53 pgTAP: funciones ausentes), B3 (6 de 7) y B4 (5) fallaron antes de cada implementación |
| Mutaciones | SQL: elegibilidad con un solo cerrado posterior, sin seudonimizar, sin marcar el año, auxiliar con vista previa; concurrencia sin ningún bloqueo de la fila (dos limpiezas). Backend: meses sin reporte incluidos, huella de un archivo en vez del ZIP, `archivada` sin exigir verdadero. Frontend: «Limpiar» sin exportación, sin la declaración de archivo, enlace en el estado equivocado. Playwright: sin la sección de almacenamiento en Institución (recompilando el `dist`): falla. Todas detectadas |
| Mutaciones equivalentes | Quitar solo el `for update` explícito de `anio_limpiar`: `app.anio_o_error` ya bloquea la fila (se conserva por claridad). La prueba de concurrencia tuvo que reescribirse para que las sesiones corran de verdad en paralelo (la primera retiene la transacción), y la prueba de la casilla de archivo para aislarla: antes eran equivalentes |

## Hallazgos

- Justificaciones: borrar por `creada_en` fallaba cuando se registró después del fin del año;
  ahora se borran las fechas del año y luego las justificaciones que quedaron sin fechas (las
  que también cubren otro año se conservan).
- `pg_database_size` × 100 desbordaba `numeric(5,1)` al simular un límite de 1 byte en la
  prueba: el porcentaje se guarda sin precisión fija.
- La RPC del cierre mensual exige sesión: la semilla e2e no puede llamarla; cierra los meses
  con la función interna.
- Un `heredoc` de psql fuera de `trap` dejó restos (cuentas de administrador) en la base
  efímera y desvió una prueba del 70 %: el script de concurrencia arma `trap limpiar` antes
  de insertar nada.
- La lista de años (`anios_listar` → `app.resumen_anio`) no informaba la limpieza: la pantalla
  de años no habría ocultado «Reabrir» y la e2e lo detectó por la API. `resumen_anio` incluye
  ahora los tres campos (misma firma).
- Las nuevas rutas y acciones obligan a tocar la ayuda (`indice.ts`) y la auditoría legible
  (`acciones.ts`): las pruebas de F15 lo exigen y lo detectaron en la batería completa.

## Despliegue

Trae **1 migración** (`20261120100000`) y una tarea `pg_cron` nueva (`asistencia-qr-almacenamiento`).
Orden: respaldo, `db push --dry-run` (solo esa), `db push` y fusionar. Ningún dato se borra al
desplegar: la limpieza solo ocurre cuando el administrador la ejecuta sobre un año elegible, y
hoy ningún año real lo es (N-09: no antes de 2028).

## Límites

- Un solo modo de limpieza (seudonimizar + depurar); «borrar el año completo» queda para cuando
  la institución lo pida.
- La exportación se genera en memoria (un ZIP por año; con 10 aulas × 10 meses son ~100 Excel):
  suficiente para el tamaño del colegio.
- Un reintento de la exportación con el mismo `operation_id` devuelve el registro anterior aunque
  el ZIP nuevo tenga otra huella (los Excel llevan la hora de generación): la pantalla usa un
  `operation_id` nuevo por exportación.
- Los datos personales de los estudiantes que ya no continúan se conservan (N-193, decisión de
  la institución).

## Siguiente fase

**F12b** — modo sin conexión controlado (RF-OFF-01), con plan propio; o **F14** (IA) si se aprueba N-166.
