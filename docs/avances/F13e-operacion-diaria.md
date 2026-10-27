# F13e-1 — Operación diaria: Excel de la relación y escáner

- **Fecha:** 2026-10-27
- **Rama:** `fase-13e/operacion-diaria` (desde `main` en `604237f`, con F13d fusionada)
- **Objetivo:** U10 y U20 de la [revisión de la usuaria](../auditoria/2026-10-revision-usuaria.md):
  la relación diaria en Excel con hojas por clasificación, y en el escáner una cámara que no
  confunda y los horarios a la vista. Reglas: **N-183** y **N-184** (Base v2.42, que también
  registra N-185 y N-186 para F13e-2). Sin migración.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-183 (Excel por hojas), N-184 (cámara y horarios), N-185 y N-186 (para F13e-2) |
| B1 · API | `GET /asistencia/relacion/excel`: hojas **Puntual** (al final, marcados, los de puntualidad por confirmar), **Falta** (F y luego J), **Tardanza** (T y luego U) y **Sin ingreso registrado** (también los días no lectivos de su aula, para no perder a nadie); dentro de cada bloque, grado, sección y apellidos. Mismas columnas que la relación (documento solo si SQL lo entrega: el docente no lo recibe), fecha y hora de generación, todo texto (sin fórmulas), `no-store` |
| B2 · Interfaz | **Descargar Excel** reemplaza a «Exportar CSV» (el CSV del navegador y sus pruebas se retiran). En el escáner: **Cambiar cámara** (trasera ↔ frontal por `facingMode`, trasera por defecto, elección recordada en el equipo) en lugar del selector de dispositivos, solo con más de una cámara; la lista se vuelve a leer tras el permiso. Franja **Horario de hoy** con apertura, entrada, «puntual hasta» (entrada + tolerancia), límite del QR y salida del horario general vigente |
| B3 · Playwright | `e2e/operacion-diaria.spec.ts`: descarga del Excel con el nombre del día; la franja de horarios |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL | sin cambios |
| Backend | ruff, mypy, **237 pytest** (+2) |
| Frontend | oxlint, Prettier, tipos, **360 Vitest** (+4, −2 del CSV), build |
| Edge Function | sin cambios |
| Playwright | **54/54** con pila recién creada (+2), y la integración del despacho |
| Pruebas rojas | Las de B1 y B2 fallaron antes de cada implementación |
| Mutaciones | Backend: J antes que F, apellidos antes que grado, fórmulas sin proteger, documento siempre. Frontend: botón con una sola cámara, no recuerda la cámara, «puntual hasta» sin tolerancia, nombre fijo del archivo. Playwright: nombre fijo del archivo. Todas detectadas |

## Hallazgos

- La franja muestra el **horario general** (la versión vigente); un aula con horario especial
  puede diferir y la franja lo dice. El escáner atiende a toda la institución, así que no hay un
  aula a la que atarse.
- La cámara por `facingMode` evita elegir entre varias lentes traseras (gran angular, macro),
  que era la causa probable de la imagen extraña que vio el compañero.
- Una prueba de la ficha del estudiante («desde Estadísticas abre con el mismo periodo») falló
  una vez y pasó en las repeticiones, con y sin estos cambios: es intermitente y queda anotada
  como pendiente técnico.

## Despliegue

Sin migración: PR y fusionar. Hasta que se publique, la relación sigue con el CSV.

## Límites

- «Cambiar cámara» no se pudo probar en un celular real; lo cubren las pruebas de la interfaz.
  La prueba con celulares reales ya está en los pendientes de la usuaria.
- El Excel usa la zona horaria de Lima para la hora de generación (como el reporte mensual).

## Siguiente fase

**F13e-2 — cierre del día con casillas y Movimientos reorganizado** (U16, U18; N-185, N-186),
en `fase-13e/cierre-y-movimientos` desde `main` cuando se fusione esta.
