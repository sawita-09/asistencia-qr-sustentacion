# Puesta en marcha en la cuenta de la institución (lista maestra)

Lista ordenada para instalar el sistema **desde cero** en las cuentas definitivas de la
I. E. N.º 88021 «Alfonso Ugarte», a partir del proyecto de prueba (*preview*). Cada fase
remite a la guía que tiene el detalle; aquí está el orden, lo que no debe olvidarse y una
casilla por paso.

> **Reglas de toda la instalación**
>
> - Las cuentas se crean **a nombre de la institución** (correo institucional o del CIST),
>   no con cuentas personales: el sistema debe seguir funcionando si cambia el personal.
> - Cada secreto se genera **de nuevo** para el proyecto definitivo: no se reutiliza ninguna
>   clave, contraseña ni token del proyecto de prueba.
> - Los secretos van a un **gestor de contraseñas** compartido con el CIST (por ejemplo,
>   Bitwarden gratuito). Nunca a chats, correos, capturas, issues ni al repositorio.
> - **No se copian datos del proyecto de prueba.** La base definitiva empieza vacía y las
>   nóminas se importan otra vez (la prueba tiene datos de menores: ver la fase H).
> - Los menús de los paneles cambian con el tiempo: si un nombre no coincide, busca la
>   opción equivalente.

Tiempo estimado: una jornada para las fases A a E, más la carga de datos (fase F).

## Dónde va cada secreto

| Secreto | Dónde se guarda | Nunca en |
|---|---|---|
| Contraseña de la base de datos (Supabase) | Gestor | Ningún panel ni archivo del repositorio |
| Clave **secreta** de Supabase (`sb_secret_…`) | Render (`SUPABASE_SECRET_KEY`) | Cloudflare, frontend, `VITE_…` |
| Clave **publicable** de Supabase (`sb_publishable_…`) | Render y Cloudflare (es pública) | — |
| Clave SMTP de Brevo | Supabase → SMTP de Auth | Repositorio |
| Turnstile *Secret Key* | Render (`TURNSTILE_SECRET_KEY`) | Cloudflare, repositorio |
| Turnstile *Site Key* | Cloudflare (`VITE_TURNSTILE_SITE_KEY`, es pública) | — |
| Clave **privada** VAPID y `DESPACHO_TOKEN` | Secretos de la Edge Function (y el token también en Vault) | Render, Cloudflare, repositorio |
| Clave **pública** VAPID | Render (`VAPID_PUBLIC_KEY`, es pública) | — |
| `PROXY_SECRETO` (sitio ↔ API) | Render y Cloudflare Pages (cifrada), el mismo valor; copia en el gestor | Repositorio, `VITE_…` |
| Token de Workers AI del asistente (`CLOUDFLARE_AI_TOKEN`) | Render; copia en el gestor | Cloudflare Pages, `VITE_…`, repositorio |

## A. Cuentas y accesos

- [ ] Correo institucional (o del CIST) para registrar todas las cuentas.
- [ ] Gestor de contraseñas con acceso de la responsable y del profesor del CIST.
- [ ] **GitHub:** el repositorio pasa a la institución (*Settings → Transfer ownership* a una
      organización de la institución; conserva el historial y la CI). La desarrolladora queda
      como colaboradora si así se acuerda.
- [ ] **Supabase**, **Render** y **Cloudflare**: cuentas creadas con el correo institucional;
      Render y Cloudflare conectados al GitHub de la institución.
- [ ] **Brevo:** cuenta con un **remitente verificado** (el correo que firmará las
      invitaciones). Si hay dominio propio, configurar SPF y DKIM.
- [ ] En el equipo de instalación: `npx supabase login` con la cuenta de la institución.

## B. Base de datos — [`supabase-nube.md`](supabase-nube.md)

- [ ] Crear el proyecto (plan Free, São Paulo) y anotar el *Project ref* (§1).
- [ ] Enlazar y migrar (§2). Comprueba que la terminal apunta al proyecto nuevo:

      ```bash
      npx supabase link --project-ref <ref-de-la-institucion>
      cat supabase/.temp/project-ref; echo
      npx supabase db push --dry-run    # aparecen TODAS las migraciones: es lo esperado
      npx supabase db push
      ```

