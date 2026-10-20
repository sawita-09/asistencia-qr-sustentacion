# Tablero de avance por fases

Vista rápida del estado del proyecto. El plan completo está en la
[Base Maestra §15](../BASE_MAESTRA.md#15-plan-por-fases). Cada fase terminada tiene
su registro detallado en esta carpeta.

**Estados:** ⬜ pendiente · 🔄 en curso · ✅ terminada (verificada localmente) · 🔀 fusionada en `main`

| Fase | Contenido | Rama | Estado | Registro |
|---|---|---|---|---|
| F0 | Fundaciones: repositorio, documentación, Supabase, esqueletos, CI | `fase-00/fundaciones` | ✅ (PR pendiente) | [F0](F0-fundaciones.md) |
| F1 | Núcleo de datos y seguridad | `fase-01/nucleo-datos` | ✅ | [F1](F1-nucleo-datos.md) |
| F2 | Acceso: cuentas, roles, invitación, sesión, inactividad, personal | `fase-02/acceso` | ✅ (PR pendiente) | [F2](F2-acceso.md) |
| F3 | Organización escolar: años, aulas, calendario, horarios, institución, asignaciones docentes | `fase-03/organizacion-escolar` | ✅ (PR pendiente) | [F3](F3-organizacion-escolar.md) |
| F4 | Estudiantes: identidad, documentos, asignaciones | `fase-04/estudiantes` | ✅ (PR pendiente) | [F4](F4-estudiantes.md) |
| F5 | Importación PDF de nóminas | `fase-05/importacion-pdf` | ✅ (PR pendiente) | [F5](F5-importacion-pdf.md) |
| F6 | Carnets QR | `fase-06/carnets` | ✅ (PR pendiente) | [F6](F6-carnets.md) |
| F7 | Ingreso, salida y cierre diario — **Corte 1: piloto mínimo** | `fase-07/asistencia` | ✅ (PR pendiente; faltan pruebas de campo y respaldo operativo) | [F7](F7-asistencia.md) |
| F8 | Justificaciones, regularización, suspensiones, bloqueos, casos en revisión | `fase-08/regularizacion` | ✅ (PR pendiente) | [F8](F8-regularizacion.md) |
| F9 | Cierre mensual, año escolar, reporte Excel, estadísticas, actividad y auditoría — **Corte 2** | `fase-09/cierre-mensual` | ✅ (PR pendiente; para declarar el Corte 2 faltan RF-EST-09/10 y Playwright) | [F9](F9-cierre-mensual.md) |
| F10 | E2: movimientos, automatizaciones, incidencias | — | ⬜ | — |
| F11 | E3: apoderados y Web Push | — | ⬜ | — |
| F12 | E4: sin conexión y limpieza | — | ⬜ | — |

## Cómo se actualiza

- Al **empezar** una fase: crear su rama y marcarla 🔄.
- Al **cerrarla**: escribir `Fn-tema.md` (qué se hizo, verificación, hallazgos,
  siguiente fase) y marcarla ✅.
- Al **fusionar** su PR: marcarla 🔀.
