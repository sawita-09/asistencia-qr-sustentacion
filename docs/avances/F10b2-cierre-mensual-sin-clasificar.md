# F10b2 — Cierre mensual sin casillas en blanco (N-61)

- **Fecha:** 2026-10-22
- **Rama:** `fase-10b2/incorporacion-dia-cerrado` (desde `main` en `c303cdd`, con F10b fusionada)
- **Origen:** hallazgo de F10b en la pila de pruebas. Un estudiante incorporado con fecha de
  hoy segundos después del cierre de su aula quedó «sin ingreso» en un día cerrado.

## Decisión (N-61)

Primero se eligió aplicarle la F derivada del cierre. Al revisarlo, la usuaria lo cambió:
el incorporado **queda «sin ingreso»**, porque no estaba en el aula cuando se cerró, y si
corresponde se registra su ingreso o se regulariza a mano. Como resguardo, el **cierre
mensual no procede** mientras quede un estudiante sin clasificar en un día cerrado: el reporte
definitivo nunca congela una casilla en blanco.

## Qué se hizo

| Pieza | Contenido |
|---|---|
| SQL (`20261103100000`) | `app.evaluar_cierre_mensual` informa `sin_clasificar` (estudiante y fecha de cada día cerrado sin clasificación en el aula) y el estado `SIN_CLASIFICAR`, que impide cerrar. Va después de «días sin cerrar» y «puntualidades pendientes» |
| API | `SIN_CLASIFICAR` en el estado del aula y la lista `sin_clasificar` (vacía si la base todavía no tiene la migración) |
| Interfaz | Cierre mensual muestra «Hay estudiantes sin clasificar» con cada estudiante y sus días, y el enlace a Corrección del día |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera) | lint; **40 archivos, 1005 pgTAP** (nueva: 39 con 11); concurrencia OK |
| Backend | ruff, mypy, **175 pytest** |
| Frontend | oxlint, Prettier, tipos, **239 Vitest**, build |
| Playwright | **21/21** en una pila recién creada, con la CSP |
| Mutaciones | sin la condición `SIN_CLASIFICAR` (pgTAP), sin el estado en el esquema (pytest), agrupación por estudiante rota (Vitest): las tres se detectan |

## Despliegue

Trae una migración. **Primero fusionar** (la API nueva acepta la base anterior) y después
respaldo y `supabase db push`. Al revés, si la base ya tuviera un caso así, la API publicada
anterior no reconocería el estado nuevo en la vista previa del cierre mensual.

## Límites

- Las cifras de F y presentes que guarda cada cierre diario son las del momento del cierre; no
  cambian con incorporaciones posteriores.
- La incorporación retroactiva sigue abriendo el caso en revisión de N-16 cuando corresponde.

## Siguiente fase

**F10c — permanencias y pendientes de salida** (RF-SAL-06, RF-SAL-08).
