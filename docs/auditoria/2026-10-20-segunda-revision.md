# Segunda revisión de la auditoría y correcciones — 20 de octubre de 2026

- **Alcance:** contrastar el [informe de la auditoría integral](2026-10-20-auditoria-integral.md)
  (rama `fase-09/auditoria-integral`, `15aa492`) con el código, las pruebas y la Base, y
  corregir lo encontrado. Fuente de verdad: Base Maestra v2.16 → **v2.17** (N-33 a N-35).
- **Rama:** `fase-09/correcciones-revision`, creada desde `fase-09/auditoria-integral`.
- **Entorno:** solo pilas efímeras locales con datos ficticios (base de pruebas 54342 y pila
  de punta a punta 5436x). No se tocó la nube, la base de demostración (54322) ni los
  procesos de la usuaria; no se leyeron los `.env`.

## 1. Qué se confirmó del informe anterior

A1 (bloqueo compartido/exclusivo del mes), A2 (reabrir un mes bloquea el año), A4
(`FIN_DE_AÑO`), A5 (escáner incierto), A6 (Vitest), privilegios y auditoría de
`20261029100000`. A3 quedó **parcial** (ver P3). La afirmación «batería SQL completa en
verde» valía para `f234c73`, no para `15aa492` (ver P1).

## 2. Hallazgos nuevos y corrección

| N.º | Prioridad | Qué pasaba (reproducido) | Requisito | Corrección | Regresión |
|---|---|---|---|---|---|
| P1 | Alta | `supabase test db` ejecutaba como pgTAP la semilla de Playwright (`supabase/tests/e2e_semilla.sql`): `Result: FAIL`, la batería se detenía antes de la concurrencia, en local y en la CI | RNF-14 | Las piezas de punta a punta pasan a `supabase/e2e/` | `npm run db:test:aislado` completo en verde |
| P2 | Media | Un año `PREPARACION` que abarcaba hoy aceptaba el QR (`CONFIRMADO`); activar el año siguiente antes de tiempo dejaba `EN_CIERRE` un año en curso, que aceptaba el ingreso manual del día | §7.9, RF-ANO-01, **N-34** | `PREPARACION` no admite asistencia, correcciones, justificaciones ni cierres; `EN_CIERRE`/`REABIERTO` solo fechas pasadas; `anio_activar` se permite desde el día siguiente al fin del año activo | pgTAP 33 (sin la migración fallan 9 casos) |
| P3 | Media | Un retiro retroactivo dejaba F en días sin asignación: las estadísticas contaban 7 F y el reporte mostraba «Retirado» (3 F reales) | Invariante 8, RF-REP-05 | Disparador que recalcula los días que una asignación deja de cubrir; la migración corrige las filas existentes (auditado como `SISTEMA`) | pgTAP 33 (sin el disparador fallan 4 casos); actualización F8b → F9 → corrección con 8 filas inconsistentes reparadas |
| P4 | Baja-media | Cierre mensual (aulas por grado y sección) y excepción de calendario (aulas por id) a la vez: *deadlock* con **dos** operaciones (3 de 15 intentos), no «coincidencia triple» | ADR-08, RNF-01 | Un solo orden de bloqueo: grado, sección e id (cierre mensual, calendario, cambio de aula) | `concurrencia/orden_bloqueos_mes.sh`, determinista: con el código anterior da *deadlock* |
| P5 | Baja | `frontend/e2e/resultados/.last-run.json` versionado (de una corrida fallida) | — | Eliminado e ignorado | — |
| P6 | Baja | Los scripts de concurrencia apuntaban por defecto a la base de demostración (54322) | AGENTS §3 | Exigen `DB_URL`; sin ella se omiten (código 2) | — |

Migración nueva: **`20261030100000_anio_activo_recalculo_y_orden_de_bloqueos.sql`** (la
`20261029100000` ya estaba subida y no se edita).

## 3. Pruebas fortalecidas

- `cierre_mensual.sh`: también el orden «la modificación empieza primero» (a1). Sin el
  bloqueo compartido fallan a1 y a2.
- Playwright, escáner: la respuesta perdida **después** de confirmar un ingreso **nuevo**;
  exige un solo envío, la consulta con la misma clave y «ya estaba registrado» al releer. Con
  la mutación «reenviar con otra clave» falla.
- Playwright, mes cerrado (E-22): pulsa «Puntual» y exige el rechazo y la F intacta (antes
  no comprobaba nada; la interfaz **no** oculta el botón, el servidor rechaza).
- Playwright, acceso: un usuario de Auth sin cuenta recibe 401/403.
- La semilla de punta a punta usa el año del 1-ene al 31-dic.

## 4. Verificación final (sobre el código de `41b7592`)

| Comprobación | Resultado |
|---|---|
| `npm run db:test:aislado` | Lint limpio · **831 pgTAP** (34 archivos) · **6 scripts de concurrencia** OK |
| Backend | ruff, formato, mypy · **155 pytest** |
| Frontend | oxlint, Prettier, tipos · **190 Vitest** · build |
| Playwright (`DETENER=1 bash supabase/e2e/entorno_e2e.sh`) | **14/14** |
| Actualización como la nube | Base efímera en `20261027100100` (F8b) con datos ficticios → `migration up` de F9, `20261029100000` y `20261030100000`: OK, lint limpio, cierre y reporte funcionan |

Mutaciones (todas revertidas): sin la migración nueva, sin el disparador, orden por id en
el calendario, sin bloqueo compartido del mes, sin bloqueo del año al reabrir, y el escáner
que reenvía. Una de ellas (el escáner) se aplicó por error en el árbol de trabajo en lugar
de en la copia (faltaba `rsync`); se revirtió en el acto con `git checkout` y nunca se
confirmó.

## 5. Lo que sigue pendiente

- **Antes de publicar con datos reales:** D03 (PKCE, CSP, proxy), D02 (contrato
  `openapi.json` en la CI y sobre de respuesta, N-35), D04 (logs JSON), pruebas de campo y
  respaldo con el CIST.
- **Para declarar el Corte 2:** F9b (RF-EST-09/10 y RF-IMP-09) y validar el Excel impreso.
- **Decisión de la usuaria:** aprobar [ADR-13](../adr/ADR-13-validacion-de-formularios.md) (D06).
- **Riesgos menores sin corregir:** una justificación de varias fechas de un estudiante que
  cambió de aula dentro del mes toma los bloqueos por fecha, no por aula (sin *deadlock*
  reproducido); el cierre mensual calcula su clave de bloqueo aparte de
  `app.clave_bloqueo_mes` (la prueba de concurrencia detectaría una diferencia); el registro
  manual no oculta los botones en un mes cerrado (el servidor rechaza).
