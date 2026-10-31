# F12b-2 — Arranque de la aplicación sin red

- **Fecha:** 2026-10-30
- **Rama:** `fase-12b/arranque-sin-red` (desde `main` en `15ee3a6`, con F12b-1 fusionada)
- **Objetivo:** RF-OFF-01 (E4), segunda parte: que el escáner abra también al recargar o al
  volver a abrir el sistema durante un corte de red. Reglas: **N-198 a N-201** y **ADR-16**, que
  amplía ADR-15 (Base v2.47). Límite elegido por la usuaria: **una hora sin actividad en el
  equipo** (opción B), el mismo reloj de la página abierta.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | v2.47: N-198 (caché del armazón), N-199 (última cuenta conocida; sin red solo el escáner), N-200 (una hora sin actividad en el equipo), N-201 (confirmación al volver la red y cierre de sesión pendiente); ADR-16; RF-OFF-01 precisado. Tablero: F12b-1 fusionada (PR #36) |
| B1 · Service worker | `public/sw.js` guarda solo el armazón: la página como «/» (Cloudflare Pages redirige `/index.html`), JS y CSS con huella (también el del escáner, que se carga aparte), íconos, escudo y manifiesto; nunca la API, Supabase ni datos, ni las capturas de la ayuda o el fondo del ingreso. Páginas: primero la red y sin red la copia; archivos del armazón: primero la caché. Una caché por compilación y se borran las viejas. Si falla un archivo se instala igual (para no cortar los avisos) pero sin caché a medias. El plugin `armazon-sin-red` (`despliegue/armazon.ts`) escribe en `dist/sw.js` la lista y su versión (huella del contenido); en desarrollo no se guarda nada. `src/lib/serviceWorker.ts` lo registra al iniciar, solo en la versión compilada |
| B2 · Sesión y rutas | `auth/cuentaConocida.ts`: última cuenta de administrador o auxiliar (sin correo, contraseñas ni tokens), límite de una hora sin actividad, marca de cierre pendiente. `ProveedorSesion`: estado `sin_conexion` cuando la sesión no se puede confirmar por red o plazo (no por 401/403), también con el token de Supabase vencido y sin consultarle; confirmación al volver la red (evento y cada 30 s, una a la vez; una respuesta tardía no deshace un cierre). `Rutas`: sin conexión solo abre el escáner; las demás pantallas y el ingreso dicen **«Necesita conexión»** con «Ir al escáner» y «Reintentar». `LayoutAutenticado`: aviso visible, sin contadores ni campana |
| B3 · Playwright | `e2e/arranque-sin-red.spec.ts` con el carnet propio de Lucía (2.º A, `E2E_TOKEN_QR_5`): con la red cortada el escáner abre al **recargar**, lee y deja pendiente; otra pantalla pide conexión; al volver la red la sesión se confirma, la cola se envía y la relación diaria la marca; la caché solo tiene el armazón. Pasada la hora sin actividad no abre; en un equipo donde nadie ingresó solo se ve el ingreso; cerrar sesión sin red con el token vencido no deja la cuenta abierta al volver la red (el token anterior recibe 401). Ayudante `cerrarSesion(page)` en `apoyo.ts` |
| Ayuda | Capítulo del escáner: ya se puede recargar sin red, el límite de una hora y el cierre de sesión sin red |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | sin cambios en la base: lint sin avisos, **67 archivos, 1772 pgTAP**, concurrencia **14/14** |
| Backend | sin cambios: ruff, formato, mypy, **249 pytest** |
| Frontend | oxlint, Prettier, tipos, **525 Vitest** (+65), build |
| Playwright | **76/76** con pila recién creada (+4) |
| Pruebas rojas | B1 (3 archivos), B2 (5 archivos) y los dos fallos de B3 fallaron antes de su implementación |
| Mutaciones | Service worker y plugin: 15 (más `ignoreVary`). Sesión, rutas y layout: 27. Plazo de Auth y cierre sin red: 5. Todas detectadas por Vitest. Playwright (recompilando el `dist`): sin la copia de la página, todo abre sin red, sin la marca de cierre pendiente y el arranque que la ignora: detectadas |
| Mutaciones equivalentes | **Quitar la condición de desarrollo en la instalación** del service worker: fallaba dentro del `try` y borraba la caché recién abierta (mismo resultado); la prueba ahora exige que en desarrollo no se abra ninguna caché. **Sin la revisión de la hora al abrir sin conexión:** el reloj de actividad cerraba la sesión enseguida con el mismo mensaje; la prueba unitaria ahora revisa que el estado nunca pase por `sin_conexion` (en Playwright sigue siendo equivalente: el instante no se ve). Otras cuatro supervivientes de B2 llevaron a pruebas nuevas (confirmación tardía tras cerrar, una confirmación a la vez, 401 al enviar la cola, activación con cierre pendiente) |

## Hallazgos

- **Sin red, Supabase tarda hasta unos 30 s en rendirse** al renovar un token vencido (reintenta
  con esperas crecientes). En la puerta eso era medio minuto de «Verificando la sesión…», también
  con el wifi conectado y sin internet. Al confirmar la sesión no se le espera más de 1,5 s (sin
  red) o 5 s.
- **Cerrar sesión sin red no cerraba:** el servidor no se enteraba y Supabase no borra su sesión
  si el token venció. Al volver la red, la cuenta anterior se habría abierto sola en un equipo
  compartido. Ahora queda un cierre pendiente que se completa antes de abrir ninguna sesión.
- **`Vary: Origin`** (lo envía `vite preview`) dejaba sin copia los scripts de módulo y la página
  quedaba en blanco sin red: la copia se busca con `ignoreVary`.
- `waitForFunction` de Playwright **no espera funciones asíncronas** (la promesa cuenta como
  cierta): para esperar al service worker se usa `expect.poll`.
- Seis pruebas e2e cerraban sesión y navegaban enseguida; con el service worker registrado, la
  navegación ganaba y el cierre no llegaba al servidor (3 fallos en la batería completa). Ahora
  esperan el mensaje de sesión cerrada.

## Despliegue

Sin migraciones ni cambios en la API. Basta fusionar: Cloudflare Pages publica el frontend y el
service worker nuevo se instala solo al abrir el sitio. `sw.js` sigue sin caché del navegador.

## Límites

- El modo sin conexión exige que en ese equipo se haya ingresado con red antes (y con la versión
  nueva ya instalada: la primera visita tras publicar guarda el armazón).
- Si el corte dura más de una hora, al volver la red hay que ingresar de nuevo (el servidor no
  recibió la actividad); la cola se envía con la misma cuenta.
- Leer con la cámara sin tocar la pantalla no cuenta como actividad (el lector USB sí).
- Sin red no se ve la franja del horario en el escáner (la pide al servidor).
- Durante unos 30 s después de abrir sin red con el token vencido, cualquier pedido a la API
  espera a que Auth se rinda; el escáner no los hace sin red y cerrar sesión ya no los espera.
- Sin red la ayuda también dice «Necesita conexión», aunque sus textos estén en la caché.

## Siguiente fase

Tercera ronda de observaciones (W1…) o **F14** (IA, si se aprueba N-166).
