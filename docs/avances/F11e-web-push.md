# F11e — Avisos al celular con Web Push (E3)

- **Fecha:** 2026-10-23
- **Rama:** `fase-11e/web-push` (desde `main` en `696d55b`, con F11d fusionada)
- **Objetivo:** RF-NOT-01 (Web Push voluntario por dispositivo: ingreso con su
  clasificación, F al cierre, salidas y retornos, correcciones) sobre el outbox de F11d, con
  el despacho de N-08 (Edge Function que invoca `pg_cron`). Reglas que faltaban:
  **N-156 a N-165**. Además, **N-151** precisado (4 esperas entre 5 intentos) y **N-166**
  abierto (ideas de IA, sin aprobar).

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-156 a N-165 (v2.36), N-151 precisado (v2.35), N-166 abierto |
| B1 · Suscripción (`20261111100000`) | `api.familia_avisos_activar / _desactivar / _estado` (actor del JWT, cualquier apoderado): hasta 5 celulares (el sexto da de baja el más antiguo), equipo compartido, auditoría sin destino. Solo destinos de servicios de avisos conocidos (`app.servicio_push`, N-157), al activar y al reclamar. El reclamo agrega el nombre de pila (N-156) |
| B2 · Programación (`20261111100100`) | `app.despacho_avisos_cron` cada minuto: solo de 06:00 a 20:00 de Lima y si hay entregas por reclamar (N-160); llama a la función con `pg_net` y un token de Vault |
| B3 · Edge Function `despacho-avisos` | Reclama, arma el texto, cifra y firma con VAPID (`web-push`), envía con `fetch` y registra el resultado (2xx enviada; 404/410 caducada; 408/429/5xx o sin red, reintento). Solo acepta el token compartido; solo registra conteos. Nuevo trabajo de CI con Deno |
| B4 · Integración | `supabase/e2e/despacho_avisos.ts`: celulares falsos (201, 410, 500) contra la pila e2e con RPC y cifrado reales; el celular descifra el texto. Verificada también dentro del runtime de Supabase (`edge-runtime v1.77.4`). Corre al final de la batería e2e y en la CI |
| B5 · API | `GET /familia/avisos/configuracion` (clave pública VAPID; sin ella, «no disponibles») y `POST /familia/avisos/estado`, `/activar`, `/desactivar`. El endpoint del navegador nunca viaja en la URL |
| B6 · Interfaz | «Avisos en este celular» en «Mi familia»; service worker mínimo (mostrar y abrir el día, sin caché); manifiesto e íconos del escudo; instrucciones para iPhone; cerrar sesión desactiva los avisos del celular; `?fecha=` abre el día del aviso, también para el personal apoderado |
| B7 · Playwright | `e2e/familia-avisos.spec.ts`: activar, recargar, desactivar, volver a activar y cerrar sesión (baja en el servidor y en el navegador); manifiesto y `/sw.js` |
| B8 · Operación | `docs/operacion/web-push.md`: claves, secretos, despliegue, Vault, Render, comprobación y prueba con celulares |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint sin avisos; **58 archivos, 1534 pgTAP** (nuevas: 56 con 33, 57 con 11; 54 y 55 ajustadas); concurrencia **10/10** (nueva: `avisos.sh`) |
| Edge Function | `deno fmt`, `lint`, `check`; **23 pruebas** (incluido el cifrado real descifrado por un receptor local) |
| Integración del despacho | en proceso y dentro del runtime de Supabase: 1 enviada y descifrada, 1 caducada (410), 1 en reintento (500) |
| Backend | ruff, mypy, **221 pytest** (8 nuevas) |
| Frontend | oxlint, Prettier, tipos, **301 Vitest** (18 nuevas), build con `sw.js`, manifiesto e íconos |
| Playwright | **39/39** en una pila recién creada, con la CSP, y la integración del despacho al final |
| Mutaciones | SQL: 9 de la suscripción, 1 de concurrencia (sin el bloqueo por celular) y 4 de la programación (una obligó a añadir el caso «dirección sin token»). Edge Function: 8. Integración: 1 (sin permiso de `service_role`). Backend: 4. Frontend: 6 en Vitest y 1 en Playwright (cerrar sesión sin desactivar). Todas se detectan |

## Hallazgos

- **`web-push` siempre envía con su propio cliente HTTPS:** se usa solo para cifrar y firmar
  (`generateRequestDetails`) y el envío es con `fetch`, con tiempo máximo y errores propios.
  Eso además permitió probar contra receptores locales.
- **Lista de servicios aceptados (N-157):** sin ella, un apoderado podía registrar cualquier
  dirección y el despachador le enviaría peticiones. El reclamo también la comprueba, así
  que las pruebas 54, 55 y `outbox.sh` pasaron a usar destinos de FCM.
- **Chromium sin interfaz** informa el permiso de notificaciones como «denied» aunque
  `requestPermission()` devuelva «granted»: el aviso de «bloqueado» ahora se muestra solo
  después de intentar activar.
- **Punto de entrada:** `index.ts` solo sirve el manejador (`manejador.ts`), para no depender
  de `import.meta.main` en el runtime de Supabase.
- **La pila e2e sirve el build de cuando se levantó:** tras cambiar el frontend hay que
  recompilarlo (o relanzar la pila) antes de repetir una prueba Playwright.

## Despliegue

Trae **2 migraciones** (`20261111100000`, `20261111100100`), una Edge Function nueva y una
variable de Render (`VAPID_PUBLIC_KEY`). Orden: respaldo, `db push --dry-run` (solo esas
dos), `db push`, fusionar y luego `docs/operacion/web-push.md` (claves, secretos,
despliegue de la función, Vault y Render). Hasta completar la guía nada cambia para las
familias: los avisos figuran como «todavía no disponibles».

## Límites

- **Falta la prueba con celulares reales** (Android y iPhone), pasos 1 a 7 de la guía.
- Si el navegador renueva su suscripción por su cuenta, el envío al endpoint viejo da 410 y
  la suscripción queda caducada: la familia verá «Activar avisos» la próxima vez que entre.
- No hay una vista para el personal con el estado de los envíos; los registros de la función
  solo tienen conteos.
- El límite gratuito de invocaciones de Edge Functions se anota al configurar (guía, paso 1).

## Siguiente fase

Cierra E3 cuando pase la prueba con celulares. Luego **F12 — E4** (sin conexión y limpieza)
o, si se aprueba, la fase de IA de N-166.
