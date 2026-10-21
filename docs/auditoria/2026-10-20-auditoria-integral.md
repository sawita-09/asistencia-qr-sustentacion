# Auditoría integral y estabilización — 20 de octubre de 2026

- **Alcance:** todo lo implementado hasta F9 (F0–F9, incluidas F5b bloque 1 y F8b), sus
  integraciones (SQL ↔ API ↔ frontend) y la CI. Fuente de verdad: Base Maestra v2.15
  (v2.16 al cerrar), ADR-01 a ADR-12, `docs/guias/migraciones.md`.
- **Rama:** `fase-09/auditoria-integral`, creada desde `fase-09/cierre-mensual` en
  `937e5b7` (HEAD local; F9 sin subir). Commits de la auditoría: `f234c73` (SQL),
  `85ab607` (escáner), `3092f9c` (Playwright), y los de corrección de Vitest y
  documentación que siguen.
- **Antecedente:** `AUDITORIA_CODIGO_2026-10-19.md` (fuera del repositorio). H01–H08, D01, D05 y
  D07 ya estaban corregidos (F2 «Estabilización»); se verificó en el código actual. D02, D03,
  D04 y D06 siguen abiertos (sección 6).
- **Entorno:** los `.env` del backend y del frontend apuntan a Supabase **local**
  (`127.0.0.1:54321`), no a la nube (lo contrario decía `ESTADO_ACTUAL.md`). No se escribió,
  migró ni consultó nada en la nube; no se hizo `db:reset` sobre la base de demostración; no se
  usaron datos reales; las claves no se imprimieron.

## 1. Línea base (antes de cambiar nada)

| Comprobación | Resultado |
|---|---|
| `npm run db:test:aislado` (migraciones desde cero, lint, pgTAP, concurrencia) | Lint limpio · **795 pgTAP** (32 archivos) · 4 scripts de concurrencia OK |
| Backend: `ruff check`, `ruff format --check`, `mypy app`, `pytest` | OK · OK · OK · **155 pytest** |
| Frontend: `lint`, `format:check`, `typecheck`, `test`, `build` | OK · OK · OK · **189 Vitest** · build (escáner en trozo aparte) |

Coinciden con lo declarado en F9. Todo pasó a la primera, así que cada corrección se
acompañó de una mutación controlada (sección 3).

## 2. Hallazgos confirmados y corregidos

Severidad: **alta** = integridad de datos o invariante de la Base; **media** = fallo funcional
reproducible; **baja** = robustez o coherencia.

