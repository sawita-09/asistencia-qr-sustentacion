# F14 — IA: alertas tempranas de patrones de asistencia

- **Fecha:** 2026-11-04
- **Rama:** `fase-14/alertas-patrones` (desde `main` en `cdb3690`, con F16a fusionada)
- **Objetivo:** el componente de IA del proyecto académico. El monitor aprobó la idea 3 de
  N-166 (04-11-2026) y, después, el método: comparar a cada estudiante con **su propia línea
  base y la de su aula** para abrir alertas que **una persona revisa**. Nada sale del sistema:
  todo se calcula en PostgreSQL. Reglas en la Base **v2.49** (§6.16, RF-ALE-01 a 07, **N-203**
  a **N-208**) y en **ADR-17**; el plan aprobado por la usuaria (D1 a D7 con las recomendaciones)
  está fuera del repositorio (`PLAN_F14.md`).

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base y ADR | v2.49: §6.16 con RF-ALE-01 a 07, N-166 resuelto, N-203 a N-208, matriz §5, módulo `alerts`, tarea diaria, tablas, fila F14, E-25 y E-26, riesgo. ADR-17 con las opciones descartadas y la sección «Qué es y qué no es» que el monitor confirmó |
| B1 · Base de datos (3 migraciones) | `20261123100000` modelo: `alerta_configuracion` (fila única con los parámetros de N-204 y el interruptor), `alerta_ejecucion` y `alerta_asistencia` (una abierta por tipo y estudiante o aula; cierres coherentes); la limpieza del año cuenta y borra las alertas (N-208). `20261123100100` detección: día evaluable con la marca de día atípico del aula (N-203), cola binomial exacta, evaluación de tasas con contracción hacia el aula (N-204), explicación con cifras, `app.alertas_ejecutar` (rachas, tasas, aulas con media y desviación, caducidad, silencio, aviso resumen, registro; un fallo se registra y avisa) y la tarea de `pg_cron` a las 20:30 de Lima. `20261123100200` consultas y comandos: ámbito por rol (§5), bandeja con filtros y contador, detalle, estado del cálculo, revisar, descartar, recalcular, interruptor, y la auditoría legible |
| B2 · API | Módulo `backend/app/modules/alerts/`: `GET /asistencia/alertas` (filtros, `limite ≤ 100`), `/estado`, `/{id}`, `POST …/revisar`, `…/descartar`, `…/recalcular`, `…/configuracion`. Solo reenvía a las RPC con el JWT |
| B3 · Interfaz | Bandeja «Alertas de asistencia» (`/asistencia/alertas`) con filtros, estado del cálculo («Recalcular ahora», interruptor del administrador, «Cómo se calcula»), acciones Marcar revisada (nota opcional) y Descartar (motivo); detalle con la tabla de cifras, el azar y el historial; bloque en la ficha del estudiante; caja en Inicio solo con abiertas; contador en el menú; la campana lleva a la bandeja; diccionario de la auditoría; capítulo de ayuda `alertas` (Inicio y ficha actualizados); la limpieza nombra las alertas |
| B4 · Playwright | Semilla e2e con 3.º A (ocho estudiantes y 30 días lectivos cerrados con patrones conocidos) y `e2e/alertas.spec.ts`: recalcular, leer, revisar, descartar, ficha, Inicio, contador; el tutor no ve las de otra aula ni actúa. Se omite si el año recién empezó |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base aislada, desde cero) | lint sin avisos; **71 archivos, 2003 pgTAP** (nuevas: 68 con 45, 69 con 91, 70 con 78); concurrencia **16/16** (nuevo `alertas.sh`: revisar y descartar a la vez, dos recálculos a la vez) |
| Backend | ruff, formato, mypy, **259 pytest** (+10) |
| Frontend | oxlint, Prettier, tipos, **542 Vitest** (+13), build |
| Playwright | **79/79** con pila recién creada (+2) |
| Pruebas rojas | pgTAP 68, 69 y 70, pytest y Vitest fallaron antes de cada implementación |
| Mutaciones | SQL (16/16 detectadas): contar J como falta, no excluir suspensiones ni días atípicos, piso de 2 eventos, sin contracción, duplicar al repetir, no caducar, ignorar el silencio, aviso a docentes, cola binomial con `>`, tutor con escritura, tutor con todas las aulas, contador con filtros, sin idempotencia, limpieza sin borrar, explicación sin cifra. Backend (2/2): nota no reenviada, TODAS sin traducir. Frontend (5/5): estudiante de la URL, línea base propia, caja sin alertas, bloque de la ficha, botones del tutor; la última también en Playwright recompilando el `dist` |

