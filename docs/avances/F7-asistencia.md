# F7 — Ingreso, salida y cierre diario (Corte 1: piloto mínimo)

- **Fecha:** 2026-10-20
- **Rama:** `fase-07/asistencia` (parte de `fase-06/carnets` en `4494a5a`)
- **Objetivo (Base Maestra §15):** escáner (cámara y USB), registro manual, idempotencia, estados de resultado, salida regular, cierre manual, relación diaria y avisos. Con F7 queda implementado el **Corte 1** (pendiente el respaldo operativo y las pruebas de campo, ver abajo).

## Qué se hizo

### Base de datos (2 migraciones: `20261025100000`, `20261025100100`)

| Pieza | Contenido |
|---|---|
| `app.hecho_asistencia` | Un hecho por ingreso o salida con **hora observada** (null = desconocida) y **hora de registro** separadas (invariante 5), actor, `operation_id` único, credencial, asignación y horario aplicados. Un INGRESO por estudiante y fecha (índice único parcial, invariante 3). Catálogo `app.motivo_registro_manual` (§7.6) |
| `app.estado_diario` + historial | Clasificación vigente del día. **`app.recalcular_estado_diario(estudiante, fecha)` es la única función que decide** (§7.5, §9.4): ingreso físico (QR según horario; manual según lo que eligió el auxiliar) > F derivada del cierre > pendiente. Guarda origen, hecho, cierre y versión de horario aplicada; cada recálculo queda en el historial |
| `api.asistencia_ingreso_qr` | Ventana `[apertura, límite_QR)` con la hora del servidor; puntual hasta `entrada + tolerancia` inclusive; `DUPLICADO` o `YA_REGISTRADO_MANUALMENTE` sin cambios (RF-QR-05, §7.5); rechazos con código: `fuera_de_ventana`, `dia_no_lectivo`, `sin_asignacion`, `sin_horario`, `credencial_desconocida/revocada` |
| `api.asistencia_ingreso_manual` | Clasificación **elegida siempre** (PUNTUAL/TARDANZA), hora real opcional, motivo del catálogo opcional, nota; días pasados lectivos; nunca fechas futuras |
| `api.asistencia_salida_qr` / `_manual` | Exige ingreso previo; `SALIDA_REGULAR` en `[salida_regular, fin_salida)`; fuera de ventana solo manual con **motivo obligatorio** (`SALIDA_MANUAL`, convertible en E2). Una salida por día en C1 |
| `api.cierre_diario_vista_previa` / `_ejecutar` | Por aula, grado o secundaria; resultado por aula (`CERRADA`, `YA_CERRADA`, `NO_LECTIVO`, `ANTES_DE_HORA`, `SIN_HORARIO`); hoy solo después de `entrada + tolerancia` (el instante exacto se rechaza, E-14); días pasados siempre; nunca futuros; idempotente; la vista previa cuenta el mismo conjunto que se cerrará |
| `api.relacion_diaria` | Columnas de N-07; antes del cierre «sin ingreso registrado», después F; el docente solo hoy y sus aulas, sin documento |
| `api.cierres_pendientes` | Aulas lectivas sin cierre cuando ya terminó la ventana QR (RF-ASI-12). El aviso no cierra nada |
| `app.aula_tiene_registros_entre` | Ahora mira hechos y cierres: una incorporación retroactiva abre un caso en revisión solo si los hay (**N-16 completado**) |

### Backend

`app/modules/attendance`: `/asistencia/ingresos/{qr,manual}`, `/asistencia/salidas/{qr,manual}`, `/asistencia/motivos`, `/asistencia/cierres` (vista previa, ejecución, pendientes) y `/asistencia/relacion`.

### Frontend

`features/asistencia/`: **Escáner** (modo Ingreso/Salida explícito; cámara con `@zxing/browser` cargada de forma diferida; lector USB como teclado; resultado por lectura con nombre, ID, aula y clasificación; repeticiones inmediatas ignoradas; cada escaneo con su `operation_id`, consulta tras fallo de red y reintento con la misma clave), **Registro manual** (nada preseleccionado), **Cierre del día** (vista previa, aviso de pendientes, confirmación) y **Relación diaria** (CSV de texto sin fórmulas, con fecha y hora de generación).