| N.º | Sev. | Dónde | Requisito | Qué pasaba (reproducido) | Corrección | Regresión |
|---|---|---|---|---|---|---|
| A1 | **alta** | `api.cierre_mensual_ejecutar` y `app.periodo_abierto_o_error` (F9) | Invariante 11, ADR-08, RF-MES-02/03 | Una operación que cambia el mes **sin bloquear la fila del estudiante** (anular una justificación, deshacer un cierre diario, anular un ingreso, excepción de calendario u horario, importación) podía confirmarse entre la lectura de la matriz y la confirmación del cierre: el mes quedaba cerrado con una **instantánea que no reflejaba el cambio** (reproducido con dos sesiones: celda `J` en la versión vigente con estado vivo `F`). Las operaciones que sí bloquean al estudiante (ingreso manual, regularizar…) quedaban serializadas por casualidad (clave foránea de la instantánea) | Migración `20261029100000`: toda modificación de un mes toma un **bloqueo consultivo compartido** del mes (aula + mes) antes de comprobar que está abierto (en `periodo_abierto_o_error` y en los disparadores de calendario, horario y asignaciones); el cierre mensual toma el **mismo bloqueo en modo exclusivo** (ya lo tenía). El cierre espera a las modificaciones en curso; las que llegan después ven el mes cerrado | `supabase/tests/concurrencia/cierre_mensual.sh` (a): con la mutación que quita el bloqueo, **falla**; pgTAP 32 comprueba el bloqueo |
| A2 | **media** | `api.cierre_mensual_reabrir` (F9) | E-19, RF-ANO-01, §7.9 | Cerrar el año y reabrir un mes **a la vez** dejaba un año `CERRADO` con un mes abierto (reproducido con dos sesiones de administrador) | La reapertura bloquea la fila del año (`anio_o_error`, `FOR UPDATE`) igual que `api.anio_cerrar`: una de las dos operaciones ve a la otra y se rechaza | `cierre_mensual.sh` (b1 y b2, en ambos órdenes) |
| A3 | **media** | `app.recalcular_estado_diario` (F8) | Invariante 8, §7.5 | Recalcular un día con una regularización pero **sin asignación** (retiro retroactivo posterior) fallaba con `NOT NULL` en `estado_diario`: anular una justificación de ese estudiante respondía **error interno** (reproducido) | Sin asignación efectiva ni ingreso físico no se exige asistencia: el día queda sin estado (y queda en el historial). Un ingreso físico sí sostiene el estado, porque lleva su propia asignación | pgTAP 32 (casos 2–5) |
| A4 | **baja** | `api.anio_cerrar` (F9) | RF-EST-07 («`FIN_DE_AÑO`»), F4 «no incluido… `FIN_DE_AÑO` automático (C2)» | Cerrar el año no ponía la causa `FIN_DE_AÑO` a las asignaciones que llegaban abiertas hasta el fin del año (reproducido: causa `NULL` tras cerrar) | Al cerrar el año, las asignaciones sin causa que terminan en `fin` reciben `FIN_DE_AÑO`, quién y cuándo; la auditoría del cierre cuenta cuántas. La vigencia no cambia, así que ningún mes cerrado se ve afectado | pgTAP 32 (casos 10–16) |
| A5 | **baja** | `frontend/src/features/asistencia/useEscaneo.ts` (F7) | Invariante 12, RF-ASI-05 | Un error del cliente que no fuera `ErrorApi` (por ejemplo, una respuesta ilegible) se mostraba como **«Rechazado»** sin consultar la operación, aunque el servidor pudiera haber confirmado el ingreso. `useComando` y `useMarcacion` ya lo trataban como incierto | Solo un rechazo del servidor es definitivo; el resto consulta por `operation_id` y queda «Incierto» con reintento | Vitest `useEscaneo.test.ts` (prueba nueva); el flujo Playwright del escáner **falla** con la mutación «todo error es rechazo» |
| A6 | **baja** | `frontend/vite.config.ts` | — | Vitest recogía las pruebas de Playwright al agregarlas | Carpeta `e2e/` excluida de Vitest | `npm test` |

Precisiones registradas en la Base (v2.16, §20) y en el registro de F9. Ninguna regla de
negocio cambió.

### Lo que se revisó y está bien

Por capa, con atención a lo que pedía el encargo (invocación directa de RPC, cambio de
identificadores, ámbitos, periodos cerrados, idempotencia, fórmulas, archivos):

- **Seguridad base:** `anon` sin nada; `authenticated` solo con `EXECUTE` sobre `api`;
  todas las funciones `SECURITY DEFINER` con `search_path = ''`; RLS en todas las tablas; el
  actor siempre de `auth.uid()` (ADR-04); la clave secreta solo en el backend y solo para
  Auth; los límites de tamaño/paginación en SQL y en Pydantic; `extra="forbid"` en las
  entradas. Verificado por pgTAP 00 y por Playwright (401 sin token; 403 por rol).
- **Acceso:** invitación durable con reserva, huella y conciliación; autoasignación de roles
  bloqueada; último administrador con fila guardiana (concurrencia probada); inactividad en el
  servidor y compartida entre pestañas; el cierre de sesión marca la sesión y luego cierra
  Auth; recuperación con respuesta neutra. Los códigos de sesión terminada cierran la sesión
  local una sola vez.
