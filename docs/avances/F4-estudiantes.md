# F4 — Estudiantes

- **Fecha:** 2026-10-19
- **Rama:** `fase-04/estudiantes` (parte de `fase-03/organizacion-escolar` en `17b1c51`, que incluye la corrección de la invitación)
- **Objetivo (Base Maestra §15):** ID de estudiante, documentos, registro individual, asignaciones por fecha, traslados, retiros y búsqueda. Cierre: **pruebas de superposición y de D/D-1** (E-05) y documentos (E-06).

## Antes de F4: fallo al invitar personal (corregido en `fase-03`)

**Síntoma:** al invitar desde Personal aparecía «No se pudo confirmar si se guardó…».

**Diagnóstico (con evidencia):**

1. La hipótesis inicial, que faltaban migraciones en la nube, **no se cumplía**: `supabase migration list --linked` mostró las 16 migraciones aplicadas.
2. Las consultas de solo lectura a la nube (solo conteos y estados) mostraron 2 invitaciones `RESERVADA` sin usuario de Auth y ningún usuario invitado. El paso 1 (reserva) funcionaba y el paso 2 (Auth) fallaba.
3. Línea del log del backend: `POST /auth/v1/invite → 401`, `codigo=no_authorization`.
4. En `backend/.env`, `SUPABASE_SECRET_KEY` contenía **la misma clave publicable** que `SUPABASE_PUBLISHABLE_KEY` (se comprobó el tipo y la igualdad sin imprimir los valores). Las RPC funcionan con el JWT del usuario y la clave publicable. La invitación necesita la clave secreta.
5. El adaptador convertía todo rechazo de Auth en 502 y el frontend trata todo ≥500 como incierto. De ahí el mensaje sobre la conexión.

**Corrección** (commits `33ad577` y `17b1c51`):

- El backend detecta una clave secreta vacía, publicable o igual a la publicable **antes de reservar** y lo avisa al arrancar: responde `503 configuracion_incompleta`.
- Un 401/403 de Auth también da `configuracion_incompleta`. Un límite de envíos da `429 limite_de_correos`. Otro 4xx da `502 invitacion_rechazada`. Auth crea el usuario y envía el correo en una sola transacción, así que no se creó nada.
- Un 5xx de Auth sigue siendo incierto.
- El frontend trata esos dos códigos como rechazo definitivo. En un 5xx incierto muestra el mensaje del servidor y el código de seguimiento, sin culpar a la conexión.

**Paso de la usuaria:** poner en `backend/.env` la clave **secreta** (`sb_secret_…`, panel de Supabase → Project Settings → API Keys) y reiniciar el backend. Las 2 reservas huérfanas no tienen usuario de Auth ni cuenta: una invitación nueva no duplica nada.

## Qué se hizo

### Base de datos (3 migraciones, `20261021100000` a `20261021100200`)

| Commit | Contenido |
|---|---|
| `feat(db): estudiantes, documentos con historial y asignaciones sin superposición` | `app.estudiante`: UUID e ID `EST-000001` de una secuencia global que no se reutiliza; un disparador impide cambiar la identidad. `app.documento_estudiante`: un vigente por tipo; (tipo, número) único entre vigentes; anulado = error corregido. `app.causa_termino`. `app.asignacion_estudiante`: `[inicio, fin+1)` dentro del año (disparador + FK compuesta aula-año) y `EXCLUDE` contra superposición. `app.caso_revision` mínimo y `app.revisar_incorporacion` (N-16). Inhabilitar un aula exige resolver sus estudiantes. Corregir fechas del año mueve las asignaciones abiertas |
| `feat(db): registrar estudiantes, cambiar de aula en D y terminar asignaciones` | `estudiante_registrar`, `_incorporar`, `_cambiar_aula`, `_terminar_asignacion`, `_corregir_datos`, `_documento_agregar`, `_documento_corregir`: ADMIN y AUXILIAR (FALLECIMIENTO solo ADMIN), idempotentes, auditados con valores anterior y nuevo, motivo en toda modificación |
| `feat(db): búsqueda paginada de estudiantes y ficha según el rol` | `estudiantes_buscar` (palabras, sin tildes, por nombre, ID, documento y aula; orden estable; conteo real; máximo 100), `estudiante_obtener`, `causas_termino_listar`. El docente: solo hoy, solo sus aulas, sin documento ni nacimiento; fuera de ámbito, 404 |
| `test(db): concurrencia…` | `supabase/tests/concurrencia/estudiantes.sh`: mismo DNI en paralelo y dos cambios de aula simultáneos |

### Backend

