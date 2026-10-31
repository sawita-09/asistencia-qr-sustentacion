# ADR-16: Arranque de la aplicación sin red

- **Estado:** aceptado
- **Fecha:** 2026-10-30
- **Fuente:** Base Maestra RF-OFF-01, RF-ACC-05, N-198 a N-201; F12b-2. Amplía [ADR-15](ADR-15-cola-local-del-escaner.md)

## Contexto

Con ADR-15 el escáner sigue leyendo sin red, pero solo si la página ya estaba abierta: al
recargar o al abrir el sistema sin conexión el navegador no encuentra nada. Hay dos causas:

1. El service worker (`sw.js`, F11e) solo muestra los avisos al celular y no guarda nada en
   caché.
2. Al arrancar, `ProveedorSesion` pide la cuenta al servidor (`/sesion/yo`). Además, el token de
   acceso de Supabase dura una hora y renovarlo exige red: sin conexión, pasada esa hora,
   Supabase responde que no hay sesión aunque la sesión siga guardada en el equipo.

## Decisión

1. **El service worker guarda solo el armazón** de la compilación: `index.html`, JS y CSS con
   huella (también el del escáner, que se carga aparte), íconos, escudo y manifiesto. **Nunca**
   `/api/*`, Supabase ni otro dato; tampoco las capturas de la ayuda ni el fondo del ingreso. Las
   páginas van primero a la red y, sin red, usan la copia de `index.html`; los archivos con
   huella, primero a la caché. Hay **una caché por compilación** y las viejas se borran al
   activarse la nueva. La lista de archivos la escribe un plugin de Vite en `sw.js` al compilar;
   en desarrollo no se guarda nada.
2. **El service worker se registra al iniciar la aplicación** (solo en la versión compilada),
   para todos. El mismo `sw.js` sigue mostrando los avisos (F11e).
3. **Última cuenta conocida.** Cuando el servidor confirma una sesión de administrador o
   auxiliar, el equipo guarda su id, nombres, apellidos, tipo, roles, `sesion_vence_en` y plazo
   de inactividad (nunca contraseñas, tokens ni correo). Se borra al cerrar sesión y cuando el
   servidor rechaza la sesión.
4. **Sin red solo abre el escáner.** Si `/sesion/yo` falla por red o por plazo (no por 401 o
   403) y hay una última cuenta conocida vigente, la aplicación entra en modo **«Sin conexión»**
   sin consultar a Supabase: abre el escáner con un aviso visible y cualquier otra pantalla dice
   «Necesita conexión».
5. **Límite: el reloj de inactividad del equipo** (RF-ACC-05): una hora sin actividad humana
   en el equipo, el mismo reloj que ya usa la página abierta (el más reciente entre el
   vencimiento confirmado por el servidor y la última actividad compartida entre pestañas).
   Pasado el plazo, el modo sin conexión termina y hay que ingresar, lo que exige red.
6. **Al volver la red se confirma la sesión con el servidor** (evento del navegador e intento
   cada 30 s). Si el servidor la rechaza, se pide ingresar y la cola se conserva para la misma
   cuenta (N-195); si sigue vigente, todo vuelve a la normalidad y la cola se envía sola.
7. **Al confirmar la sesión no se espera a Auth más de 1,5 s** si el navegador sabe que no hay
   red, o 5 s si no lo sabe (wifi conectado sin internet): sin red, Supabase reintenta renovar
   un token vencido hasta unos 30 s. Pasado el plazo se trata como falta de red; no se cierra
   nada. Las llamadas a la API no tienen ese plazo: un pedido sin token recibiría un 401 y
   cerraría la sesión sin motivo.
8. **Cerrar sesión sin red queda pendiente** (cambio de operador, RF-ACC-06): sin red el servidor
   no se entera, y Supabase no borra su sesión si el token venció, así que al volver la red la
   cuenta anterior se abriría sola. El equipo guarda una marca y, al arrancar con red o antes de
   ingresar con otra cuenta, primero cierra esa sesión en el servidor, sin abrir ninguna.

## Opciones descartadas

- **Limitar el arranque sin red al último vencimiento confirmado por el servidor:** sin red ese
  vencimiento no se renueva, así que el escáner dejaría de abrir como mucho una hora después del
  corte aunque el auxiliar siguiera trabajando, mientras la página ya abierta seguiría
  funcionando.
- **Guardar respuestas de la API (horario, listas) en caché:** serían datos de menores en el
  equipo y podrían mostrarse como vigentes sin serlo; el escáner no los necesita para leer.
- **Workbox o `vite-plugin-pwa`:** resuelven más de lo necesario y añaden dependencias; la lista
  de archivos de una compilación y unas pocas reglas de `fetch` bastan.
- **Abrir todo el sistema sin red:** contradice N-194 (solo el escáner trabaja sin conexión).

## Consecuencias

- Un equipo donde ya trabajó el auxiliar abre el escáner sin red, también tras recargar o
  reiniciar el navegador, mientras no pase una hora sin actividad.
- Si el corte dura más de una hora, el servidor ya cerró la sesión al volver la red (no recibió
  la actividad): se ingresa de nuevo y la cola se envía con la misma cuenta.
- Leer con la cámara sin tocar la pantalla no cuenta como actividad (el lector USB sí): igual
  que con red.
- Cada compilación nueva reemplaza la caché; el sitio publicado no cambia sus cabeceras (`sw.js`
  sigue sin caché del navegador) ni su CSP.
- La copia se busca sin tener en cuenta `Vary`: un servidor que responde `Vary: Origin` dejaría
  sin copia los scripts de módulo, que el navegador pide con `Origin`.