- **Organización y estudiantes:** precedencia aula > grado > institución; validación de
  horarios con los límites exactos de §7.3; documentos como texto con cero inicial;
  `EXCLUDE` contra superposición y D/D-1; el docente no ve documentos ni otras aulas aunque
  cambie el `aula_id` (E-04, probado por pgTAP 16 y Playwright).
- **Importación y carnets:** vista previa sin escrituras; confirmación que vuelve a leer el
  PDF y aplica todo o nada; huella del PDF, nunca el archivo; token solo alfanumérico en
  mayúscula, solo su huella en la base, una credencial activa (E-08 concurrente); el PDF no se
  guarda y un reintento sin PDF responde `emision_sin_pdf`.
- **Asistencia y correcciones:** E-09 a E-14 y toda la tabla de §7.5 en pgTAP; hechos anulados
  ignorados en índice, cierre y relación; suspensión como `RECHAZADO` auditado; bloqueos
  siempre prevalecen; habilitaciones solo amplían la ventana en días lectivos.
- **Cierres y reportes:** mes cerrado protegido por `periodo_abierto_o_error` y disparadores
  (E-18, E-22); única excepción, la salida manual con motivo; definitivo desde la versión
  (E-21); estadísticas por conteos sumados, `J` fuera del denominador, cero días evaluables →
  nulo (E-20); el Excel escribe siempre texto (`data_type = "s"`), `Cache-Control: no-store`,
  una hoja por aula, A4 horizontal; pie «Generado el» en hora de Lima.
- **Transporte y frontend:** `operation_id` conservado en cada reintento; «incierto» nunca se
  convierte en éxito ni en fracaso sin consultar; diálogos bloqueados mientras se escribe;
  cancelación de consultas al cambiar de clave; liberación de la cámara al desmontar
  (`controls.stop()`), también si la promesa llega tarde.

## 3. Verificación

### Después de las correcciones

| Comprobación | Resultado |
|---|---|
| `npm run db:test:aislado` | Lint limpio · **811 pgTAP** (33 archivos; el 32 es nuevo, 16 casos) · **5 scripts de concurrencia** OK (nuevo `cierre_mensual.sh`) |
| Backend | ruff, formato, mypy, **155 pytest** (sin cambios en el backend) |
| Frontend | oxlint, Prettier, tipos, **190 Vitest** (una prueba nueva), build |
| Playwright (`docs/guias/pruebas-punta-a-punta.md`) | **14 flujos** sobre la pila efímera completa (Supabase + Auth + API + frontend compilado): acceso por rol, negación directa de la API, invitación con correo capturado y activación, alta e importación de estudiantes, carnets con PDF, escáner con fallos de red antes y después de confirmar, registro manual, cierre del día, relación diaria, justificación y anulación, cierre mensual, reporte definitivo/preliminar con Excel, reapertura solo del administrador |

### Mutaciones controladas (todas revertidas)

| Mutación | Detectada por |
|---|---|
| Quitar el bloqueo compartido del mes en `periodo_abierto_o_error` | `cierre_mensual.sh` a): «la instantánea no coincide con el estado vivo» |
| Versión anterior de `recalcular_estado_diario` | pgTAP 32: error interno al anular la justificación |
| En `useEscaneo`, tratar todo error como rechazo | Vitest (prueba nueva) y Playwright «escáner por lector…» |

### Instalación limpia y actualización

- **Limpia:** `db:test:aislado` aplica las 35 migraciones desde cero en cada ejecución.
- **Actualización desde el esquema anterior a F9 y a esta auditoría:** la migración nueva se
  aplicó sobre la base efímera que ya tenía las de F9 con `supabase migration up` antes de
  escribir las pruebas (así quedó validado el camino que seguirá la nube: `db push` de
  `20261028100000` a `20261029100000`). La migración solo reemplaza funciones y disparadores
  (`create or replace`) y no transforma datos; las causas `FIN_DE_AÑO` se ponen recién al cerrar
  un año.

### Limitaciones de lo verificado

