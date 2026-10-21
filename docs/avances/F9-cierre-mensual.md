# F9 — Cierre mensual, año escolar, reporte Excel, estadísticas, actividad y auditoría

- **Fecha:** 2026-10-20
- **Rama:** `fase-09/cierre-mensual` (parte de `fase-08b/ajustes-interfaz`)
- **Objetivo (Base Maestra §15):** cierre mensual versionado, reapertura, estados del año, Excel oficial, estadísticas y actividad. Cierre: **Corte 2, núcleo E1** (ver «Para declarar el Corte 2»).
- **Decisiones de la usuaria en esta fase:** N-29 (preliminar: blanco sin cierre, P pendiente), N-30 (cambio de sección = trasladado / sin matrícula), N-31 (una hoja por aula), N-32 (A4 horizontal). Base v2.13.

## Qué se hizo

### Base de datos (4 migraciones)

| Migración | Contenido |
|---|---|
| `20261028100000_cierre_mensual` | `app.matriz_mensual` (una sola fuente para la vista previa, la instantánea y el preliminar: orden alfabético, `. F T J U P` o vacío, sombreados no académico, sin matrícula, trasladado, retirado, fallecido). `app.cierre_mensual` + filas: instantánea **versionada** con nombres, documento y orden tal como se mostraron y las versiones de horario y calendario usadas; una VIGENTE por aula y mes; reabrir (ADMIN, con motivo) la deja SUSTITUIDA. Cerrar (ADMIN y AUXILIAR) exige el mes terminado, sus días de clases cerrados y ninguna puntualidad pendiente (RF-COR-03); las salidas sin registrar son observaciones. **Mes cerrado** (RF-MES-03): `periodo_abierto_o_error` lo rechaza (justificaciones, correcciones, contingencia, E-22) y triggers protegen calendario, excepciones de horario y asignaciones (E-18); única excepción, la salida manual con motivo. `app.aviso_interno`: aviso a los administradores al cerrar, sin duplicados; meses terminados pendientes de cierre (RF-MES-05) |
| `20261028100100_cierre_del_anio` | `api.anio_cerrar` (solo con todos los meses cerrados, E-19) y `api.anio_reabrir` (con motivo; los meses siguen cerrados hasta reabrir el que se corrija, §7.9). Corrección: un mes termina en su último día **o en el fin del año escolar**, lo que ocurra antes (si no, diciembre recién se cerraba en enero) |
| `20261028100200_reporte_mensual` | `api.reporte_mensual`: encabezado institucional (grado en palabras) y matriz por aula; DEFINITIVO desde la versión vigente (un nombre corregido después no cambia) o PRELIMINAR en vivo. Pantalla y Excel usan la misma respuesta (§9.4) |
| `20261028100300_estadisticas_actividad_auditoria` | `api.estadisticas` (conteos sumados, nunca porcentajes promediados; cada día cuenta en el aula donde estaba el estudiante; % con un decimal, J fuera, sin denominador = sin días evaluables, E-20; matriz §5: ADMIN, AUXILIAR años no cerrados, DOCENTE sus tutorías). `api.actividad_resumen` (por persona; un reintento no suma; automáticos aparte). `api.auditoria_consultar` (**RF-AUD-01, pendiente desde C1**: ADMIN toda, AUXILIAR la propia) |

### Backend

Módulos nuevos `monthly` (cierre mensual y avisos) y `reports` (datos del reporte, **Excel con `openpyxl`**, estadísticas, actividad, auditoría); rutas `/anios/{id}/cerrar`, `/reabrir`, `/meses-abiertos`. El Excel: una hoja por aula, A4 horizontal ajustado al ancho, encabezado de la plantilla, sin totales, sombreados con abreviatura en la primera celda (no solo color), leyenda, pie «Generado el:» en hora de Lima y **todo texto como texto** (E-21); descarga con `Cache-Control: no-store` y «PRELIMINAR» o la versión en el nombre del archivo. Nuevas dependencias: `openpyxl` y `types-openpyxl`.

### Frontend

Pantallas nuevas: **Cierre mensual** (Asistencia), **Reporte mensual**, **Estadísticas**, **Actividad** y **Auditoría** (grupo Reportes) y **Avisos** (acceso en el menú lateral con el número sin leer). En Años y aulas: **Cerrar año** (muestra antes los meses que faltan) y **Reabrir año**.

