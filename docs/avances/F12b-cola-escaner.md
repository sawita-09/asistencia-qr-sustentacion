# F12b-1 — Escáner sin conexión: cola local con la hora del dispositivo

- **Fecha:** 2026-10-30
- **Rama:** `fase-12b/cola-escaner` (desde `main` en `50cfd14`, con F12a fusionada)
- **Objetivo:** RF-OFF-01 (E4), primera parte: que la puerta siga registrando cuando se cae la
  red, sin falsear la asistencia. Reglas: **N-194 a N-197** y **ADR-15** (Base v2.46). El
  arranque de la aplicación sin red (service worker con caché) queda para **F12b-2**.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | v2.46: N-194 (solo el escáner), N-195 (cola local por cuenta), N-196 (hora del dispositivo acotada y marcada), N-197 (vencimiento al cambiar el día); ADR-15; RF-OFF-01 precisado; F12b dividida en F12b-1 y F12b-2 |
| B1 · Base de datos (`20261121100000`) | `hecho_asistencia.diferido` y `hora_dispositivo` (solo QR, con restricción de coherencia). `app.momento_lectura`: hora del dispositivo creíble si es del mismo día escolar y no más de 2 minutos en el futuro (nunca posterior a la del servidor); si no, `hora_no_creible` (422). `api.asistencia_ingreso_qr` y `api.asistencia_salida_qr` con `p_hora_dispositivo` al final (por defecto null; se borran las firmas anteriores): ventana, clasificación, versión del horario y habilitación se evalúan cuando se leyó; bloqueos, suspensiones, duplicados y asignación, en el servidor; el ingreso rechaza además una hora antes de la apertura. La hora **no** forma parte del contenido de la operación: un reintento con otra hora, o sin ella, devuelve lo ya registrado. `app.registrar_salida`, la relación diaria y el resumen del hecho informan `diferido` |
| B2 · API | `hora_dispositivo` opcional (con zona horaria) en las entradas del ingreso y la salida por QR; solo viaja a la RPC cuando viene |
| B3 · Interfaz | `colaEscaner.ts` (cola por cuenta en `localStorage`, en orden, sin repetir carnet y modo, día de Lima, vencidos, contenido dañado ignorado). `useEscaneo`: sin respuesta del servidor (tras consultar la operación) o sin conexión, la lectura pasa a la cola con la hora del equipo y se ve **«Pendiente de enviar»**; se envía en orden, con la misma clave y esa hora, al abrir, al volver la red, cada 30 s y con **Enviar ahora**; un rechazo es definitivo; con la sesión vencida se conserva. El escáner muestra «Sin conexión», el conteo, lo pendiente de otra cuenta, las **lecturas vencidas** con **Descartar**, y «Registrado sin conexión · hora del equipo». La relación diaria («QR, sin conexión») y Corregir asistencia («Sin conexión») muestran la marca. Desaparece «Reintentar» por lectura. Capítulo y recorrido del escáner actualizados |
| B4 · Playwright | Semilla con dos carnets propios (Sofía y Tomás, 2.º A). `e2e/escaner-sin-conexion.spec.ts`: con la red cortada (`context.setOffline`) la lectura queda pendiente sin enviar nada y sin mostrar el código; una lectura con el reloj adelantado se agrega a la cola; al volver la red ambas se envían solas con la hora del equipo: una queda «Registrado sin conexión», la otra rechazada por hora no creíble; la cola queda vacía y la relación diaria marca el ingreso. `asistencia.spec.ts` pasa de «Incierto/Reintentar» a «Pendiente de enviar/Enviar ahora» |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint sin avisos; **67 archivos, 1772 pgTAP** (nueva: 66 con 31); concurrencia **14/14** |
| Backend | ruff, mypy, **249 pytest** (+4) |
| Frontend | oxlint, Prettier, tipos, **460 Vitest** (+16 netas), build |
| Edge Function | sin cambios |
| Playwright | **72/72** con pila recién creada (+1); la e2e nueva y la de asistencia pasaron además solas en otra pila limpia |
| Pruebas rojas | B1 (firma inexistente), B2 (3 de 4) y B3 (18) fallaron antes de cada implementación |
| Mutaciones | SQL: sin el límite del futuro, clasificar con la hora del servidor, sin la comprobación de la apertura, la hora dentro del contenido de la operación, sin marcar el hecho. Backend: enviar siempre el parámetro, aceptar una hora sin zona. Frontend: 401 tratado como rechazo, intentar sin conexión, la cola sin la hora, nada vence, la relación sin la marca. Playwright: la cola enviando sin la hora del dispositivo (recompilando el `dist`): falla. Todas detectadas |
| Mutación equivalente | La primera versión de la prueba de la sesión vencida usaba el código `sesion_inactiva`, que ya está en la lista de códigos de sesión: quitar la comprobación del 401 no cambiaba nada. Ahora usa un 401 con otro código |

## Hallazgos

- Si la hora del dispositivo entrara en el contenido de la operación, un primer intento en línea
  que sí llegó al servidor (pero sin respuesta) y su reenvío desde la cola con la hora tendrían
  contenidos distintos: el servidor respondería «operación reutilizada» en vez del resultado ya
  registrado. Por eso la hora es evidencia, no parte de la operación.
- Un adelanto de hasta 2 minutos se tolera, pero se registra la hora del servidor: nunca queda un
  ingreso «en el futuro».
- La prueba pgTAP arma el horario alrededor de la hora actual de Lima; necesita que sean al menos
  las 00:12 (lección de las pruebas de madrugada).
- Cambiar la firma de las dos RPC obligó a ajustar la prueba 20, que nombraba la firma anterior
  en `has_function_privilege`.

## Despliegue

Trae **1 migración** (`20261121100000`). Orden: respaldo, `db push --dry-run` (solo esa),
`db push` y fusionar. Entre el `db push` y la publicación nueva, el escáner en línea sigue
funcionando: las RPC aceptan la llamada sin la hora.

## Límites

- **Sin conexión no se puede recargar ni abrir el sistema** (no hay caché todavía): la pestaña
  del escáner debe estar abierta antes de que se caiga la red. Es F12b-2.
- Las lecturas vencidas muestran modo, día y hora, pero no de quién son (el carnet solo lo
  resuelve el servidor): si no se sabe, se usa la contingencia en papel.
- El código del carnet queda en el equipo hasta enviarse (mismo equipo que lo leyó; nunca se
  muestra). Cerrar sesión no borra la cola: es de esa cuenta y la envía al volver a ingresar.
- La relación diaria en Excel no marca todavía «sin conexión».

## Siguiente fase

**F12b-2** — arranque de la aplicación sin red (service worker con caché del armazón).