- No se probó en la nube ni con el SMTP de Brevo (solo Mailpit local).
- Un token tecleado no acredita un lector USB real ni la cámara (pruebas de campo, §16).
- La carrera A1 se reprodujo con dos sesiones con esperas controladas (`pg_sleep`); el bloqueo
  compartido/exclusivo puede, en una coincidencia triple muy improbable (cierre mensual +
  cierre diario + ingreso manual de la misma aula y mes en el mismo segundo), terminar en un
  *deadlock* que PostgreSQL resuelve abortando una transacción: la interfaz lo muestra como
  «no se pudo completar» y el reintento con la misma clave es seguro. Se prefirió esto a una
  instantánea silenciosamente desactualizada.
- El trabajo de CI «punta-a-punta» se escribió pero no se ejecutó en GitHub (no hay push en
  esta sesión).

## 4. Cobertura de requisitos (implementados → código → pruebas → resultado)

| Área | Requisitos | Código | Pruebas | Estado |
|---|---|---|---|---|
| Acceso | RF-ACC-01 a 07 | migraciones 2019…1859 a 2019…230200; `access/*`; `auth/*` | pgTAP 04–08 + `ultimo_administrador.sh`; pytest access; Vitest acceso/auth; Playwright acceso, personal | ✅ |
| Organización | RF-ORG-01 a 05, 08 | 2020…; `school/*`; `organizacion/*` | pgTAP 09–13, 27; pytest school; Vitest organización | ✅ |
| Bloqueos y habilitaciones | RF-ORG-06, 07 | 2026…100200; `operational_rules/*` | pgTAP 24; pytest; Vitest BloqueosPage | ✅ |
| Estudiantes | RF-EST-01 a 08 | 2021…; 2023…; 2027…100000; `students/*`; `estudiantes/*` | pgTAP 14–16, 18, 26 + `estudiantes.sh`; pytest; Vitest; Playwright estudiantes | ✅ (A4 completa la causa `FIN_DE_AÑO`) |
| Estudiantes | RF-EST-09, 10 | — | — | ⬜ F9b (no se desarrolló, por encargo) |
| Importación | RF-IMP-01 a 08, 11 | 2022…; `imports/*` | pgTAP 17; pytest lector y router (PDF sintéticos); Vitest; Playwright | ✅ |
| Importación | RF-IMP-09 | — | — | ⬜ C2 pendiente (compensar un lote) |
| Carnets | RF-QR-01 a 05 | 2024…; `credentials/*`; `carnets/*` | pgTAP 19 + `credenciales.sh`; pytest PDF; Vitest; Playwright carnets | ✅ (impresión y lectura física: campo) |
| Asistencia C1 | RF-ASI-01 a 12, 15 | 2025…; `attendance/*`; `asistencia/*` | pgTAP 20–21 + `asistencia.sh`; pytest; Vitest; Playwright asistencia | ✅ (A5 en el escáner) |
| Correcciones | RF-JUS-01 a 03, RF-COR-01 a 04, RF-SUS-01 a 04, RF-REV-01, RF-ASI-13 | 2026…; `corrections/*`; `correcciones/*` | pgTAP 22–25; pytest; Vitest; Playwright correcciones | ✅ (A3 en el recálculo) |
| Cierre mensual y año | RF-MES-01 a 05, RF-ANO-01 | 2028…100000/100100; `monthly/*`; `mensual/*` | pgTAP 28–29, 32 + `cierre_mensual.sh`; pytest; Vitest; Playwright mensual | ✅ (A1, A2) |
| Reportes | RF-REP-01 a 08, RF-AUD-01 | 2028…100200/100300; `reports/*`; `reportes/*` | pgTAP 30–31; pytest Excel (reabierto con openpyxl); Vitest; Playwright | ✅ |
| Escenarios de la Base | E-01 a E-14, E-16 a E-24 | — | pgTAP y concurrencia (E-02, E-08, E-10, E-13, E-18, E-19 ahora también bajo concurrencia) | ✅ |
| Escenarios de campo | E-07 (nóminas reales), E-15 (lector USB), RNF-06/07/13 | — | — | ⬜ usuaria / colegio |