## Verificación

| Verificación | Resultado |
|---|---|
| Batería SQL en base efímera | Lint limpio, **795 pgTAP** (32 archivos; F9 aporta 28: 45, 29: 20, 30: 14, 31: 22) y los 4 scripts de concurrencia |
| Pruebas que detectan fallos | Mutaciones detectadas en cada bloque (mes cerrado sin efecto, cambio de sección como retirado, pendientes ignorados, fin de mes sin el fin del año, año cerrado con meses abiertos, definitivo en vivo, texto como fórmula, abreviatura de sombreados, J en el denominador, auditoría ajena); también en backend y frontend |
| Backend | ruff, formato, mypy, **155 pytest** (el Excel se abre de nuevo con `openpyxl` y se comprueban hojas, encabezado, título, celdas, sombreados, página y pie) |
| Frontend | oxlint, Prettier, tipos, **189 Vitest**, build |
| Punta a punta contra Supabase **local** (solo lectura) | Vista previa de setiembre y octubre, meses pendientes, reporte preliminar del 1.er grado, Excel descargado (zip válido, nombre con PRELIMINAR, no-store), estadísticas, actividad, auditoría, avisos y meses abiertos del año |

**Escenarios de la Base cubiertos:** **E-18** (mes cerrado rechaza calendario, asignación y justificación; la reapertura genera una nueva versión), **E-19** (año con un mes abierto no se cierra), **E-20** (83,3 %), **E-21** (texto con `=` como texto; el definitivo se reproduce desde su versión), **E-22** (contingencia rechazada tras el cierre y aceptada tras la reapertura).

## Decisiones técnicas

1. El cierre mensual guarda la matriz completa del mes (`dias` + una fila por estudiante con sus celdas en `jsonb`): el definitivo se reproduce exactamente, sin recalcular.
2. Los cambios que afectan un mes cerrado se bloquean con triggers sobre calendario, excepciones de horario y asignaciones, además de `periodo_abierto_o_error` en los comandos.
3. Un mes se considera terminado en su último día o en el fin del año escolar, lo que ocurra antes.
4. Las filas sombreadas llevan una abreviatura (SM, TR, RE, FA) en su primera celda para no depender solo del color (RF-REP-02).
5. **Estabilización (auditoría del 20-10-2026, migración `20261029100000`):** toda modificación de un mes toma un bloqueo compartido del mes y el cierre mensual uno exclusivo (la instantánea nunca queda desactualizada por una carrera); reabrir un mes bloquea la fila del año como cerrar el año (E-19 bajo concurrencia); cerrar el año pone `FIN_DE_AÑO` a las asignaciones abiertas; un día sin asignación efectiva ni ingreso no produce estado. Script de concurrencia `cierre_mensual.sh` y pgTAP 32.

## Para declarar el Corte 2 (no estaba en F9)

- **RF-EST-09 / RF-EST-10:** preparar el año nuevo sin promoción automática y la **lista de estudiantes sin asignación** (con su última aula o «Sin aula anterior registrada»). Son del Corte 2 y están planificados en **F9b** (Base v2.15, §15).
- **Playwright:** la Base pide flujos completos por rol «desde el corte 2». La auditoría del 20-10-2026 (`docs/auditoria/2026-10-20-auditoria-integral.md`) dejó configurada la pila efímera, 14 flujos y el trabajo de CI (`docs/guias/pruebas-punta-a-punta.md`); F9b los amplía con RF-EST-09/10.
- **Validación del Excel impreso** con el monitor y el auxiliar antes de declararlo oficial (§6.10.1), y pruebas de campo de las pantallas nuevas.

## Para la usuaria

- Nube: `supabase db push` con las 4 migraciones `20261028100000`…`100300`, sin `config push`; el backend necesita `uv sync` (`openpyxl`) y redesplegarse; el frontend, redesplegarse.
- Probar: Cierre mensual de un mes terminado (con sus días cerrados), Reporte mensual (preliminar y, tras cerrar, definitivo) e imprimir el Excel en A4; Estadísticas, Actividad, Auditoría y Avisos; Cerrar y reabrir año con un año de prueba.

## Siguiente fase

Completar el Corte 2 (RF-EST-09/10 y sus flujos Playwright) y después **F10 — E2**: movimientos, permanencias, salida y cierre automáticos (`pg_cron`), incidencias.
