# Tablero de avance por fases

Vista rápida del estado del proyecto. El plan completo está en la
[Base Maestra §15](../BASE_MAESTRA.md#15-plan-por-fases). Cada fase terminada tiene
su registro detallado en esta carpeta.

**Estados:** ⬜ pendiente · 🔄 en curso · ✅ terminada (verificada localmente) · 🔀 fusionada en `main`

**Al 24-11-2026:** todas las fases de la tabla están fusionadas en `main` (último PR: #61), salvo
la última (w31, verificada y pendiente de PR); la CI de `main` está en verde. La **prueba piloto**
sigue en curso desde el viernes 13-11-2026 con una sola aula (5.º A), en el proyecto de la nube
vaciado el 11-11 (`docs/operacion/vaciar-la-base.md`). **91 migraciones de 91 aplicadas en la
nube** (comprobadas el 19-11-2026).

| Fase | Contenido | Rama | Estado | Registro |
|---|---|---|---|---|
| F0 | Fundaciones: repositorio, documentación, Supabase, esqueletos, CI | `fase-00/fundaciones` | 🔀 Fusionada (PR #1) | [F0](F0-fundaciones.md) |
| F1 | Núcleo de datos y seguridad | `fase-01/nucleo-datos` | 🔀 Fusionada (PR #2) | [F1](F1-nucleo-datos.md) |
| F2 | Acceso: cuentas, roles, invitación, sesión, inactividad, personal | `fase-02/acceso` | 🔀 Fusionada (PR #3) | [F2](F2-acceso.md) |
| F3 | Organización escolar: años, aulas, calendario, horarios, institución, asignaciones docentes | `fase-03/organizacion-escolar` | 🔀 Fusionada (PR #3) | [F3](F3-organizacion-escolar.md) |
| F4 | Estudiantes: identidad, documentos, asignaciones | `fase-04/estudiantes` | 🔀 Fusionada (PR #3) | [F4](F4-estudiantes.md) |
| F5 | Importación PDF de nóminas | `fase-05/importacion-pdf` | 🔀 Fusionada (PR #3) | [F5](F5-importacion-pdf.md) |
| F5b | Rediseño de la interfaz (menú, colores del escudo) | `fase-05b/interfaz` | 🔀 Bloque 1 fusionado (PR #3); los bloques 2 y 3 se retomaron en F10i, F13c-2 y los ajustes del piloto (ver «Lo que falta») | — |
| F6 | Carnets QR | `fase-06/carnets` | 🔀 Fusionada (PR #3) | [F6](F6-carnets.md) |
| F7 | Ingreso, salida y cierre diario — **Corte 1: piloto mínimo** | `fase-07/asistencia` | 🔀 Fusionada (PR #3); faltan las pruebas de campo y el respaldo periódico (la restauración de prueba está hecha, w27) | [F7](F7-asistencia.md) |
| F8 | Justificaciones, regularización, suspensiones, bloqueos, casos en revisión | `fase-08/regularizacion` | 🔀 Fusionada (PR #3) | [F8](F8-regularizacion.md) |
| F8b | Ajustes de interfaz pedidos por la usuaria: documento solo con número, botones en Carnets, registro manual por lista, filtro por grado, calendario por colores (N-28), filtros de excepciones | `fase-08b/ajustes-interfaz` | 🔀 Fusionada (PR #3) | — (commits de la rama; Base v2.12) |
| F9 | Cierre mensual, año escolar, reporte Excel, estadísticas, actividad y auditoría — **Corte 2** | `fase-09/cierre-mensual` | 🔀 Fusionada (PR #3); RF-EST-09/10 llegaron con F9b | [F9](F9-cierre-mensual.md) |
| Auditoría | Auditoría integral y estabilización de F0–F9: 4 defectos SQL corregidos (migración `20261029100000`), 1 del escáner, Playwright configurado con pila efímera y CI | `fase-09/auditoria-integral` (desde `fase-09/cierre-mensual`) | 🔀 Fusionada (PR #3) | [Informe](../auditoria/2026-10-20-auditoria-integral.md) |
| Correcciones | Segunda revisión de la auditoría: CI rota por la semilla e2e (P1), marcación en años no activos y activación anticipada (P2, N-34), F sin asignación tras un retiro retroactivo (P3), deadlock cierre mensual/calendario (P4), artefacto versionado (P5) y pruebas más estrictas (migración `20261030100000`) | `fase-09/correcciones-revision` (desde `fase-09/auditoria-integral`) | 🔀 Fusionada (PR #3) | [Informe](../auditoria/2026-10-20-segunda-revision.md) |
| F9b | Completar el **Corte 2**: estudiantes sin asignación y preparación del año nuevo (RF-EST-09/10) y **compensar un lote (RF-IMP-09, N-33)** como bloque separado, con sus flujos Playwright | `fase-09b/corte-2` (desde `main`) | 🔀 Fusionada (PR #4); **Corte 2 declarado el 18-11-2026** (Excel impreso validado, N-225) | [F9b](F9b-corte-2.md) |
| F10a | Despliegue seguro: sin tokens en la URL, CSP y mismo origen (D03), logs JSON (D04), Render, Cloudflare Pages y ping | `fase-10a/despliegue-seguro` (desde `main`) | 🔀 Fusionada (PR #5–#7) y **publicada** el 21-10 | [F10a](F10a-despliegue-seguro.md) |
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
| F12b-2 | E4: arranque de la aplicación sin red: caché del armazón y solo el escáner sin conexión (N-198 a N-201, ADR-16) | `fase-12b/arranque-sin-red` | 🔀 Fusionada (PR #37) | [F12b-2](F12b-arranque-sin-red.md) |
| F16a | Tercera revisión de la usuaria: ingreso manual de hoy solo dentro del horario del día, salvo habilitación (W1; N-202) | `fase-16a/registro-en-horario` | 🔀 Fusionada (PR #38), migración en la nube | [F16a](F16a-registro-en-horario.md) |
| F14 | IA: alertas tempranas de patrones de asistencia contra la línea base del estudiante y de su aula (idea 3 de N-166, aprobada por el monitor el 04-11-2026) | `fase-14/alertas-patrones` (desde `main`) | 🔀 Fusionada (PR #39), 3 migraciones en la nube | [F14](F14-alertas-patrones.md) |
| F16b | Revisión completa antes de la demostración al director: desafío de Cloudflare de Render y ping (W2), asperezas de la interfaz (W3 a W10), plurales (W5), pila de demostración con datos ficticios realistas (W12) | `fase-16/w2-demo` (desde `main`) | 🔀 Fusionada (PR #40) | [F16b](F16b-revision-demo.md) |
| F16 (w13) | El 429 propio de Render al despertar un servicio dormido: el proxy reintenta y responde `api_no_disponible` (W13) | `fase-16/w2-notas`, `fase-16/w13-api-despertando` | 🔀 Fusionada (PR #41 y #42) | [Revisión 3](../auditoria/2026-11-revision-usuaria-3.md) |
| F16 (w14–w15) | Después de la demostración: pila de demostración en Windows y portal de la familia (W14); menú agrupado, listas con filtro por estado, carnets de un aula en un paso, fechas tecleadas y actualización automática (W15 a W21); carnet nuevo sin silueta (N-209); IP del cliente solo con secreto del proxy (P1) y ámbito al cerrar alertas (P3) | `fase-16/w14-demo-laptop`, `fase-16/w14-familia-portal`, `fase-16/w15-ajustes-piloto` | 🔀 Fusionada (PR #43 y #44), migración `20261124100000` en la nube | [Revisión 3](../auditoria/2026-11-revision-usuaria-3.md) |
| F16 (w16–w17) | Pedidos de la tutora del aula del piloto: pantallas sin desbordes en el celular y relación diaria en tarjetas; la tutora resuelve los vínculos de su aula (N-210); carnet horizontal, 10 por hoja (N-211); varios días sin clases de una vez (N-212); «Mis datos» del apoderado (N-213); recorrido guiado corregido (W22); arreglos de la CI | `fase-16/w16-tutora-celular`, `fase-16/w16b-lint-e2e`, `fase-16/w16c-e2e-incidencias`, `ci/main-no-se-cancela`, `fase-16/w17-capturas-manual` | 🔀 Fusionada (PR #45 a #49), migraciones `20261125100000` a `20261127100000` en la nube | Base v2.53 a v2.56 (registro de cambios) |
| F16 (w18–w21) | Arranque del piloto: carnets, solicitudes de apoderados y vista del docente antes del primer día del año (N-214 a N-216); «Revisa tu correo» con qué hacer si no llega; ping externo las 24 horas; el sistema recomienda Gmail (N-217); abiertos entonces N-218 a N-221 | `fase-16/w18-carnets-antes-del-inicio`, `fase-16/w19-solicitudes-antes-del-inicio`, `fase-16/w20-api-iniciando`, `fase-16/w21-correo-y-ping` | 🔀 Fusionada (PR #50 a #53); migraciones `20261128100000`, `20261129100000` y `20261129100100` en la nube | Base v2.57 a v2.59 (registro de cambios) |
| F16 (w22) | Pedidos de la responsable del primer día del piloto: la campana y la bandeja «Avisos» marcan como leído lo que muestran, al abrirlas (N-222); la lista de «Estudiantes» dice quién tiene apoderado vinculado, filtra por eso y resume el aula (N-218) | `fase-16/w22-campana-y-apoderados` (desde `main`) | 🔀 Fusionada (PR #54); migraciones `20261130100000` y `20261130100100` en la nube | Base v2.60 (registro de cambios) |
| F16 (w23) | La lectura guardada sin conexión se muestra en azul, no como una advertencia | `fase-16/w23-escaner-sin-conexion-azul` | 🔀 Fusionada (PR #55); solo frontend | — |
| F16 (w25) | Protección de datos, con el visto bueno de la Dirección (18-11-2026): el **aviso de privacidad aprobado** rige como versión `2026-11-18` y deja de ser borrador (N-115); aprobar a quien no es padre, madre ni tutor legal exige la **autorización escrita** de uno de ellos (N-223) | `fase-16/w25-privacidad-aprobada` (desde `main`) | 🔀 Fusionada (PR #56); migraciones `20261201100000` y `20261201100100` en la nube | Base v2.61 (registro de cambios) |
| F16 (w26) | **Conservación configurable** (N-224): la institución elige si conserva en línea solo el año en curso, también el último cerrado o los dos últimos (valor inicial); se cambia en «Exportar y limpiar» con motivo y auditoría, y no borra nada por sí solo. **Corte 2 declarado** (N-225) | `fase-16/w26-conservacion-y-corte-2` (desde `main`) | 🔀 Fusionada (PR #57) | Base v2.62 (registro de cambios) |
| F16 (w27) | **Restauración de prueba** (C-10, N-226): respaldo de la nube restaurado en una pila local vacía y guía `docs/operacion/respaldo-y-restauracion.md` con lo que el respaldo no trae (tareas de `pg_cron`, secretos, historial de migraciones) | `fase-16/w27-restauracion-probada` (desde `main`) | 🔀 Fusionada (PR #58); solo documentación | Base v2.63 (registro de cambios) |
| F16 (w28) | Tres cierres del piloto: la **sesión del personal** vence a las **ocho horas** de inactividad (N-227); etiqueta **«Posible duplicado»** en las solicitudes de apoderados cuando otra cuenta con el mismo documento pidió al mismo estudiante (N-220); aviso **«El sistema se está iniciando»** con el botón «Iniciar el sistema» cuando la API está dormida (N-221) | `fase-16/w28-sesion-duplicados-y-arranque` (desde w27) | 🔀 Fusionada (PR #59); migraciones `20261203100000` y `20261203100100` en la nube | Base v2.64 (registro de cambios) |
| F16 (w29) | Advertencia en rojo y etiqueta en la bandeja para las solicitudes de quien no es madre, padre ni tutor (N-223); en celular, «Suspendidos hoy» a todo el ancho y «Datos técnicos» de la auditoría sin desborde | `fase-16/w29-avisos-y-celular` (desde w28) | 🔀 Fusionada (PR #60); solo frontend | Base v2.65 (registro de cambios) |
| F16 (w30) | Prueba intermitente de la reconfirmación de la sesión al volver la red: la llamada asíncrona se espera con `waitFor`, no se supone | `fase-16/w30-prueba-intermitente` | 🔀 Fusionada (PR #61); solo pruebas | — |
| F16 (w31) | Causa de la prueba intermitente de `ProveedorSesion`: el evento «volvió la red» llegaba antes de que el efecto registrara su oyente; ahora la prueba lo espera (más plazos de `waitFor`). Puesta al día de esta tabla y de la Base Maestra | `fase-16/w31-prueba-intermitente` | 🔀 Fusionada (PR #62); solo pruebas y documentación | Base v2.66 y v2.67 (registro de cambios) |
| F16 (w32) | **Calendario de asistencia del estudiante** en su ficha para el administrador, el auxiliar y el tutor (N-230, RF-REP-09), pedido por el asesor de la responsable | `fase-16/w32-calendario-estudiante` (desde `main`) | 🔀 Fusionada (PR #63), migración `20261204100000` en la nube | Base v2.68 (registro de cambios) |
| F16 (w33) | «Cambiar de aula» solo permite otra sección del mismo grado; el administrador corrige un grado registrado por error (N-232). Las pgTAP 29, 65 y 68 ya no fallan el día 1 del mes | `fase-16/w33-cambio-de-grado`, `fase-17/asistente-propuesta` | 🔀 Fusionada (PR #64 y #65), migración `20261205100000` en la nube | Base v2.70 (registro de cambios) |
| F17 | **IA: asistente de consultas del personal** en lenguaje natural (idea 1 de N-166; N-231): Cloudflare Workers AI solo clasifica la frase filtrada; el sistema consulta con los permisos de la persona y responde con plantillas y atajos | `fase-17/asistente-b1-prueba` (desde `main`) y, desde el 04-12-2026, `fase-17/asistente-modelo-propio` (modelo propio entrenado en la PC, sin IA externa; N-242, ADR-21) | 🔄 En prueba (ramas solo en la PC, no se publica); migraciones `20261206100000`, `20261207100000` y `20261210100000` | [F17](F17-asistente-consultas.md) |
| F18 | **IA: patrones de asistencia** (N-234 a N-238, ADR-19, §6.18): datos simulados con su verdad, P1 (día de la semana) y P3 (faltan juntos) como tipos de alerta, bandeja, detalle y calendario de la ficha; medición contra la verdad. **Solo demostración (sustentación del 07-12-2026): no se fusiona** | `fase-18/patrones-asistencia` (desde `main`) | 🔄 En curso; migración `20261208100000` solo en la rama | [F18](F18-patrones.md) |
| F19 | **IA: predicción del riesgo de inasistencia** (N-239 a N-241, ADR-20, §6.19): regresión logística entrenada con datos simulados, puntuación nocturna en SQL, lista «Riesgo estimado» y ficha, comparada con la regla simple. **Solo demostración: no se fusiona** | `fase-19/prediccion-riesgo` (desde F18) | 🔄 En curso; migración `20261209100000` solo en la rama | [F19](F19-prediccion.md) |
| F20 | **IA integrada:** asistente (F17) + patrones (F18) + predicción del riesgo (F19) en una sola rama; el asistente responde también sobre los patrones y el riesgo. **Solo demostración: no se fusiona** | `fase-20/ia-integrada` (desde F19 + `fase-17/asistente-modelo-propio`) | 🔄 En curso; sin migraciones propias | [F17](F17-asistente-consultas.md), [F18](F18-patrones.md), [F19](F19-prediccion.md) |

## Cómo se actualiza

- Al **empezar** una fase: crear su rama y marcarla 🔄.
- Al **cerrarla**: escribir `Fn-tema.md` (qué se hizo, verificación, hallazgos,
  siguiente fase) y marcarla ✅.
- Al **fusionar** su PR: marcarla 🔀.

## Lo que falta (para retomar en otro chat)

Actualizado el 24-11-2026. Antes de empezar, leer `AGENTS.md` y `ESTADO_ACTUAL.md` (carpeta de
trabajo, fuera del repositorio) y la [Base Maestra](../BASE_MAESTRA.md) vigente. Las fases nuevas
parten de `main`.

### 1. Desarrollo

- **Pendientes abiertos del piloto** (Base §18): solo **N-219**, avisos al celular para el
  personal (trabajo futuro). **N-220** (posible duplicado) y **N-221** (botón «Iniciar el
  sistema») quedaron hechos en w28; **N-223** (autorización escrita) en w25. El siguiente
  pendiente es **N-231** (N-228 y N-229: RNF-07 retirado y comprobaciones de la responsable; N-230: calendario del estudiante, 29-11-2026). De N-218 quedó fuera, a propósito, la tarjeta de Inicio con «familias
  vinculadas».
- **Capturas de la ayuda y manual en PDF:** hay que regenerarlos; cambiaron Estudiantes (N-218),
  la campana (N-222) y los textos del correo (N-217).
- **Manuales técnicos y mapa del código** (07 y 08-11-2026): por decisión de la responsable
  (14-11-2026) **no forman parte del repositorio**; son material de estudio y de entrega que ella
  mantiene fuera, en su equipo. Aquí quedan la Base, los ADR, las guías y la operación.
- **w24 (instalador y manuales) no se sube:** decisión de la usuaria (18-11-2026); esa rama vive
  solo en su PC, desde el `main` anterior (`b329678`).
- **F16 — tercera revisión de la usuaria** (`docs/auditoria/2026-11-revision-usuaria-3.md`):
  W1 a W22 hechas y fusionadas. Las peticiones posteriores del piloto están en las filas w23 a
  w31 de la tabla.
- **F14 — IA:** fusionada (PR #39). Mejoras posibles después: patrón «día de la semana»,
  parámetros editables desde la pantalla, una etapa supervisada con las revisiones (F14b).
- **F5b, bloque 3** (estilo uniforme): el encabezado común de página se aplicó solo a las
  pantallas rediseñadas antes del piloto; extenderlo al resto es decisión de la usuaria. El
  bloque 2 (Inicio con datos reales) quedó cubierto por F13c-2 y el rediseño de Inicio.
- **D02** (N-35): `contracts/openapi.json` exportado y comparado en la CI, y sobre de respuesta
  de los comandos (§9.7).
- **Puesta en marcha** (N-190, `docs/operacion/puesta-en-marcha.md`): instalación limpia en
  cuentas institucionales cuando haya correo institucional (fase H: eliminar el proyecto de
  prueba, que tiene datos reales). Con el correo institucional se resuelve también N-217.

### 2. Pruebas con usuarios y en el colegio (las hace la usuaria)

- **Prueba piloto en curso** (5.º A, desde el 13-11-2026): anotar tiempos y fallos del uso
  diario; las observaciones entran en la revisión 3.
- **Sin conexión** (F12b): abrir el escáner con red, cortarla, recargar, leer y volver a
  conectar; también con el wifi conectado y sin internet; cerrar sesión sin red.
- **Almacenamiento** (F12a): el aviso del 70 % en Configuración → Institución.
- **Avisos en celulares reales** (F11e, paso 7 de `docs/operacion/web-push.md`).
- **Pruebas de campo del Corte 1** (Base §16): carnets impresos al 100 %, cámara de la laptop y
  externa, lector USB con teclado en español (E-15), 3 a 5 puestos a la vez, wifi del colegio;
  registro manual, cierre y relación diaria, con tiempos y fallos.
- ~~Excel del reporte mensual impreso~~: validado por el monitor y el auxiliar; **Corte 2
  declarado el 18-11-2026** (N-225). De campo quedan la contingencia en papel y el respaldo.
- **Respaldo operativo** (Base §12.3): la restauración de prueba está hecha (w27); queda el
  `pg_dump` cifrado periódico a cargo del CIST.

### 3. Decisiones abiertas de la usuaria

- ADR-13 (D06, validación de formularios): aprobarla o elegir la adopción gradual.
- N-15 (logo), N-193 (datos de estudiantes que no continúan), N-166 (IA: ideas 1 y 2, sin
  aprobar).
- N-201: confirmar el cierre de sesión sin red pendiente (se agregó derivado de RF-ACC-06).
- «Quién autoriza» obligatorio en la permanencia; botón «Probarlo en este celular» para los
  avisos.
- Aviso de privacidad (N-115): **aprobado por la Dirección el 18-11-2026** (versión
  `2026-11-18`); los documentos de `Proteccion_de_datos/` siguen **sin revisión legal**.
  Revisión de compañeros de los PR #3 a #7.
- Límites de F4: anular una asignación registrada por error y asignaciones futuras al
  registrar un término (decidir solo si aparecen en el uso).