`app/modules/students`: `/estudiantes` (GET búsqueda, POST registro), `/estudiantes/{id}` (ficha), `/datos`, `/documentos`, `/estudiantes/documentos/{id}/correccion`, `/asignaciones` (incorporar), `/cambio-aula`, `/termino` y `/causas-termino`. Solo validan la forma y reenvían a la RPC con el JWT.

### Frontend

`features/estudiantes/`:

- **Estudiantes:** búsqueda, año, aula y «aula a la fecha», con paginación.
- **Registro individual:** fecha efectiva propuesta y editable; muestra el ID asignado y las advertencias.
- **Ficha:** datos, documentos con historial y aulas con historial. Acciones: corregir datos, agregar o corregir documento, cambiar de aula, traslado o retiro, incorporar.
- Menú «Estudiantes» para ADMIN, AUXILIAR y DOCENTE. El docente ve la lista y una ficha resumida.

## Verificación

| Verificación | Resultado |
|---|---|
| Batería SQL en base efímera (`npm run db:test:aislado`) | Migraciones desde cero, `db lint` sin advertencias, **375 pgTAP** (17 archivos; F4 aporta 14: 37, 15: 53, 16: 30), concurrencia OK (último administrador y estudiantes) |
| Pruebas que detectan fallos | Sin `EXCLUDE` y con otra prioridad de documento: fallan 2 casos del archivo 14. Docente con datos sensibles: 6 casos del 16. Auxiliar con FALLECIMIENTO y hueco en D-1: 4 casos del 15. Todo revertido |
| Backend | ruff, formato, mypy estricto, **79 pytest** (mutación en el router detectada) |
| Frontend | oxlint, Prettier, TypeScript, **94 Vitest** (2 mutaciones de rol detectadas), build (bundle 594 kB; advertencia de tamaño ya existente) |
| Punta a punta contra Supabase **local** (backend en 8010 con claves locales) | Registro `EST-…` con DNI con cero inicial, reintento idempotente, duplicado 409, homónimo advertido, cambio el mismo día 409, D/D-1 (1.º A hasta 03/05, 1.º B desde 04/05), retiro (último día 31/05), búsquedas, ficha, 401 sin token |

**Escenarios de la Base:** E-05 (superposición rechazada; D/D-1), E-06 (cero inicial; duplicado rechazado), E-04 en la parte de estudiantes (docente sin documentos y sin otras aulas), invariantes 1, 2, 4 y 10.

## RF-EST-08 y casos en revisión

La Base pedía un caso en revisión en C1 con la bandeja en C2. La usuaria decidió **N-16**: el caso se abre solo si el aula tiene registros o cierres en el periodo retroactivo. La comprobación vive en `app.aula_tiene_registros_entre`, que en F4 siempre responde «no» porque aún no hay asistencia. **F7 debe ampliarla** con hechos y cierres diarios. La ruta completa ya está probada con la función simulada en pgTAP.

## Hallazgos y límites

1. **Ampliación de F3:** antes, corregir las fechas de un año no validaba las asignaciones docentes. Ahora se rechaza dejar asignaciones fuera y las abiertas siguen al nuevo fin.
2. Los comandos de estudiantes bloquean el **año** (`anio_o_error … for update`), así que los registros del mismo año se serializan. El índice único y el `EXCLUDE` quedan como respaldo. El script de concurrencia no tiene una mutación propia porque habría que quitar varias capas a la vez.
3. `11_horarios_versionados` falla si se repite **sin** reiniciar la base: la secuencia de versiones no vuelve atrás con `rollback`. `db:test:aislado` siempre reinicia, así que no afecta a la batería.
4. **No incluido en F4 (por plan):** importación PDF (F5), carnets (F6), asistencia (F7), bandeja de casos (F8), meses cerrados en asignaciones (E-18, F9), estudiantes sin asignación (RF-EST-10, C2) y `FIN_DE_AÑO` automático (C2).
5. **Límites conocidos:** no hay forma de anular una asignación registrada por error (un cambio el mismo día se rechaza, como manda RF-EST-06). Un término desde D no toca las asignaciones posteriores ya programadas. Ambos quedan para decidir si aparecen en uso.

## Para la usuaria

- Corregir `SUPABASE_SECRET_KEY` en `backend/.env` y reiniciar el backend; después probar una invitación.
- Subir `fase-03/organizacion-escolar` (2 commits nuevos) y `fase-04/estudiantes`.
- Nube: `supabase db push` con las **3 migraciones de F4** antes de desplegar el backend nuevo.
- Probar en el navegador: registrar, buscar, cambiar de aula, retirar, corregir documento; entrar como docente con asignación.

## Siguiente fase

**F5 — Importación PDF:** lector por caracteres con decodificación por fuente, vista previa, conteo contra el Resumen y confirmación (usa `estudiante_registrar`/asignaciones con origen `IMPORTACION`; Base §6.4).
