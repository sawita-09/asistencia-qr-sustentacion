# F10d — Cierre diario y salida automáticos con `pg_cron` (E2)

- **Fecha:** 2026-10-22
- **Rama:** `fase-10d/automatizaciones` (desde `main` en `0ae2d5c`, con F10c fusionada)
- **Objetivo:** RF-ASI-14 (cierre diario automático), RF-SAL-07 (salida automática), RF-ORG-09
  (activarlas por separado y ver su horario y ejecuciones) y RF-ORG-06 (los bloqueos también
  afectan a los procesos automáticos). Reglas que faltaban en la Base: **N-72 a N-83**.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-72 a N-83 (v2.27) |
| B1 · Modelo (`20261105100000`) | `app.tarea_configuracion` (activa, minutos; ambas desactivadas por defecto), `app.tarea_ejecucion` (tarea + fecha + aula, horas prevista y efectiva, intentos, estado, detalle, error), `hora_programada` en el hecho; consultar el estado y configurar con motivo (ADMIN y AUXILIAR) |
| B2–B4 · Ejecución (`20261105100100`) | `app.ejecutar_tareas`: hoy y hasta 7 días atrás; cierre igual que el manual (se omite si ya estaba cerrado, si un cierre se deshizo a mano o si el mes está cerrado); salida automática a quien estaba dentro, salvo permanencia, con caso en revisión ante la duda y omitida por bloqueo de salida; reintentos (3) y aviso al administrador. Confirmación de la salida automática con una salida observada posterior. `pg_cron` cada 5 minutos. «Ejecutar ahora» (ADMIN) |
| B5 · API | Módulo `tasks`: `GET /tareas-automaticas`, `POST /tareas-automaticas/{tarea}/configuracion`, `POST /tareas-automaticas/ejecutar` |
| B6 · Interfaz | **Configuración → Tareas automáticas** (tarjetas, cambiar, ejecutar ahora, horario de hoy por aula, últimas ejecuciones con retraso y fallos). La salida automática se distingue en el día, la relación y el registro manual, y se confirma en Pendientes |
| B7 · Playwright | `e2e/tareas.spec.ts`: activar, ejecutar ahora, F del cierre, salida automática salvo permanencia, confirmación; el auxiliar no ejecuta |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera) | lint; **45 archivos, 1125 pgTAP** (nuevas: 43 con 18, 44 con 39, reloj simulado); concurrencia OK |
| Backend | ruff, mypy, **183 pytest** (3 nuevas) |
| Frontend | oxlint, Prettier, tipos, **244 Vitest**, build |
| Playwright | **26/26** en una pila recién creada, con la CSP |
| Mutaciones | tarea activa por defecto, ignorar la permanencia, ignorar la duda, recerrar un día deshecho, la ruta que ignora la tarea pedida, la hora prevista de una tarea desactivada, la salida automática que no marca (Playwright): todas se detectan. Dos pruebas no detectaban su mutación al principio y se reforzaron |

## Hallazgos

- **Medianoche:** `time + interval` «da la vuelta»; con el límite QR a las 23:58 y 15 minutos, la
  hora prevista salía 00:13 del mismo día y la tarea habría corrido de madrugada. Se topa en
  23:59:59 (`app.hora_mas_minutos`). Lo destapó la semilla de la pila de pruebas.
- **Actividad (error de F10b):** al agregar la columna «Retornos», la fila de procesos
  automáticos quedó corrida. Corregido; la prueba comprueba la columna de cada cifra.
- **Cierre de sesión (no era de F10d):** la CI del PR falló en `acceso.spec` porque una consulta
  de Inicio que iba en camino volvió con 401 justo después de «Cerrar sesión», y el aviso
  correcto se cambió por «La sesión se cerró». Una marca de cierre voluntario lo evita; la
  prueba nueva reproduce el instante exacto y falla sin el arreglo.
- La regla de duda (N-77) hace que un ingreso registrado **después** de la hora prevista abra un
  caso en vez de marcar la salida: es lo esperado al recuperar un día atrasado.

## Despliegue

Trae **2 migraciones**. Orden: respaldo, **`db push` y después fusionar**. Las funciones
reemplazadas conservan su firma y solo agregan datos, y las tareas nacen desactivadas: en
producción nada cambia hasta activarlas. La migración crea la extensión `pg_cron` y el trabajo
`asistencia-qr-tareas-automaticas` (N-83). Después del `db push`, comprobar en el panel de
Supabase (Integrations → Cron, o el SQL Editor con `select jobname, schedule, active from
cron.job;`) que quedó activo. Si el `db push` fallara por la extensión, se activa `pg_cron` en
Database → Extensions y se repite.

## Límites

- La campana avisa los **fallos**, no cada ejecución normal (N-81).
- Más de 7 días de atraso no se recuperan solos (N-75): se cierra a mano.
- El recorrido de Playwright espera hasta dos minutos de reloj real.

## Siguiente fase

**F10e — incidencias docentes** (§6.12).