## 5. Riesgos y decisiones pendientes (no son bugs)

- **Decisiones de la usuaria:** N-15 (logo), N-21 (silueta por sexo), límites de F4 (anular
  una asignación por error; término con asignaciones futuras). No se resolvieron.
- **Validaciones institucionales:** Excel impreso en A4 con el monitor y el auxiliar
  (§6.10.1); hoja de carnets impresa y leída; pruebas de campo del Corte 1; respaldo
  operativo del CIST (§12.3). No se hicieron.
- **Año en `PREPARACION` que abarque hoy:** §7.9 dice que no admite marcación, pero las RPC
  solo rechazan el año `CERRADO`. En la práctica no ocurre (los años no se solapan y el activo
  cubre el curso); se deja anotado por si algún día un año se crea cubriendo la fecha actual
  sin activarlo.
- **Cierre mensual de aulas sin estudiantes:** con alcance «secundaria» se cierran también las
  aulas vacías (instantánea vacía y aviso al administrador). No contradice la Base; es ruido
  menor.
- **Deadlock improbable** descrito en la sección 3.
- **Playwright en la nube:** la pila efímera no reproduce Render ni Cloudflare (proxy de
  mismo origen, HTTPS, CSP): sigue siendo D03.

## 6. Pendientes técnicos de la auditoría anterior (evaluados)

| ID | Qué | Impacto hoy | Recomendación |
|---|---|---|---|
| D02 | Sobre de respuesta uniforme (`operation_id`, `result`, fecha escolar) y `contracts/openapi.json` comparado en CI | Bajo: los comandos ya devuelven `resultado`, `fecha` y advertencias donde importa (asistencia); el frontend está tipado contra cada contrato y Playwright cubre los flujos reales | Exportar `openapi.json` en CI como comprobación de cambios de contrato cuando se abra el primer PR a `main`; no rehacer los sobres existentes |
| D03 | Flujo `implicit` con sesión en el fragmento de la URL; CSP y proxy de mismo origen en el hosting | Medio antes de publicar con datos reales (§11.2 «sin tokens en URL»); el fragmento no viaja al servidor, pero queda en el historial del navegador | Pasar a PKCE (`flowType: 'pkce'`) cuando se configure el hosting, junto con la CSP: es un cambio de despliegue, no de reglas |
| D04 | Logs JSON con `request_id` (RNF-16) | Bajo (los errores ya llevan `request_id` en la respuesta y en la auditoría) | Formato JSON en `logging.basicConfig` al desplegar en Render |
| D06 | React Hook Form + Zod | Ninguno funcional: los formularios validan a mano y el servidor es la autoridad | Decisión de pila: registrar en la Base si se mantiene la validación manual (propuesta) |

## 7. Pasos manuales, migraciones nuevas y despliegue

1. `git push -u origin fase-09/auditoria-integral` (sobre `fase-09/cierre-mensual`, que
   también está sin subir).
2. Nube, en orden: `supabase db push` con `20261028100000` a `20261028100300` (F9) y
   **`20261029100000`** (esta auditoría); sin `config push`. Backend con `uv sync`
   (`openpyxl`) y redespliegue; frontend redesplegado.
3. CI: el trabajo nuevo «punta-a-punta» instala Chromium, levanta la pila efímera y corre
   Playwright; verificar su primera ejecución en GitHub.
4. Para repetir en local: `docs/guias/pruebas-punta-a-punta.md`.

## 8. Estado real de preparación

- **Corte 1 (piloto mínimo):** software completo y estabilizado; **faltan** las pruebas de
  campo (cámara, lector USB E-15, 3–5 puestos, wifi), el respaldo operativo del CIST y el
  despliegue seguro (D03).
- **Corte 2 (núcleo E1):** software completo salvo **RF-EST-09/10** (F9b) y **RF-IMP-09**
  (compensar un lote, C2 según la Base); Playwright ya configurado; **falta** validar el Excel
  impreso con el monitor y el auxiliar.
