# Tablero de avance por fases

Vista rápida del estado del proyecto. El plan completo está en la
[Base Maestra §15](../BASE_MAESTRA.md#15-plan-por-fases). Cada fase terminada tiene
su registro detallado en esta carpeta.

**Estados:** ⬜ pendiente · 🔄 en curso · ✅ terminada (verificada localmente) · 🔀 fusionada en `main`

**Al 20-10-2026:** subidas a GitHub todas las ramas hasta `fase-08b/ajustes-interfaz`, con sus
migraciones aplicadas en la nube (confirmado por la usuaria). `fase-09/cierre-mensual` y
`fase-09/auditoria-integral` y `fase-09/correcciones-revision` subidas; esta última fusionada en
`main` (PR #3, con F2–F9). Ningún `db push` de F9 en adelante. `fase-09b/corte-2` terminada, **sin subir**.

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
| F9b | Completar el **Corte 2**: estudiantes sin asignación y preparación del año nuevo (RF-EST-09/10) y **compensar un lote (RF-IMP-09, N-33)** como bloque separado, con sus flujos Playwright | `fase-09b/corte-2` (desde `main`) | ✅ (PR pendiente; para declarar el Corte 2 falta validar el Excel impreso) | [F9b](F9b-corte-2.md) |
| F10a | Despliegue seguro: sin tokens en la URL, CSP y mismo origen (D03), logs JSON (D04), Render, Cloudflare Pages y ping | `fase-10a/despliegue-seguro` (desde `main`) | ✅ Fusionada (PR #5–#7) y **publicada** el 21-10 | [F10a](F10a-despliegue-seguro.md) |
| F10i | Interfaz con las referencias de Figma (N-42 a N-46): barra superior, menú contraíble, Configuración, Inicio, Estudiantes, Estadísticas | `fase-10/interfaz` (desde `main`) | 🔀 Fusionada (PR #9) | [F10i](F10i-interfaz.md) |
| F10b | E2: salidas y retornos (RF-SAL-01 a 05, §7.10, N-47 a N-60) | `fase-10b/salidas-y-retornos` (desde `main`) | 🔀 Fusionada (PR #10), migraciones en la nube | [F10b](F10b-salidas-y-retornos.md) |
| F10b2 | Cierre mensual sin casillas en blanco (N-61) | `fase-10b2/incorporacion-dia-cerrado` (desde `main`) | 🔀 Fusionada (PR #11), migración en la nube | [F10b2](F10b2-cierre-mensual-sin-clasificar.md) |
| F10c | E2: permanencias y pendientes de salida (RF-SAL-06, 08, N-62 a N-71) | `fase-10c/permanencias-y-pendientes` (desde `main`) | 🔀 Fusionada (PR #12), migraciones en la nube | [F10c](F10c-permanencias-y-pendientes.md) |
| F10d | E2: cierre diario y salida automáticos con `pg_cron` (RF-ASI-14, RF-SAL-07, RF-ORG-09, N-72 a N-83) | `fase-10d/automatizaciones` (desde `main`) | 🔀 Fusionada (PR #13), migraciones en la nube y `pg_cron` activo | [F10d](F10d-tareas-automaticas.md) |
| F10e | E2: incidencias docentes (§6.12, RF-INC-01 a 05, N-84 a N-96) | `fase-10e/incidencias` (desde `main`) | 🔀 Fusionada (PR #14), migraciones en la nube | [F10e](F10e-incidencias-docentes.md) |
| F11a | E3: cuentas de familia con el primer hijo (RF-APO-01, 02, 04, N-97 a N-119, ADR-14) | `fase-11a/cuentas-familia` (desde `main`) | 🔀 Fusionada (PR #15), migraciones en la nube; registro cerrado hasta F11b (N-119) | [F11a](F11a-cuentas-familia.md) |
| F11b | E3: bandeja de vínculos (RF-APO-03, 04, N-120 a N-132) | `fase-11b/vinculos` (desde `main`) | 🔀 Fusionada (PR #16), migración en la nube, registro de familias abierto | [F11b](F11b-vinculos.md) |
| F11c | E3: consulta de la familia (RF-APO-05, N-133 a N-144) | `fase-11c/consulta-apoderado` (desde `main`) | 🔀 Fusionada (PR #17), migración en la nube | [F11c](F11c-consulta-apoderado.md) |
| F11d | E3: outbox de avisos a la familia (RF-NOT-02, N-145 a N-155), sin envío todavía | `fase-11d/outbox` (desde `main`) | 🔀 Fusionada (PR #18), migraciones en la nube | [F11d](F11d-outbox.md) |
| F11e | E3: avisos al celular con Web Push (RF-NOT-01, N-08, N-156 a N-165) | `fase-11e/web-push` y `fase-11e/configuracion` | 🔀 Fusionada (PR #19 y #20), migraciones en la nube y configurada; falta la prueba con celulares | [F11e](F11e-web-push.md) |
| F11f | Arreglos de la revisión integral: R1 (sesión de familia), R2, R3, R4, R7 y R8 (N-167 a N-170) | `fase-11f/correcciones-revision` | 🔀 Fusionada (PR #21), migraciones en la nube | [F11f](F11f-correcciones-revision.md) |
| F13a | Mejoras de la usuaria: reenviar y cancelar invitaciones, enlaces de 24 h, personal por rol (U1, U3; N-171 a N-174) | `fase-13a/personal` | 🔀 Fusionada (PR #22), migración en la nube y enlaces de 24 h en el panel | [F13a](F13a-invitaciones-y-filtros.md) |
| F13b-1 | Mejoras de la usuaria: auditoría legible, con frases, «sobre qué», lista de cambios y filtros por tema y persona (U4; N-175 a N-177 en la Base) | `fase-13b/auditoria-legible` | 🔀 Fusionada (PR #23), migración en la nube | [F13b-1](F13b-auditoria-legible.md) |
| F13b-2 | Mejoras de la usuaria: ficha del personal y varias aulas por asignación, todas o ninguna (U2, U5 a y b; N-175, N-177) | `fase-13b/ficha-personal` | 🔀 Fusionada (PR #24), migración en la nube | [F13b-2](F13b-ficha-personal.md) |
| F13c-1 | Mejoras de la usuaria: la ficha del estudiante como centro (suspender, justificar, corregir, casos) y WhatsApp al apoderado (U7, U11 a U14; N-178, N-179) | `fase-13c/ficha-estudiante` | 🔀 Fusionada (PR #25), migración en la nube | [F13c-1](F13c-ficha-estudiante.md) |
| F13c-2 | Mejoras de la usuaria: Inicio muestra suspendidos hoy, casos por revisar y últimas justificaciones, con sus listas y el contador del menú (U11 a U13; N-180) | `fase-13c/inicio` | 🔀 Fusionada (PR #26), migración en la nube | [F13c-2](F13c-inicio.md) |
| F13d | Mejoras de la usuaria: aviso en la campana al llegar una solicitud de apoderado, cajas de conteo y filtro por aula en la bandeja (U6, U8; N-181, N-182) | `fase-13d/solicitudes` | 🔀 Fusionada (PR #27), migración en la nube | [F13d](F13d-solicitudes.md) |
| F13e-1 | Mejoras de la usuaria: relación diaria en Excel por hojas; cámara y horarios en el escáner (U10, U20; N-183, N-184) | `fase-13e/operacion-diaria` | 🔀 Fusionada (PR #28) | [F13e-1](F13e-operacion-diaria.md) |
| F13e-2 | Mejoras de la usuaria: cierre del día con casillas (cada aula por separado) y Movimientos reorganizado (U16, U18; N-185, N-186) | `fase-13e/cierre-y-movimientos` | 🔀 Fusionada (PR #29), migración en la nube | [F13e-2](F13e-cierre-y-movimientos.md) |
| F15a | Ayuda en la aplicación: índice por rol, 39 capítulos cortos, «?» por pantalla y guía pública de familias (V1; N-187) | `fase-15a/ayuda` | 🔀 Fusionada (PR #30) | [F15a](F15a-ayuda.md) |
| F15b | Ayuda en la aplicación: 39 capítulos completos y capturas de las 10 pantallas clave (V1; N-187) | `fase-15b/capitulos` | 🔀 Fusionada (PR #31) | [F15b](F15b-capitulos.md) |
| F15c | Ayuda en la aplicación: recorrido guiado por rol al primer ingreso, con «Ver el recorrido otra vez» (V2 nivel 1; N-188) | `fase-15c/recorrido` | 🔀 Fusionada (PR #32) | [F15c](F15c-recorrido.md) |
| F15d | Ayuda en la aplicación: recorridos por pantalla en las 10 clave desde el «?» (V2 nivel 2; N-188) | `fase-15d/recorridos-pantalla` | 🔀 Fusionada (PR #33) | [F15d](F15d-recorridos-pantalla.md) |
| F15e | Ayuda en la aplicación: manual para imprimir o guardar como PDF, por perfil (V3; N-189) | `fase-15e/manual` | 🔀 Fusionada (PR #34) | [F15e](F15e-manual.md) |
| F12a | E4: limpieza autorizada de años cerrados (exportación verificada, elegibilidad N-09, seudonimización) y aviso del 70 % del límite (N-191, N-192) | `fase-12a/limpieza` | 🔀 Fusionada (PR #35), migración en la nube | [F12a](F12a-limpieza.md) |
| F12b-1 | E4: escáner sin conexión, cola local con la hora del dispositivo marcada como diferida (RF-OFF-01, N-194 a N-197, ADR-15) | `fase-12b/cola-escaner` | 🔀 Fusionada (PR #36), migración en la nube | [F12b-1](F12b-cola-escaner.md) |
| F12b-2 | E4: arranque de la aplicación sin red: caché del armazón y solo el escáner sin conexión (N-198 a N-201, ADR-16) | `fase-12b/arranque-sin-red` | ✅ Cerrada; falta el PR (sin migraciones) | [F12b-2](F12b-arranque-sin-red.md) |

## Cómo se actualiza

- Al **empezar** una fase: crear su rama y marcarla 🔄.
- Al **cerrarla**: escribir `Fn-tema.md` (qué se hizo, verificación, hallazgos,
  siguiente fase) y marcarla ✅.
- Al **fusionar** su PR: marcarla 🔀.

## Lo que falta (para retomar en otro chat)

Orden sugerido. Antes de empezar, leer `AGENTS.md` y `ESTADO_ACTUAL.md` (carpeta de trabajo,
fuera del repositorio) y la [Base Maestra](../BASE_MAESTRA.md). Las decisiones vigentes llegan
hasta **N-174** (Base §18; N-166 es un pendiente abierto). La rama más reciente es `fase-09b/corte-2` (sobre `main`): las fases
nuevas parten de ella o de `main` una vez fusionada.

### 1. Corte 2: software completo (F9b), falta validarlo

- F9b terminada (`F9b-corte-2.md`): RF-EST-10, RF-EST-09 y RF-IMP-09 con sus flujos Playwright.
- Para **declarar el Corte 2**: validar el **Excel impreso** con el monitor y el auxiliar
  (punto 3) y ver la CI de `fase-09b/corte-2` en verde. Luego, en la Base §15, marcar el Corte 2.
- E2 completa (F10b a F10e). E3 en curso: F11a a F11e fusionadas; falta probar con celulares los avisos de F11e. F11f (arreglos de la revisión integral) cerrada.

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
- **D03 y D04:** cumplidos en F10a (falta publicar con la guía `docs/operacion/despliegue.md`).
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
- **F11 — E3:** apoderados, vínculos y Web Push (§6.13), en cinco subfases (N-97): F11a ✅, F11b ✅, F11c ✅, F11d ✅ (outbox), F11e ✅ (Web Push, pendiente la prueba con celulares).
- **F12 — E4:** modo sin conexión y limpieza de años cerrados (§6.14, §11.4).

