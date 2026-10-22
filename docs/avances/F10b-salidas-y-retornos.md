# F10b — Salidas y retornos (E2)

- **Fecha:** 2026-10-22
- **Rama:** `fase-10b/salidas-y-retornos` (desde `main` en `a2ae7bf`, con el PR #9 fusionado)
- **Objetivo:** primera subfase de E2 (N-41): salida anticipada y temporal, retorno,
  conversión en definitiva y reingreso (RF-SAL-01 a 05), con la permanencia de §7.10 y los
  bloqueos de RETORNO. Reglas que faltaban en la Base: **N-47 a N-60**.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-47 a N-58 antes de escribir código (v2.23); al cerrar, N-59 a N-61 (v2.24) |
| B1 · Modelo (`20261102100000`) | `app.autorizacion_movimiento` (motivo y quién autoriza en texto libre, hora prevista solo en la temporal) con su tabla de estudiantes, lista para las permanencias grupales de F10c. El hecho gana `autorizacion_id` y `minutos_retraso`; un disparador valida el hecho relacionado (mismo estudiante y fecha; un retorno solo se liga a su salida temporal; un reingreso, a una salida definitiva). La **permanencia se calcula** a partir del último hecho vigente del día (`app.permanencia`); no se guarda |
| B2 · Comandos (`20261102100100`) | `api.movimiento_salida_anticipada`, `_salida_temporal`, `_retorno`, `_convertir_definitiva`, `_reingreso` y `_anular`: solo manuales (N-47), ADMIN y AUXILIAR, con idempotencia, auditoría, bloqueo por estudiante y fecha, bloqueos `SALIDA`/`RETORNO` (N-53), suspensión en el reingreso, horario (N-49), hora (N-55, N-59) y mes cerrado (N-56). Ninguno recalcula el estado diario (ADR-06) |
| B3 · Integración (`20261102100200`) | Seis funciones vigentes decidían con la lista fija `SALIDA_REGULAR`/`SALIDA_MANUAL`; ahora usan la permanencia: salida regular (N-50, N-51), anular ingreso en cascada sobre todos los movimientos del día (N-57), día del estudiante y relación diaria (permanencia, no para el docente, N-58), cierre mensual y actividad (N-60). Nueva consulta `api.movimientos_fuera` («Fuera ahora», retraso calculado al consultar, N-52) |
| B4 · API | Módulo `movements`: `/movimientos/salidas-anticipadas`, `/salidas-temporales`, `/retornos`, `/conversiones`, `/reingresos`, `/anulaciones` y `GET /fuera`. Los modelos existentes ganan campos opcionales (autorización, retraso, permanencia, retornos) |
| B5 · Interfaz | Pantalla **Movimientos** (ADMIN y AUXILIAR): «Fuera ahora» (vencidos primero, retorno y «No volverá» desde la lista, se actualiza cada minuto) y el día de un estudiante con su permanencia, sus registros con la autorización y solo las acciones que corresponden. La campana avisa quién no volvió a la hora prevista. El registro manual ya no ofrece «Salida» a quien está fuera; «Anular el ingreso» describe todos los movimientos que arrastra; «Actividad» muestra los retornos |
| B6 · Playwright | `e2e/movimientos.spec.ts`: salida temporal vencida → campana → retorno con retraso; «No volverá»; salida anticipada → reingreso; retorno rechazado por un bloqueo `RETORNO` del aula |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, `npm run db:test:aislado`) | lint sin advertencias; **39 archivos, 994 pruebas pgTAP** (nuevas: 36 con 27, 37 con 56, 38 con 28); concurrencia OK |
| Backend | ruff, formato, mypy; **174 pytest** (9 nuevas) |
| Frontend | oxlint, Prettier, tipos, **239 Vitest** (antes 230), build |
| Playwright | **21/21** en una pila recién creada, con la CSP activa |
| Mutaciones | Cada bloque se rompió a propósito: retorno que no vuelve a «dentro», sin control de «dentro», retraso siempre 0, sin control de suspensión, sin el control N-51, cascada antigua, ruta que envía el motivo como «quién autoriza», diálogo sin validar «quién autoriza», RPC sin exigir el bloqueo (Playwright). La prueba del backend **no** detectaba su mutación al principio; se reforzó |
| Prueba manual | La usuaria probó la pantalla en la pila local: correcta |

## Hallazgos

- Las pruebas 20 y 22 usaban la salida manual antes de la ventana, que N-50 ahora rechaza:
  comprueban el rechazo y usan la salida anticipada.
- **Incorporación en un día ya cerrado (N-61):** en la pila de pruebas un estudiante se
  incorporó con fecha de hoy segundos después del cierre de su aula y quedó «sin ingreso» en un
  día cerrado; el cierre mensual lo habría congelado en blanco. No es de F10b (viene de N-16);
  se corrige en **F10b2**, una fase pequeña aparte.
- El aviso de Vite por el bloque principal > 500 kB ya existía en `main` (786 kB → 802 kB con
  F10b, 213 → 218 kB comprimido); no afecta el funcionamiento.

## Límites

- El retorno es solo manual: el modo «Retorno» del escáner queda como mejora (N-47).
- «Fuera ahora» solo muestra hoy; la consulta de pendientes por fecha y aula (RF-SAL-08)
  es de F10c. Los avisos de retraso no se guardan ni se programan (F10d).
- Antes de fusionar hay que aplicar las tres migraciones en la nube (respaldo y
  `supabase db push`, `docs/operacion/supabase-nube.md`); si no, la API publicada fallaría en
  Movimientos.

## Siguiente fase

**F10b2 — incorporación en un día ya cerrado (N-61)**; después, **F10c — permanencias y
pendientes de salida** (RF-SAL-06, RF-SAL-08).