## Verificación

| Verificación | Resultado |
|---|---|
| Batería SQL en base efímera | Lint limpio, **510 pgTAP** (22 archivos; F7 aporta 20: 36 y 21: 27), concurrencia: **E-10** (dos laptops → un ingreso y un duplicado) y **E-13** (ingreso y cierre simultáneos en ambos órdenes → el estudiante queda con su ingreso y el cierre no lo cuenta como falta), además de E-08, estudiantes y último administrador |
| Pruebas que detectan fallos | Mutación del recálculo (ignorar el cierre y no distinguir tardanza): 9 fallos en 20 y 21 |
| Backend | ruff, formato, mypy, **120 pytest** |
| Frontend | oxlint, Prettier, tipos, **122 Vitest**, build (el escáner va en un trozo aparte de 486 kB; el principal 637 kB) |
| Punta a punta contra Supabase **local** | Reposición de carnet → QR leído del PDF → ingreso QR de madrugada rechazado por ventana (07:15–07:45) → ingreso manual TARDANZA sin hora → QR posterior `YA_REGISTRADO_MANUALMENTE` → salida manual sin motivo 422 y con motivo `SALIDA_MANUAL` → relación de hoy (TARDANZA / SIN_INGRESO) → vista previa de hoy `ANTES_DE_HORA` y de ayer `LISTA` → cierre de ayer con 3 faltas → relación de ayer con F → fecha futura 422 |

**Escenarios de la Base cubiertos:** E-09 (ventana y tolerancia, incluido el instante exacto), E-10, E-11, E-12, E-13, E-14; tabla §7.5 en la parte de C1 (QR, manual, F del cierre reemplazada por un ingreso posterior, duplicados).

## Decisiones técnicas

1. En C1 hay **una salida por día**; los ciclos de salida y retorno llegan en E2 con el mismo modelo de hechos.
2. La **relación diaria se exporta como CSV desde el navegador** (texto entre comillas, fórmulas neutralizadas). El Excel oficial con plantilla es el reporte mensual de F9.
3. El escáner ignora el mismo carnet durante 4 segundos (ráfaga de la cámara); un segundo escaneo real se informa como duplicado por el servidor.
4. Los hechos conservan `horario_version_id`/`horario_excepcion_id`: cambiar el horario no reclasifica el pasado (invariante 7).

## Límites y lo que falta para cerrar el Corte 1

- **Pruebas de campo** (Base §16): cámara de la laptop y externa, lector USB con distribución en español (E-15), 3–5 puestos a la vez (RNF-06), wifi del colegio. No se pueden hacer desde aquí.
- **Respaldo operativo** (Base §12.3, `docs/operacion/`): script de `pg_dump` cifrado a cargo del CIST y restauración ensayada. Pendiente de documentar con la usuaria.
- **Despliegue** (D03 de la auditoría): proxy del mismo origen, HTTPS, CSP y límites de peticiones antes de usarlo con datos reales.
- Habilitaciones excepcionales, bloqueos, suspensiones, presencia confirmada, justificaciones y deshacer cierre son de C2 (F8).

## Para la usuaria

- Nube: `supabase db push` con `20261025100000` y `20261025100100`; frontend con `npm ci` (nueva dependencia `@zxing/browser`) y redespliegue del backend.
- Probar en Chrome/Edge: Escáner (permiso de cámara; probar con la hoja impresa de carnets y el lector USB), Registro manual, Cierre y Relación diaria.
- Recordatorio: la **ventana QR** real es la del horario configurado (07:15–07:45 por defecto); fuera de ella el sistema pide el registro manual, como manda la Base.

## Siguiente fase

**F8 — Justificaciones, regularización, suspensiones, bloqueos y casos en revisión** (Base §6.7, §6.8, §7.5 completo, RF-ORG-06/07, RF-ASI-13).
