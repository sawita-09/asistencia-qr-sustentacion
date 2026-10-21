# F2 — Acceso

- **Fecha:** 2026-10-19
- **Rama:** `fase-02/acceso` (parte de `fase-01/nucleo-datos`)
- **Objetivo (Base Maestra §15):** cuentas, roles, invitación, inicio de sesión, inactividad, cambio de operador y regla del último administrador, con la matriz de acceso probada.
- **Ajuste de alcance:** las asignaciones docentes pasan a F3, porque dependen de las aulas.

## Qué se hizo

### Base de datos

| Commit | Contenido |
|---|---|
| `feat(db): agregar cuentas del sistema y roles…` | `app.cuenta` (1:1 con `auth.users`, PERSONAL/FAMILIA, se desactiva y nunca se borra), `app.cuenta_rol` con historial, `app.cuenta_actual()` |
| `feat(db): controlar sesiones e inactividad…` | `app.sesion_actividad` (1 h sin actividad humana → 401), corte inmediato si Auth borra la sesión, `app.exigir_personal()`, RPC de sesión |
| `feat(db): administrar el personal…` | Invitación en dos pasos, listado, estado, roles y datos (auditados e idempotentes), regla del último administrador con fila guardiana, `app.crear_primer_administrador()` |
| `test(db): probar la regla del último administrador…` | Prueba de concurrencia real con dos sesiones, también en la CI |
| `feat(db): consultar el resultado de una operación propia` | `api.operacion_resultado` para resultados inciertos |

### Backend

| Commit | Contenido |
|---|---|
| `feat(backend): exponer sesión y administración del personal` | Cliente Supabase con el JWT del usuario, formato único de errores, rutas `/sesion/*`, `/personal*` y `/operaciones/{id}`. Invitación idempotente con compensación en Auth |

### Frontend y Auth

| Commit | Contenido |
|---|---|
| `feat(auth): correos en español…` | Plantillas de invitación y recuperación, URL de retorno |
| `feat(frontend): agregar acceso, sesión y estructura autenticada` | Ingresar, activar, recuperar, restablecer, estructura con menú por rol, inicio, control de actividad humana |
| `feat(frontend): aplicar el diseño de ingreso aprobado` | Maqueta de Figma: foto de fondo, tarjeta con franjas roja y amarilla, campos con icono, mostrar contraseña |
| `feat(frontend): aclarar el cambio de operador…` | Aviso «la siguiente persona puede ingresar con su propia cuenta» |
| `fix(frontend): validar el formato del correo…` | Hallazgo de la usuaria: «akjkdsd» se aceptaba como correo |
| `feat(frontend): agregar comandos idempotentes, consultas y diálogo` | `useComando`, `useConsulta`, `Dialogo`, `AreaTexto`, `Insignia` |
| `feat(frontend): administrar el personal` | Pantalla Personal (solo ADMIN) |

### Documentación

- `docs/operacion/primer-administrador.md`
- `docs/avances/README.md` (tablero de fases)

## Verificación

| Verificación | Resultado |
|---|---|
| `supabase db reset` + `db lint` | Sin errores ni advertencias |
| pgTAP | **116 pruebas** aprobadas (8 archivos) |
| Concurrencia del último administrador | Aprobada. **Falla al quitar el bloqueo** (quedaban cero administradores): la prueba sí detecta el error |
| Backend: ruff, mypy estricto, pytest | **33 pruebas** aprobadas |
| Frontend: oxlint, Prettier, TypeScript, Vitest, build | **50 pruebas** aprobadas |
| De punta a punta contra Supabase local | Instalación del primer administrador, ingreso, invitación con correo en español (Mailpit), activación, reintento sin duplicar, correo repetido (409), autodesactivación (403), auxiliar sin permiso de personal (403), cierre de sesión que invalida el token, recuperación con respuesta neutra |
| Navegador real | Probado por la usuaria: ingreso, recuperación y Personal |

## Hallazgos y correcciones

1. `[auth.email] enable_signup = false` (de la F0) desactivaba el inicio de sesión por correo. Se detectó en la prueba de punta a punta de la F1.
2. **La primera prueba de concurrencia no probaba nada.** Al investigarlo apareció una **inversión en el orden de bloqueos** (desactivar una cuenta también bloqueaba sus sesiones) que podía causar un bloqueo mutuo (*deadlock*). Se quitó el cierre de sesiones al desactivar; `app.cuenta_actual()` ya rechaza la cuenta inactiva.
3. Funciones de normalización declaradas `IMMUTABLE` que pueden lanzar errores. Corregido antes del commit.
4. Vite escuchaba en `localhost` (IPv6) y los enlaces de Supabase apuntan a `127.0.0.1`. Se fijó la dirección.
5. Hallazgo de la usuaria: el formulario aceptaba correos sin `@`.

