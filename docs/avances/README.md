# Tablero de avance por fases

Vista rápida del estado del proyecto. El plan completo está en la
[Base Maestra §15](../BASE_MAESTRA.md#15-plan-por-fases). Cada fase terminada tiene
su registro detallado en esta carpeta.

**Estados:** ⬜ pendiente · 🔄 en curso · ✅ terminada (verificada localmente) · 🔀 fusionada en `main`

**Al 20-10-2026:** subidas a GitHub todas las ramas hasta `fase-08b/ajustes-interfaz`, con sus
migraciones aplicadas en la nube (confirmado por la usuaria). `fase-09/cierre-mensual` y
`fase-09/auditoria-integral` subidas por la usuaria (sin `db push`). `fase-09/correcciones-revision`
terminada, **sin subir**. Ningún PR fusionado todavía.

| Fase | Contenido | Rama | Estado | Registro |
|---|---|---|---|---|
| F0 | Fundaciones: repositorio, documentación, Supabase, esqueletos, CI | `fase-00/fundaciones` | ✅ (PR pendiente) | [F0](F0-fundaciones.md) |
| F1 | Núcleo de datos y seguridad | `fase-01/nucleo-datos` | ✅ (PR pendiente) | [F1](F1-nucleo-datos.md) |
| F2 | Acceso: cuentas, roles, invitación, sesión, inactividad, personal | `fase-02/acceso` | ✅ (PR pendiente) | [F2](F2-acceso.md) |
| F3 | Organización escolar: años, aulas, calendario, horarios, institución, asignaciones docentes | `fase-03/organizacion-escolar` | ✅ (PR pendiente) | [F3](F3-organizacion-escolar.md) |
| F4 | Estudiantes: identidad, documentos, asignaciones | `fase-04/estudiantes` | ✅ (PR pendiente) | [F4](F4-estudiantes.md) |
| F5 | Importación PDF de nóminas | `fase-05/importacion-pdf` | ✅ (PR pendiente) | [F5](F5-importacion-pdf.md) |
| F5b | Rediseño de la interfaz (menú, colores del escudo) | `fase-05b/interfaz` | 🔄 bloque 1 de 3 hecho (ver «Lo que falta», punto 4) | — |
| F6 | Carnets QR | `fase-06/carnets` | ✅ (PR pendiente) | [F6](F6-carnets.md) |
| F7 | Ingreso, salida y cierre diario — **Corte 1: piloto mínimo** | `fase-07/asistencia` | ✅ (PR pendiente; faltan pruebas de campo y respaldo operativo) | [F7](F7-asistencia.md) |
| F8 | Justificaciones, regularización, suspensiones, bloqueos, casos en revisión | `fase-08/regularizacion` | ✅ (PR pendiente) | [F8](F8-regularizacion.md) |
| F8b | Ajustes de interfaz pedidos por la usuaria: documento solo con número, botones en Carnets, registro manual por lista, filtro por grado, calendario por colores (N-28), filtros de excepciones | `fase-08b/ajustes-interfaz` | ✅ (PR pendiente) | — (commits de la rama; Base v2.12) |
| F9 | Cierre mensual, año escolar, reporte Excel, estadísticas, actividad y auditoría — **Corte 2** | `fase-09/cierre-mensual` | ✅ (PR pendiente; para declarar el Corte 2 faltan RF-EST-09/10) | [F9](F9-cierre-mensual.md) |
| Auditoría | Auditoría integral y estabilización de F0–F9: 4 defectos SQL corregidos (migración `20261029100000`), 1 del escáner, Playwright configurado con pila efímera y CI | `fase-09/auditoria-integral` (desde `fase-09/cierre-mensual`) | ✅ (PR pendiente) | [Informe](../auditoria/2026-10-20-auditoria-integral.md) |
| Correcciones | Segunda revisión de la auditoría: CI rota por la semilla e2e (P1), marcación en años no activos y activación anticipada (P2, N-34), F sin asignación tras un retiro retroactivo (P3), deadlock cierre mensual/calendario (P4), artefacto versionado (P5) y pruebas más estrictas (migración `20261030100000`) | `fase-09/correcciones-revision` (desde `fase-09/auditoria-integral`) | ✅ (PR pendiente) | [Informe](../auditoria/2026-10-20-segunda-revision.md) |
| F9b | Completar el **Corte 2**: estudiantes sin asignación y preparación del año nuevo (RF-EST-09/10) y **compensar un lote (RF-IMP-09, N-33)** como bloque separado, con sus flujos Playwright | — (crear `fase-09b/corte-2` desde `fase-09/correcciones-revision`) | ⬜ **siguiente** | — |
| F10 | E2: movimientos, automatizaciones, incidencias | — | ⬜ | — |
| F11 | E3: apoderados y Web Push | — | ⬜ | — |
| F12 | E4: sin conexión y limpieza | — | ⬜ | — |

## Cómo se actualiza

- Al **empezar** una fase: crear su rama y marcarla 🔄.
- Al **cerrarla**: escribir `Fn-tema.md` (qué se hizo, verificación, hallazgos,
  siguiente fase) y marcarla ✅.
- Al **fusionar** su PR: marcarla 🔀.

## Lo que falta (para retomar en otro chat)

Orden sugerido. Antes de empezar, leer `AGENTS.md` y `ESTADO_ACTUAL.md` (carpeta de trabajo,
fuera del repositorio) y la [Base Maestra](../BASE_MAESTRA.md). Las decisiones vigentes llegan
hasta **N-35** (Base §18). La rama más reciente es `fase-09/correcciones-revision` (sobre
`fase-09/auditoria-integral`): las fases nuevas parten de ella.

### 1. F9b — Completar el Corte 2 (siguiente)

- **RF-EST-10 (Base §6.3):** lista de estudiantes **sin asignación vigente** para un año y una
  fecha, con su última aula o «Sin aula anterior registrada», distinguiendo «aún no asignado»
  de «asignación terminada» y su causa. Va como RPC de consulta (ADMIN y AUXILIAR, matriz §5)
  con prueba pgTAP, ruta del backend y pantalla en Estudiantes.
- **RF-EST-09 (Base §6.3):** preparar el año nuevo **sin promoción automática**: que un
  estudiante no aparezca en una nómina no lo retira. Revisar con la usuaria qué apoyo de
  pantalla necesita (por ejemplo, partir de la lista de RF-EST-10 del año nuevo); si falta una
  regla, preguntar y registrarla como N-33 en adelante.
- **RF-IMP-09 (N-33), bloque separado:** solo el administrador compensa un lote de
  importación equivocado, con vista previa de dependencias (asignaciones, asistencia,
  carnets), motivo y auditoría, sin borrados en cascada. Si falta una regla (por ejemplo,
  qué hacer si el lote ya tiene asistencia), preguntar y registrarla como N-36 en adelante.
- **Playwright (Base §13 y §16):** ya está configurado (auditoría del 20-10-2026): pila
  efímera con datos ficticios, 14 flujos por rol (ingreso QR por lector y manual, cierre del
  día, justificación, cierre mensual, reporte, carnets, importación, invitación) y trabajo de
  CI (`docs/guias/pruebas-punta-a-punta.md`). En F9b se agregan los flujos de RF-EST-09/10.
- Al terminar: `docs/avances/F9b-*.md`, fila F9b en ✅ y declarar el **Corte 2** en la Base §15.

### 2. Para declarar el Corte 1 (lo hace la usuaria con el colegio)

- **Pruebas de campo** (Base §16): escáner con la hoja de carnets impresa al 100 %, cámara de la
  laptop y externa, lector QR USB con teclado en español (E-15), 3 a 5 puestos a la vez, wifi
  del colegio; registro manual, cierre y relación diaria. Anotar tiempos y fallos.
- **Respaldo operativo** (Base §12.3): `pg_dump` diario cifrado a cargo del CIST y una
  restauración de prueba cronometrada. Falta documentarlo en `docs/operacion/` con la usuaria.
- **Despliegue seguro** (D03 de la auditoría, ver F7 «Límites»): proxy del mismo origen, HTTPS,
  CSP y límites de peticiones antes de usarlo con datos reales.

### 3. Validaciones con los usuarios

- **Excel del reporte mensual impreso** en A4 y validado con el monitor y el auxiliar antes de
  declararlo oficial (Base §6.10.1).
- **Hoja de carnets impresa** y leída con la cámara y el lector (F6).
- Probar en el navegador las pantallas de F8, F8b y F9 con cuentas reales de prueba.

### 4. F5b — Rediseño de la interfaz (bloques pendientes)

- **Bloque 2:** Inicio con datos reales (lo que el sistema ya conoce: identidad y rol, accesos,
  cierres pendientes, avisos, casos en revisión), sin cifras inventadas.
- **Bloque 3:** estilo uniforme de las pantallas con los tokens del escudo.
- La rama `fase-05b/interfaz` quedó atrás de las fases siguientes: conviene hacerlos en una rama
  nueva desde la más reciente.

### 5. Pendientes técnicos de la auditoría (F2, «Queda pendiente»)

- **D02 (se cumple, N-35):** `contracts/openapi.json` exportado y comparado en la CI, y sobre
  de respuesta de los comandos (§9.7). Antes de publicar.
- **D03:** flujo `implicit`/CSP antes de publicar (ver punto 2). Bloquea usar datos reales.
- **D04:** logs JSON con `request_id` (RNF-16). Antes de publicar.
- **D06:** propuesta [ADR-13](../adr/ADR-13-validacion-de-formularios.md) (mantener la
  validación actual); falta que la usuaria la apruebe o elija la adopción gradual.

### 6. Decisiones abiertas de la usuaria

- **N-15:** dónde guardar el logo institucional (Base §18).
- **N-21:** silueta por sexo en el carnet (Base §18).
- **Límites de F4** (F4 «Límites conocidos»): cómo anular una asignación registrada por error y
  qué hacer con asignaciones futuras al registrar un término; decidir solo si aparecen en el uso.

### 7. Fases siguientes (Base §15)

- **F10 — E2:** salidas anticipadas y temporales, retornos, reingresos, permanencias (§6.11,
  §7.10), salida y cierre diario automáticos con `pg_cron` (RF-ASI-14, RF-ORG-09) e incidencias
  docentes (§6.12). Los bloqueos de RETORNO y los casos `SALIDA_AUTOMATICA_INCIERTA` y
  `CONFLICTO_CIERRE` ya existen en el modelo y se activan aquí.
- **F11 — E3:** apoderados, vínculos y Web Push (§6.13).
- **F12 — E4:** modo sin conexión y limpieza de años cerrados (§6.14, §11.4).

