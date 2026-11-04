# F16a — Ingreso manual dentro del horario del día

- **Fecha:** 2026-11-04
- **Rama:** `fase-16a/registro-en-horario` (desde `main` en `2b15779`, con F12b-2 fusionada)
- **Objetivo:** primera observación de la tercera revisión de la usuaria (W1,
  `docs/auditoria/2026-11-revision-usuaria-3.md`): que no se registren ingresos de madrugada. La
  usuaria eligió la opción B, **solo para el ingreso**: **N-202** (Base v2.48), que precisa
  RF-ASI-04.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | v2.48: N-202, RF-ASI-04 precisado, fase F16 en §15. Documento de la tercera revisión con la W1 y tres dudas respondidas sin cambios (sesión de una cuenta del personal que es apoderada, horario de los avisos, qué es un bloqueo). Tablero: F12b-2 fusionada (PR #37) y «Lo que falta» reescrito |
| B1 · Base de datos (`20261122100000`) | `app.ingreso_manual_en_horario_o_error`: los días anteriores pasan; hoy, la hora de Lima debe estar en `[apertura, fin_salida)` del horario efectivo del aula, o haber una habilitación vigente de ingreso con medio manual o ambos; si no, `fuera_de_horario` (409) con la franja en el mensaje. `api.asistencia_ingreso_manual` (misma firma) la llama después del horario y guarda la habilitación aplicada en el hecho. El bloqueo sigue antes y prevalece. La salida manual no cambia |
| B2 · API | Sin cambios: el backend traduce el error de la RPC como cualquier otro |
| B3 · Interfaz | Registro manual muestra, en el ingreso de hoy, la franja del horario general («de 07:15 a 15:30»), aclarando que un aula con horario especial usa el suyo, que fuera de la franja hace falta una habilitación y que los días anteriores se cargan a cualquier hora. El rechazo exacto del servidor se ve en la fila. Ayuda: Registro manual (franja, mensaje, habilitación, la salida no cambia) y Bloqueos (un bloqueo no es un horario diario; la habilitación de ingreso manual sí amplía la franja). Captura de Registro manual regenerada |
| B4 · Playwright | `e2e/registro-manual-horario.spec.ts`: aula de 3.º propia con un horario de hoy que terminó a las 00:03; el ingreso manual se rechaza con la franja y, tras una habilitación del administrador, se registra |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base aislada, desde cero) | lint sin avisos; **68 archivos, 1789 pgTAP** (nueva: 67 con 17); concurrencia **14/14** |
| Backend | sin cambios: ruff, formato, mypy, **249 pytest** |
| Frontend | oxlint, Prettier, tipos, **529 Vitest** (+4), build |
| Playwright | **77/77** con pila recién creada (+1) |
| Pruebas rojas | pgTAP (rechazos y habilitaciones) y Vitest (3 de la franja) fallaron antes de cada implementación |
| Mutaciones | SQL (9): días anteriores limitados, franja hasta el límite del QR, sin la apertura, habilitación por QR o de salida, sin guardarla en el hecho, mensaje sin la franja, nunca rechazar, 422. Frontend (4): la franja en la salida o en otra fecha, hasta el límite del QR, desde la entrada. Playwright: la función que nunca rechaza. Todas detectadas |

## Hallazgos

- **Pruebas que dependían de registrar a cualquier hora.** pgTAP 41 (permanencias) y 42
  (pendientes de salida) y la e2e de permanencias registraban ingresos manuales de hoy en
  horarios que terminaban a las 00:03: con N-202 fallaban todo el día. Ahora crean una
  habilitación de ingreso manual, que es la vía que prevé la regla.
- En rojo, varios rechazos de la prueba nueva «pasaban» porque el estudiante ya tenía ingreso y
  el duplicado también da 409: los rechazos se comprueban por el mensaje del horario.
- El script de mutaciones solo contaba los «not ok»: dos mutaciones parecían sobrevivir porque
  cortaban la prueba con un `ERROR`. Contando también los errores y el plan incumplido, se ven
  detectadas.
- Una excepción de horario ya usada por un ingreso no se puede borrar (el hecho la guarda): la
  e2e no la borra al terminar.

## Despliegue

Trae **1 migración** (`20261122100000`). Orden: respaldo, `db push --dry-run` (solo esa),
`db push` y fusionar. Entre el `db push` y la publicación nueva, la pantalla anterior sigue
funcionando: el rechazo llega como un error más y se ve en la fila.

## Límites

- La franja que muestra la pantalla es la del **horario general**: si un aula tiene una
  excepción ese día, el servidor decide con la suya y su mensaje lo dice.
- Lo anotado en papel **hoy** después del fin de la salida se carga **mañana** (como día
  anterior) o con una habilitación.
- La salida manual sigue aceptándose después del fin de la salida, con motivo (decisión de la
  usuaria).

## Siguiente fase

Nuevas observaciones de la tercera revisión (W2…), si las hay; si no, F14 (IA, si se aprueba
N-166) o las pruebas en el colegio.