## Estabilización tras la auditoría (19-10-2026)

Una auditoría integral de F0–F2 (fuera del repositorio) señaló defectos en el acceso.
Se contrastaron con el código y la Base, y se corrigieron todos los de la lista de
«antes de dar por estabilizada F2». Las migraciones ya aplicadas no se tocaron: los
cambios SQL van en **tres migraciones nuevas** (`20261019230000` a `20261019230200`).

| Hallazgo | Corrección | Regresión |
|---|---|---|
| H01/H02 — la invitación aceptaba un reintento con otro contenido y no tenía estado entre Auth y SQL | `app.invitacion_personal` + `api.personal_invitacion_reservar` (reserva con huella, 409 ante otro contenido, conciliación de un usuario de Auth creado por un intento previo) y `api.personal_registrar(operation_id, usuario_id)` con los datos guardados. El backend solo llama a Auth si la reserva no trae usuario y solo compensa el usuario creado en la misma petición | pgTAP 08 (25), pytest |
| H03 — autoasignación de roles | `autoasignacion_no_permitida` (403) sobre la cuenta propia; la interfaz bloquea los roles no poseídos | pgTAP 06, Vitest |
| H04 — «no se guardó» sin pruebas | `useComando` conserva **incierto** cuando no hay resultado confirmado y reutiliza el `operation_id`; ignora envíos simultáneos | Vitest |
| H05 — recuperación ocultaba fallos técnicos | Red/5xx → indisponibilidad; 429 → límite; el resto, respuesta neutra | Vitest |
| H06 — inactividad por pestaña | Última actividad compartida por `localStorage`; el reloj parte de `sesion_vence_en`; revisión al volver a la pestaña | Vitest |
| H07 — diálogos que se cerraban durante la escritura | `Dialogo` bloquea X, Esc y cierre forzado; el comando vive en el contenedor | Vitest |
| H08 — `reloj_escolar` sin autorización | Pasa por `app.exigir_personal` | pgTAP 01 |
| D01 — corregir datos sin motivo | `p_motivo` obligatorio en SQL, API y formulario | pgTAP 06, pytest, Vitest |
| D05 — guía de migraciones con función inexistente | Plantilla corregida (`app.exigir_personal`, sin STABLE, `service_role` en REVOKE) | — |
| D07 — batería SQL dependiente de una base vacía | `npm run db:test:aislado` (pila efímera); la concurrencia omitida sale con código 2 | — |

**Verificación (base efímera y dobles):** lint SQL limpio; **136 pgTAP** en 9 archivos;
concurrencia OK; ruff, formato, mypy y **37 pytest**; oxlint, Prettier, tipos,
**68 Vitest** y build. Cuatro mutaciones deliberadas (autoasignación, huella, conciliación
y reloj) hicieron fallar las pruebas correspondientes. Prueba de punta a punta contra
Supabase local: invitación real, reintento idéntico, conflicto 409, correo en uso,
autoasignación 403 y motivo 422.

**Queda pendiente de la auditoría (no bloquea F3):** D02 (sobre de respuesta y
`contracts/openapi.json` en CI), D03 (flujo `implicit`/CSP antes de publicar), D04 (logs
JSON con `request_id`), D06 (decidir React Hook Form + Zod).

**Para la nube:** aplicar las tres migraciones nuevas con `supabase db push` (sin
`config push`) antes de desplegar el backend actualizado, que ya usa las funciones nuevas.

## Pendiente para el despliegue (siguiente paso)

- Crear el proyecto Supabase en la nube y configurarlo según `docs/operacion/supabase-nube.md`.
- Probar una invitación real con el SMTP de Brevo.
- Foto de fondo del ingreso: `frontend/public/images/fondo-acceso.jpg`, con la autorización correspondiente si aparecen menores reconocibles.

## Siguiente fase

**F3 — Organización escolar:** años escolares (preparación y activo), aulas, calendario (patrón semanal y excepciones), horario versionado con excepciones, información institucional editable por el administrador y asignaciones docentes (CURSO/TUTORIA).