## Cómo funciona (resumen para quien lo retome)

- **Día evaluable:** lectivo, con cierre vigente, con fila en `estado_diario`, sin suspensión y
  que no sea un día atípico del aula (faltó el 40 % o más de un aula de al menos 5). J y U no
  cuentan; PENDIENTE cuenta como asistió para las faltas y no cuenta para las tardanzas.
- **Estudiante:** ventana reciente de 10 días evaluables (al menos 5); línea base propia de
  hasta 40 (usable con 20); la del aula en esas fechas (con 15 días cerrados).
  `p = (x_base + 10·p_aula) / (n_base + 10)` o `p_aula`; piso 0,02. Alerta si la cola binomial
  `P(X ≥ x)` ≤ 0,02, con ≥ 3 eventos y el doble de lo esperado; la misma prueba frente al
  aula. ALTA si ≤ 0,002 o ≥ 5 eventos. Racha: 3 o más seguidos incluyendo el último día.
- **Aula:** media y desviación de la tasa diaria de 30 días cerrados; alerta si los últimos 5 se
  desvían 2,5 errores estándar y 5 puntos.
- **Ciclo:** una abierta por tipo y sujeto (se actualiza); caduca sola (ya no se cumple, sin
  asignación, aula inhabilitada, año no activo); silencio mientras el periodo se superponga con
  una revisada o descartada. Todo con `app.lanzar`, `app.auditar` e idempotencia.
- **Cálculo:** `app.alertas_cron` (pg_cron `30 1 * * *` UTC = 20:30 Lima) y
  `api.alertas_recalcular`. Los parámetros viven en `app.alerta_configuracion` y solo cambian
  por migración; la pantalla los muestra en «Cómo se calcula».

## Hallazgos

- Con **doce** estudiantes en el aula sintética, cuatro con patrones en las mismas dos semanas
  mueven la tasa del aula: la prueba 69 lo asume (3.º A también tiene alerta de aula). En un
  aula real de 30 hace falta más para que se dispare.
- `jsonb_build_object` es `stable`: la evaluación de tasas no puede ser `immutable` (lint).
- El diccionario de la auditoría legible lee las migraciones y exige el código de la acción como
  literal o `case`: `alerta_cerrar` audita con un `case`, no con una variable.
- Los estudiantes de 1.º de la semilla e2e (mes anterior cerrado sin ingresos) también reciben
  rachas cuando el último día del mes anterior está a menos de 14 días: la e2e filtra por nombre.
- El contador del menú se actualiza al cambiar de pantalla (como los demás): la e2e lo comprueba
  después de navegar.
- `pg_cron` corre en UTC: 20:30 de Lima es `30 1 * * *`.

## Despliegue

Trae **3 migraciones** (`20261123100000`, `20261123100100`, `20261123100200`). Orden: respaldo,
`db push --dry-run` (solo esas tres), `db push` y fusionar. La tarea `asistencia-qr-alertas` se
programa sola; la primera ejecución real será a las 20:30 del día del `push`. Entre el `push` y
la publicación nueva, nada cambia para el personal (las alertas no se muestran hasta publicar).

**Hecho (05-11-2026):** PR #39 fusionado en `main` (`5a8f0e2`, CI verde) y las tres migraciones
aplicadas en la nube (`migration list --linked` hasta `20261123100200`).

## Límites

- Parámetros solo por migración (N-204); editarlos desde la pantalla queda como mejora posible.
- Sin patrón «día de la semana que se repite» (N-203).
- El tutor ve sus alertas en la bandeja, no en la ficha del estudiante (el bloque de la ficha es
  del administrador y el auxiliar).
- La e2e de alertas necesita 15 días lectivos del año (se omite en enero).

## Fuera del repositorio

- Documento Scrum: sumar el sprint de F14 (§19 métricas, §20: HU51 → hecha).
- Tesis: capítulo IV (4.5) y VIII; presentar el método al jurado como en ADR-17.

## Siguiente fase

Pruebas en el colegio (Corte 1 y 2), F16 si aparecen nuevas observaciones (W2…), y las mejoras
posibles de las alertas (F14b): etapa supervisada con las revisiones, patrón del día de la
semana, parámetros editables.