- [ ] API de datos: solo el esquema `api` expuesto (§3.1).
- [ ] Autenticación, plantillas de correo y SMTP de Brevo (§3.2 a §3.4). Plantillas:
      `supabase/templates/invitacion.html` (asunto de [`registro-familias.md`](registro-familias.md) §1)
      y `supabase/templates/recuperacion.html`.
- [ ] *Authentication → Rate Limits:* correos por hora = **20** (N-112).
- [ ] *Authentication → Email → Email OTP Expiration:* **86400** segundos (24 horas, N-173).
- [ ] Verificación de seguridad: `supabase/verificaciones/seguridad.sql` en el SQL Editor,
      **todas las filas `ok = true`** (§4).
- [ ] Tareas programadas: en el SQL Editor, `select jobname, schedule, active from cron.job order by jobname;`
      debe mostrar **4** activas: `asistencia-qr-despacho-avisos`, `asistencia-qr-limpieza-avisos`,
      `asistencia-qr-limpieza-familias` y `asistencia-qr-tareas-automaticas`.
- [ ] Primer administrador: [`primer-administrador.md`](primer-administrador.md).
- [ ] Anotar el límite de la base (500 MB) y de Edge Functions en las tablas de límites.

## C. API y sitio — [`despliegue.md`](despliegue.md)

- [ ] Render con `render.yaml` (§1). Variables: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`,
      `SUPABASE_SECRET_KEY`, `FRONTEND_URL` (provisional); `TURNSTILE_SECRET_KEY` y
      `VAPID_PUBLIC_KEY` pueden quedar vacías hasta las fases D y E.
- [ ] Asistente (§1.1): `CLOUDFLARE_ACCOUNT_ID` y un `CLOUDFLARE_AI_TOKEN` **nuevo**, creado en
      la cuenta de Cloudflare de la institución.
- [ ] `https://<servicio>.onrender.com/api/v1/health` responde `{"status":"ok", …}`.
- [ ] Cloudflare Pages (§2): raíz `frontend`, variables `NODE_VERSION`, `VITE_SUPABASE_URL`,
      `VITE_SUPABASE_PUBLISHABLE_KEY` y `BACKEND_URL`.
- [ ] Unir las piezas (§3): `FRONTEND_URL` definitivo en Render, *Site URL* y *Redirect URLs*
      en Supabase, plantillas de correo, y en GitHub las variables `URL_API` (la API en Render)
      y `URL_SITIO` (flujo «Mantener activo»).
- [ ] Ping fiable (§3.5): cron-job.org o UptimeRobot hacia
      `https://<servicio>.onrender.com/api/v1/health` (GitHub omite la mayoría de sus
      ejecuciones programadas).
- [ ] Lista de comprobación de §4 completa (CSP, cabeceras, invitación, recuperación,
      escáner, Excel).
- [ ] Si hay **dominio propio**: configurarlo en Cloudflare Pages y repetir *Site URL*,
      *Redirect URLs*, `FRONTEND_URL` y el *hostname* de Turnstile con ese dominio.

## D. Registro de familias — [`registro-familias.md`](registro-familias.md)

- [ ] Turnstile: widget con el *hostname* del sitio definitivo; `VITE_TURNSTILE_SITE_KEY`
      en Cloudflare (y volver a desplegar) y `TURNSTILE_SECRET_KEY` en Render.
- [ ] **Aviso de privacidad aprobado por la institución** (N-115): el repositorio trae la
      versión `2026-11-18`, aprobada por la Dirección. Si la institución cambia el texto o el
      contacto, se publica otra versión con una migración nueva y `db push`.
- [ ] Tener a mano el formato de **autorización escrita** para familiares que no son padre,
      madre ni tutor legal (N-223): sin ella no se les aprueba.
- [ ] Comprobar «Crear cuenta nueva» con la casilla «No soy un robot» (§4).
- [ ] Explicar al personal la bandeja «Solicitudes de apoderados» y «Mi familia» (§5).

## E. Avisos al celular — [`web-push.md`](web-push.md)

