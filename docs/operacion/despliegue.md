# Publicar el sistema: Render (API) + Cloudflare Pages (sitio)

> Forma parte de la lista maestra [`puesta-en-marcha.md`](puesta-en-marcha.md) (fase C).

Guía para dejar el sistema funcionando en internet sin una computadora encendida (Base
Maestra §12). La ejecuta la responsable del proyecto. Las claves **nunca** se pegan en
chats, issues, commits ni capturas.

> Los menús de Render y Cloudflare cambian con el tiempo: si un nombre no coincide, busca la
> opción equivalente. Verifica los límites del plan gratuito al configurar (Base §12) y
> anótalos al final de esta guía.

## Cómo queda

```
Navegador ──► Cloudflare Pages  https://<proyecto>.pages.dev
               ├─ el sitio (React compilado) con cabeceras de seguridad (CSP)
               └─ /api/*  ──► función de Pages ──► Render  https://<servicio>.onrender.com
                                                    └─ FastAPI ──► Supabase (São Paulo)
Navegador ──► Supabase Auth (solo para iniciar sesión)
```

- **Mismo origen:** el navegador solo habla con `pages.dev` (y con Supabase para ingresar).
  La función `frontend/functions/api/[[ruta]].ts` reenvía `/api/*` a Render.
- **Sin tokens en la URL:** los correos de invitación y recuperación llevan un código de un
  solo uso que la página canjea y borra (§11.2).
- **CSP:** el sitio solo carga lo propio y habla con Supabase. Si algún día se usa algo
  externo (una fuente, una imagen), se autoriza en `frontend/despliegue/cabeceras.ts`.

## 0. Antes de empezar

- Cuentas gratuitas en <https://render.com> y <https://dash.cloudflare.com>, ambas con acceso
  al repositorio de GitHub.
- La base de la nube ya migrada (`supabase db push`) y con su primer administrador.
- A mano, desde el panel de Supabase (*Project Settings → API Keys*): la **URL del proyecto**,
  la **clave publicable** (`sb_publishable_…`) y la **clave secreta** (`sb_secret_…`).

## 1. API en Render

1. *New → Blueprint* → elige el repositorio. Render lee `render.yaml` y propone el servicio
   `asistencia-qr-api` (plan Free, región Virginia, rama `main`).
2. Completa las variables que pide (las de `sync: false`):

   | Variable | Valor |
   |---|---|
   | `SUPABASE_URL` | `https://<ref>.supabase.co` |
   | `SUPABASE_PUBLISHABLE_KEY` | la clave publicable |
   | `SUPABASE_SECRET_KEY` | la clave **secreta** (solo aquí; nunca en Cloudflare) |
   | `FRONTEND_URL` | por ahora `https://example.invalid`; se corrige en el paso 3 |
   | `TURNSTILE_SECRET_KEY` | CAPTCHA del registro de familias: ver `registro-familias.md` (puede quedar vacía; solo ese registro responde «no disponible») |
   | `VAPID_PUBLIC_KEY` | clave **pública** de los avisos al celular: ver `web-push.md` (puede quedar vacía; los avisos figuran como no disponibles) |
   | `PROXY_SECRETO` | un valor largo al azar, **el mismo** que en Cloudflare (paso 2). Con él, la API solo cree la IP que manda el sitio: quien llame a Render directamente no esquiva el límite del registro de familias. Generarlo con `openssl rand -hex 32`. Vacío: funciona, pero el log avisa al arrancar |
   | `CLOUDFLARE_ACCOUNT_ID` | identificador de la cuenta de Cloudflare para el asistente: ver §1.1 (puede quedar vacía; el asistente responde solo con sus botones) |
   | `CLOUDFLARE_AI_TOKEN` | token de Workers AI **de esta instalación** (§1.1); nunca el de pruebas ni en Cloudflare Pages |

3. *Apply*. Cuando termine, abre `https://<servicio>.onrender.com/api/v1/health`: debe
   responder `{"status":"ok", …}`. La primera vez de cada mañana puede tardar un minuto
   (el plan gratuito se duerme).
4. Revisa los *Logs*: líneas JSON con `request_id`, sin claves ni documentos. Si aparece
   `configuracion_incompleta`, la clave secreta no es la `sb_secret_…`. Si la compilación
   dice `No interpreter found for Python 3.13`, falta `PYTHON_VERSION` (la fija
   `render.yaml`; Render no permite que `uv` descargue Python).

