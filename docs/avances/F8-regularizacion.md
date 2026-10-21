# F8 — Justificaciones, regularización, suspensiones, bloqueos y casos en revisión

- **Fecha:** 2026-10-20
- **Rama:** `fase-08/regularizacion` (parte de `fase-07/asistencia` en `b7915f7`)
- **Objetivo (Base Maestra §15):** justificaciones, regularización, presencia sin hora, suspensiones, bloqueos y habilitaciones, casos en revisión y deshacer el cierre. Cierre: **tabla de precedencias de la §7.5 probada** (E-16).
- **Decisiones de la usuaria en esta fase:** N-22 (justificar por adelantado), N-23 (anular un ingreso por error), N-24 (excepción a una suspensión), N-25 a N-27 (rechazo auditado del suspendido, alcance de la suspensión, levantar desde una fecha). Base v2.9 y v2.10.

## Qué se hizo

Se entregó en cuatro bloques, cada uno con su migración, pruebas, rutas y pantallas.

### Base de datos (4 migraciones)

| Migración | Contenido |
|---|---|
| `20261026100000_justificaciones_y_regularizacion` | `app.justificacion` (+ fechas; alcance FALTA/TARDANZA/AMBAS; también fechas futuras, N-22; sin superposición del mismo alcance; anulación que revierte), `app.regularizacion` (`.`, T, F, J, U con motivo y fundamento; J y U exigen justificación; rige la última), presencia confirmada sin hora (hecho `PRESENCIA_CONFIRMADA`, clasificación pendiente) y **anulación de ingresos** (N-23: el hecho y su salida quedan marcados, nada se borra). **`app.recalcular_estado_diario` aplica toda la §7.5**: regularización de presencia > ingreso físico > «Ausente» manual > F del cierre > pendiente; después F → J y T → U con cualquier origen. `app.periodo_abierto_o_error` (hasta F9: año no cerrado) |
| `20261026100100_suspensiones_y_deshacer_cierre` | `app.suspension` + excepciones. El ingreso QR o manual de un suspendido responde **RECHAZADO** auditado sin crear asistencia (N-25); también impide la presencia confirmada y la regularización de presencia (N-26). Solo el administrador la levanta desde una fecha (N-27) o autoriza fechas de ingreso (N-24). Una suspensión sobre días con presencia abre un caso. `api.cierre_diario_deshacer` (solo administrador, con motivo): solo las F y J del cierre vuelven a pendiente |
| `20261026100200_bloqueos_y_habilitaciones` | `app.bloqueo` (operación × medio × alcance × vigencia; siempre prevalece, 409 `operacion_bloqueada`) y `app.habilitacion` (solo amplía la ventana del QR o de la salida en días lectivos; nunca anula un bloqueo). El hecho guarda la habilitación aplicada. Solo el administrador los gestiona |
| `20261026100300_casos_en_revision` | Bandeja paginada y resolución auditada (RESUELTO o DESCARTADO). Crear o eliminar una excepción NO_LECTIVO o JORNADA_ESPECIAL sobre una fecha con registros abre un caso `CAMBIO_CALENDARIO` y **no recalcula en silencio** (§7.2) |

### Backend

`app/modules/corrections` (día de un estudiante, regularizar, presencia, anular ingreso, justificaciones, suspensiones, casos en revisión), `app/modules/operational_rules` (bloqueos y habilitaciones), `/asistencia/cierres/deshacer`. `ResultadoAsistencia` admite hecho nulo, la advertencia `REEMPLAZA_AUSENTE_MANUAL` y el resultado `RECHAZADO`; `ExcepcionCalendario` devuelve `caso_revision_id`.

### Frontend

Pantallas nuevas: **Corrección del día**, **Justificaciones**, **Suspensiones**, **Casos en revisión** (Asistencia) y **Bloqueos y habilitaciones** (Organización escolar). Deshacer cierre en «Cierre del día» (solo administrador). El escáner y el registro manual muestran la advertencia y el rechazo. El calendario avisa del caso abierto. El buscador de estudiantes pasa a ser un componente compartido. Corrección aparte: la fecha inicial de los formularios se calculaba en UTC (desde las 19:00 de Lima proponía mañana).

## Verificación

| Verificación | Resultado |
|---|---|
| Batería SQL en base efímera | Lint limpio, **681 pgTAP** (26 archivos; F8 aporta 22: 57, 23: 45, 24: 38, 25: 31) y los 4 scripts de concurrencia (E-08, E-10, E-13, estudiantes, último administrador) |
| Pruebas que detectan fallos | Mutaciones detectadas en cada bloque: recálculo sin U y precedencia invertida; excepción de suspensión ignorada y deshacer sin recalcular; medio AMBOS y alcance de la habilitación ignorados; caso sin registros y caso resuelto dos veces. También en el backend y en el frontend |
| Backend | ruff, formato, mypy, **138 pytest** |
| Frontend | oxlint, Prettier, tipos, **153 Vitest**, build |
| Punta a punta contra Supabase **local** | Por bloque, con datos ficticios: justificación por adelantado → J al cierre → anulada → F; regularizaciones; anulación de un ingreso con su salida; presencia confirmada → regularizada; suspendido → RECHAZADO, excepción → ingresa, caso retroactivo; deshacer cierre y volver a cerrar; bloqueo y habilitación de salida; caso por cambio de calendario y su resolución |

**Escenarios de la Base cubiertos:** **E-16** (todas las filas de la §7.5, incluido «se deshace el cierre»), **E-23** (suspensión: J con justificación, F sin ella; ingreso rechazado y auditado), y RF-ORG-06/07, RF-REV-01.

## Decisiones técnicas

1. Un intento bloqueado es un error 409 (la Base no pide auditarlo); el de un suspendido es un resultado RECHAZADO auditado (N-25).
2. Bloqueos y habilitaciones no son retroactivos; el bloqueo sin fin rige hasta que se termine; la habilitación exige fin. Las horas se interpretan en Lima.
3. La INTERRUPCION del calendario no abre caso: es informativa y se registra cuando ya hay asistencia.
4. «Periodo abierto» = año no cerrado, en una sola función que F9 amplía con el cierre mensual (y el límite ordinario de las justificaciones, RF-JUS-03).

## Límites

- **RETORNO** se puede bloquear, pero tendrá efecto con los movimientos de E2 (F10). Lo mismo los casos `SALIDA_AUTOMATICA_INCIERTA` y `CONFLICTO_CIERRE`.
- RF-COR-03 (una clasificación pendiente bloquea el cierre mensual) y RF-MES-03 (mes cerrado) se aplican en F9.
- Pruebas de campo de las pantallas nuevas con el personal: pendientes de la usuaria.

## Para la usuaria

- Nube: `supabase db push` con las 4 migraciones `202610261000…`/`…100300` (después de las de F7), sin `config push`; redesplegar backend y frontend.
- Probar en el navegador: Corrección del día, Justificaciones, Suspensiones, Casos en revisión, Bloqueos y habilitaciones, y «Deshacer cierre» con la cuenta de administrador.

## Siguiente fase

**F9 — Cierre mensual y reportes** (Base §6.9, §6.10, §7.8, §7.9): cierre mensual versionado, reapertura, estados del año, Excel oficial, estadísticas y actividad. **Corte 2: núcleo E1.**