- [ ] Claves VAPID y token **nuevos** en un archivo propio del proyecto (por ejemplo,
      `~/despacho-avisos-institucion.env`), con el correo de contacto de la institución
      (N-165). Revisar que no haya líneas repetidas (paso 2.3).
- [ ] Secretos y despliegue de `despacho-avisos` (paso 3), Vault (paso 4) y
      `VAPID_PUBLIC_KEY` en Render (paso 5).
- [ ] Comprobaciones del paso 6: `select app.despacho_avisos_cron();` responde
      `sin_pendientes` o `fuera_de_horario`.
- [ ] Prueba con un celular Android y un iPhone (paso 7). Guardar el archivo de secretos en
      el gestor y borrarlo del disco (paso 8).

## F. Datos de la institución (en la aplicación, como administrador)

En este orden, porque cada paso usa el anterior:

- [ ] **Configuración → Institución:** nombre, número, código modular, DRE, UGEL, gestión,
      nivel, turno y ubicación (`/organizacion/institucion`).
- [ ] **Personal:** invitar a auxiliares, docentes y administradores (`/personal`).
- [ ] **Año escolar y aulas** (`/organizacion/anios`), activar el año.
- [ ] **Calendario:** feriados y días no lectivos (`/organizacion/calendario`).
- [ ] **Horarios:** apertura, entrada, tolerancia, límite del QR y salida
      (`/organizacion/horarios`).
- [ ] **Asignaciones docentes** (`/organizacion/docentes`).
- [ ] **Estudiantes:** importar las nóminas SIAGIE de cada aula (`/estudiantes/importar`) y
      revisar los lotes.
- [ ] **Carnets:** generar, imprimir y entregar (`/carnets`).
- [ ] **Tareas automáticas** (cierre y salida automáticos): activarlas cuando el personal
      ya registre con normalidad (`/organizacion/tareas`).
- [ ] Prueba de un día completo: ingreso por QR, registro manual, salida, cierre diario y
      relación diaria.

## G. Operación continua

- [ ] **Respaldo diario** a cargo del CIST (Base §12.3). Cómo sacarlo y restaurarlo:
      `respaldo-y-restauracion.md`.
- [x] **Restauración de prueba** (hecha el 18-11-2026, N-226); luego una por trimestre.
- [ ] **Monitoreo:** UptimeRobot o cron-job.org vigilando
      `https://<servicio>.onrender.com/api/v1/health` (la API en Render, no el sitio: ver
      «Problemas conocidos» en `despliegue.md`), con alerta al correo responsable (Base §12.1).
- [ ] **Vacaciones:** entrar al sistema o al panel de Supabase al menos una vez por semana
      (el plan Free pausa los proyectos inactivos).
- [ ] **Actualizaciones:** cada fusión en `main` se despliega sola; si trae migraciones,
      respaldo y `npx supabase db push` antes de fusionar.
- [ ] Revisar una vez al mes el uso en cada panel contra los límites anotados.

## H. Cierre del proyecto de prueba

> Si antes de la instalación definitiva se hace una **prueba piloto en el proyecto de prueba**,
> sus datos de desarrollo se quitan con [`vaciar-la-base.md`](vaciar-la-base.md).

Cuando el sistema de la institución esté en uso y nada dependa de la prueba:

- [ ] Confirmar con la institución que no hace falta ningún dato del proyecto de prueba.
- [ ] **Eliminar el proyecto de prueba de Supabase** (*Project Settings → General → Delete
      project*): contiene datos reales de menores (Ley 29733).
- [ ] Eliminar el servicio de Render, el proyecto de Cloudflare Pages, el widget de
      Turnstile y el remitente de Brevo de la prueba.
- [ ] Borrar los archivos de secretos de la prueba (`shred -u ~/despacho-avisos.env`) y los
      `.env` locales que apunten a ella.
- [ ] En el equipo de desarrollo, volver a enlazar la CLI solo si se seguirá trabajando:
      `npx supabase link --project-ref <ref>` (no dejarla apuntando a un proyecto borrado).

## Registro de la puesta en marcha

Anota cada fase al terminarla (sirve de acta para la institución):

| Fecha | Fase | Quién | Observaciones |
|---|---|---|---|
| | | | |