### 1.1 Asistente de consultas (Cloudflare Workers AI)

El asistente (F17, ADR-18) envía a Workers AI **solo la frase ya filtrada** (sin nombres
registrados ni números largos) y recibe una intención; la respuesta la arma la API con los
permisos de quien pregunta. Usa la **misma cuenta de Cloudflare** que el sitio.

1. En Cloudflare: *AI → Workers AI → Use REST API*. Ahí se ve el **Account ID** y el botón
   para crear un token con permiso de Workers AI (si el menú cambió: *My Profile → API Tokens
   → Create Token* con la plantilla de Workers AI). Dale un nombre que diga para qué es (por
   ejemplo, `asistencia-qr-asistente-produccion`).
2. En Render, `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_AI_TOKEN`; guarda el token en el gestor.
   `ASISTENTE_MODELO` no se escribe: el valor por defecto es el modelo elegido en F17.
3. Comprueba: en el sistema, *Asistente* → «¿cuántas faltas hubo hoy?». Si responde solo con
   botones, revisa los *Logs* de Render: al arrancar avisa si faltan las dos variables.

Límite gratuito: **10 000 neuronas por día** (≈ 28 por pregunta, unas 360 preguntas). Si se
agota, el asistente lo dice y ofrece sus botones hasta el día siguiente (00:00 UTC).

## 2. Sitio en Cloudflare Pages

1. *Workers & Pages → Create → Pages → Connect to Git* → el repositorio.
2. Configuración de compilación:

   | Campo | Valor |
   |---|---|
   | *Production branch* | `main` |
   | *Framework preset* | `None` |
   | *Root directory* | `frontend` |
   | *Build command* | `npm ci && npm run build` |
   | *Build output directory* | `dist` |

3. Variables de entorno (*Production*):

   | Variable | Valor |
   |---|---|
   | `NODE_VERSION` | `24` |
   | `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | la clave publicable (es pública: va dentro del sitio) |
   | `BACKEND_URL` | `https://<servicio>.onrender.com` (sin barra final) |
   | `VITE_TURNSTILE_SITE_KEY` | clave pública del CAPTCHA (ver `registro-familias.md`) |
   | `PROXY_SECRETO` | el mismo valor que en Render, como variable **cifrada** (*Encrypt*). Lo lee la función de `/api`, no el sitio |

4. *Save and Deploy*. Anota la URL: `https://<proyecto>.pages.dev`.

## 3. Unir las piezas

1. **Render:** cambia `FRONTEND_URL` a `https://<proyecto>.pages.dev` y vuelve a desplegar
   (*Manual Deploy → Deploy latest commit*). Es la dirección de los enlaces de invitación.
2. **Supabase → Authentication → URL Configuration:**
   - *Site URL:* `https://<proyecto>.pages.dev`;
   - *Redirect URLs:* agrega `https://<proyecto>.pages.dev/**` (conserva
     `http://127.0.0.1:5173/**` para trabajar en local).
3. **Supabase → Authentication → Emails (plantillas)** — **obligatorio**, cambió el formato
   del enlace:
   - *Invite user:* el cuerpo de `supabase/templates/invitacion.html`;
   - *Reset password:* el cuerpo de `supabase/templates/recuperacion.html`.

   Los correos enviados antes de este cambio dejan de servir: se pide uno nuevo.
4. **GitHub → Settings → Secrets and variables → Actions → Variables:** crea
   `URL_API = https://<servicio>.onrender.com` (la API, sin barra final) y, como respaldo,
   `URL_SITIO = https://<proyecto>.pages.dev`. El flujo «Mantener activo» llama a
   `/api/v1/health` de Render cada 10 minutos de lunes a viernes de 06:00 a 15:50 (hora de
   Lima), **directamente** y no a través del sitio (ver «Problemas conocidos»).
