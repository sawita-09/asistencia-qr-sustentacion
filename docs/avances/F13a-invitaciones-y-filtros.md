# F13a — Invitaciones y filtros del personal

- **Fecha:** 2026-10-24
- **Rama:** `fase-13a/personal` (desde `main` en `7968d56`, con F11f fusionada)
- **Objetivo:** U1 y U3 de la [revisión de la usuaria](../auditoria/2026-10-revision-usuaria.md):
  poder corregir una invitación enviada al correo equivocado o vencida, y distinguir al personal
  por rol. Reglas: **N-171 a N-174** (Base v2.38). La Base agrega al plan **F13** (mejoras de su
  revisión, antes que F12) y **F14** (IA, si se aprueba).

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-171 (cancelar), N-172 (reenviar), N-173 (enlaces de 24 horas), N-174 (filtros por rol); filas F13 y F14 del plan |
| B1 · Comprobación | En la pila local: Auth **reenvía** la invitación a un usuario sin confirmar (mismo id, segundo correo) y responde `email_exists` si ya confirmó; borrar el usuario de Auth desde SQL funciona |
| B2 · Base de datos (`20261113100000`) | `api.personal_invitacion_cancelar`: con motivo, solo si la cuenta no se activó; en una transacción borra asignaciones docentes, destinos de incidencias, roles, la cuenta y su usuario de Auth. `api.personal_invitacion_reenviar`: audita, un minuto entre reenvíos, idempotente. `api.personal_listar` con `p_rol` y conteos por rol |
| B3 · API | `POST /personal/{id}/invitacion/reenviar` (la base registra y luego Auth envía), `POST /personal/{id}/invitacion/cancelar` y `GET /personal?rol=` |
| B4 · Interfaz | En las filas con «Invitación pendiente»: **Reenviar** (descansa un minuto) y **Cancelar invitación** (con motivo). Filtros Todos, Docentes, Auxiliares y Administradores con su conteo, en la dirección; las cajas de Inicio abren la lista filtrada. Un color propio por rol |
| B5 · Configuración | Enlaces de 24 horas en `config.toml` y en las guías para el panel de la nube |
| B6 · Playwright | `e2e/personal-invitaciones.spec.ts`: invitar mal, reenviar, cancelar y volver a invitar; filtros desde Inicio |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint sin avisos; **59 archivos, 1569 pgTAP** (nueva: 58 con 23; 06 ajustada a la firma nueva); concurrencia **11/11** (nueva: `invitaciones.sh`) |
| Backend | ruff, mypy, **229 pytest** (+7) |
| Frontend | oxlint, Prettier, tipos, **311 Vitest** (+4), build |
| Edge Function | sin cambios |
| Playwright | **41/41** con pila recién creada, y la integración del despacho |
| Pruebas rojas | Las de B2 y B3 fallaron antes de cada implementación |
| Mutaciones | SQL: sin comprobar que la cuenta esté pendiente, sin la espera de un minuto, sin el filtro por rol, sin borrar el usuario de Auth. Backend: sin enviar el correo. Frontend: sin rol en la consulta, acciones siempre visibles, sin descanso. Playwright: sin permiso para cancelar. Todas detectadas |

## Hallazgos

- **La prueba de concurrencia encontró un fallo en la primera versión.** La comprobación «¿ya
  activó su cuenta?» bloqueaba la fila del usuario solo si ya estaba confirmada. Una
  activación en curso, todavía sin confirmar, no se bloqueaba, así que cancelar en ese
  instante borraba una cuenta recién activada. Ahora se bloquea la fila y después se revisa;
  los dos órdenes quedan coherentes.
- La auditoría no admite cambios: para probar «pasado el minuto», la prueba desactiva ese
  disparador solo dentro de su transacción.

## Despliegue

Trae **1 migración** (`20261113100000`). Orden: respaldo, `db push --dry-run` (solo esa),
`db push` y **fusionar**. En el panel de Supabase: *Authentication → Email → Email OTP
Expiration* = **86400** (N-173). Al publicarse, el administrador ve los filtros por rol y, en
las invitaciones pendientes, «Reenviar» y «Cancelar invitación».

## Límites

- No se edita el correo de una invitación: se cancela y se invita de nuevo (N-172).
- El reenvío invalida el enlace anterior (Auth genera uno nuevo).

## Siguiente fase

**F13b — ficha del personal, auditoría legible y asignaciones** (U2, U4, U5 a y b).