5. **Ping fiable (necesario):** GitHub ejecuta los trabajos programados con horas de
   retraso y omite la mayoría (en la práctica, 2 o 3 al día). Crea además un ping gratuito
   en [cron-job.org](https://cron-job.org) hacia
   `https://<servicio>.onrender.com/api/v1/health`, **cada 10 minutos, las 24 horas, todos los
   días** (`*/10 * * * *`), con aviso por correo tras 2 fallos seguidos. Es el mismo monitoreo
   que pide la fase G de `puesta-en-marcha.md`.
   **Por qué las 24 horas:** el ping mantiene despierta la API, pero **no la despierta**. El
   13-11-2026, con el ping de 05:00 a 22:50, la API durmió de noche y las cinco llamadas de
   05:00 a 05:40 recibieron **503** de Render (igual que las llamadas que llegan por el sitio,
   ver «Problemas conocidos»). Solo despierta con una llamada desde un navegador o un equipo
   propio. Las 24 horas son 720 a 744 horas al mes, dentro de las 750 gratuitas **si es el
   único servicio Free del espacio de trabajo**: revisa el consumo en el panel de Render.
   Si llega el correo de fallo, abre esa dirección en un navegador y espera el `{"status":"ok"}`.

## 4. Comprobar

- [ ] `https://<proyecto>.pages.dev` abre la pantalla de ingreso y puedes ingresar.
- [ ] En el navegador (F12 → *Console*) no hay errores de *Content Security Policy*.
- [ ] F12 → *Network* → la página: las cabeceras incluyen `content-security-policy`,
      `strict-transport-security` y `referrer-policy: no-referrer`.
- [ ] Las peticiones de datos van a `https://<proyecto>.pages.dev/api/v1/…` (no a Render).
- [ ] Invita a una persona a un correo tuyo: el enlace abre `/activar?token_hash=…`, al cargar
      la dirección queda en `/activar` y se puede crear la contraseña.
- [ ] *¿Olvidaste tu contraseña?* con ese correo: el enlace abre `/restablecer` y funciona.
- [ ] El escáner pide permiso de cámara (Chrome o Edge) y lee un carnet.
- [ ] Un reporte mensual se descarga en Excel.

## Agregar `PROXY_SECRETO` a una instalación que ya funciona

En este orden, para que el registro de familias no se corte en ningún momento:

1. Genera el valor: `openssl rand -hex 32`. Guárdalo en el gestor.
2. **Primero Cloudflare Pages:** *Settings → Variables and Secrets* → `PROXY_SECRETO`
   (*Encrypt*) y vuelve a desplegar. La API todavía no lo exige: no cambia nada.
3. **Después Render:** *Environment* → `PROXY_SECRETO` con el mismo valor. Render reinicia la
   API y desde entonces solo cree la IP que llega con el secreto.

Al revés (primero Render), mientras el sitio no mande el secreto, todas las familias
compartirían un solo límite por conexión y podrían ver «demasiados intentos».

## Actualizaciones

- Cada fusión en `main` vuelve a desplegar Render y Cloudflare solos (unos minutos).
- Si el cambio trae migraciones: respaldo y `supabase db push` (guía `supabase-nube.md`).
- Una variable nueva se agrega en el panel que corresponda; nunca en el repositorio.

## Qué no hacer

- No pongas la clave secreta en Cloudflare ni en ningún `VITE_…` (quedaría dentro del sitio).
- No uses `supabase config push`.
- No desactives las cabeceras de seguridad para «arreglar» algo: avisa y se autoriza lo justo.

## Límites anotados

Tomados de la documentación oficial el 2026-10-21. Falta contrastarlos con el uso real en
cada panel (Render → *Billing → Monthly Included Usage*; Cloudflare → el proyecto →
*Metrics*; Supabase → *Usage*).

| Servicio | Límite relevante | Si se supera | Fuente |
|---|---|---|---|
| Render Free | Se duerme tras **15 min** sin tráfico; despertar ≈ **1 min**. **750 horas** de instancia por mes y por espacio de trabajo. Puede reiniciarse en cualquier momento | Sin horas: **suspende** los servicios Free hasta el mes siguiente. Sin ancho de banda (cifra no publicada) y sin tarjeta: también suspende | [render.com/docs/free](https://render.com/docs/free) |
| Cloudflare Pages | **500** compilaciones por mes, de a 1, máximo 20 min cada una; 20 000 archivos; 25 MiB por archivo | Sin compilaciones: el sitio publicado sigue, pero no se actualiza | [Pages limits](https://developers.cloudflare.com/pages/platform/limits/) |
| Cloudflare (funciones) | Las peticiones a `/api` cuentan como Workers: **100 000 por día** (se reinicia a las 00:00 UTC = 19:00 en Lima), 10 ms de CPU por petición | Error 1027 en `/api` hasta el reinicio | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Cloudflare Workers AI | **10 000 neuronas por día** (se reinicia a las 00:00 UTC); el asistente gasta unas 28 por pregunta | El asistente responde solo con sus botones hasta el reinicio | [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) |
| Supabase Free | Base de **500 MB**; 5 GB de salida; 1 GB de archivos; 50 000 usuarios activos por mes; 2 proyectos gratis | Más de 500 MB: la base queda en **solo lectura** (no se registra asistencia) | [Billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [Database size](https://supabase.com/docs/guides/platform/database-size) |
| Supabase Free | **Pausa** si hay poca actividad durante **7 días**; se puede restaurar desde el panel hasta 1 año después | El sistema deja de funcionar hasta restaurarlo (vacaciones: entrar al panel o usar el sistema al menos una vez por semana) | [Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing) |

Uso previsto: el ping externo mantiene Render despierto las 24 horas (720 a 744 h al mes,
dentro de las 750; las horas son por espacio de trabajo: otro
servicio Free en la misma cuenta suma). Como va directo a Render, no cuenta entre las 100 000 peticiones diarias
de `/api` en Cloudflare. Ese ping **no** consulta la base (`/api/v1/health` no toca
Supabase), así que no evita la pausa de Supabase: en clases la evita el uso diario; en
vacaciones hay que entrar al sistema o al panel al menos una vez por semana.

## Problemas conocidos

> Desde el 18-11-2026 (N-221), cuando el sitio no logra llegar a la API muestra «El sistema se
> está iniciando» con el botón **Iniciar el sistema**, que abre `/api/v1/iniciar-sistema`: la
> función del sitio redirige el navegador a `/api/v1/health` de Render y esa visita directa la
> despierta. Ya no hace falta copiar la dirección a mano; el ping de 24 horas se mantiene.

### La API responde 429 «Just a moment…» a través del sitio (05-11-2026)

- **Síntoma:** `https://<proyecto>.pages.dev/api/v1/health` (y cualquier `/api/*`) devuelve
  **429** con la página «Just a moment… Enable JavaScript and cookies» y la cabecera
  `cf-mitigated: challenge`, mientras `https://<servicio>.onrender.com/api/v1/health` responde
  200. En el navegador, el sistema no carga datos. Pasó el 04-11 y el 05-11 cerca de las 19:00
  de Lima y duró al menos 20 minutos; después volvió solo.
- **Causa:** Render pone su propio Cloudflare delante de cada servicio (no se puede
  desactivar en el plan gratuito) y a veces trata la llamada de la función de Pages como
  tráfico automatizado: le responde con un desafío (`cZone: <servicio>.onrender.com`) en vez
  de pasarla a la API. Un `fetch` del navegador no puede resolver ese desafío.
  **Comprobado el 06-11-2026:** el desafío aparece **mientras el servicio está dormido**; en
  cuanto Render despierta (una llamada directa a `/api/v1/health`, unos 20 s), el sitio vuelve a
  responder 200 de inmediato. Por eso importa mantener la API despierta (ping directo a Render)
  y, antes de usar el sistema, abrir primero esa dirección o el sitio unos minutos antes.
  Además, la **primera** llamada que llega desde la función de Pages a un servicio dormido recibe
  de Render un **429 «Too Many Requests»** propio (`x-render-routing: hibernate-rate-limited`):
  Render limita las peticiones que despiertan un servicio Free cuando vienen de IP compartidas,
  como las de Cloudflare Workers. Desde un navegador o desde GitHub (IP propias) la misma llamada
  despierta el servicio sin ese 429. El proxy también lo convierte en `api_no_disponible`
  («La API está despertando…», W13).
- **Qué hace el sistema:** la función de Pages (`frontend/despliegue/proxy.ts`) reintenta
  hasta tres veces con una pausa corta y, si el desafío persiste, responde con el error de la
  API (`api_no_disponible`, 502) para que la interfaz lo muestre como resultado incierto en
  vez de la página de Cloudflare. El ping de «Mantener activo» llama a Render directamente.
- **Qué hacer si pasa durante el trabajo:** abrir `https://<servicio>.onrender.com/api/v1/health`
  en una pestaña (despierta la API; tarda unos 20 s) y recargar el sitio; el escáner sigue
  encolando lecturas sin respuesta (F12b). Para una demostración, tener lista la pila local con
  datos ficticios.
- **Pendiente:** si se repite con frecuencia, las alternativas son un dominio propio para el
  sitio (no cambia la Cloudflare de Render) o que el navegador llame a Render directamente
  con CORS (cambia la decisión de mismo origen de la Base §12.1): se decide con la usuaria.
