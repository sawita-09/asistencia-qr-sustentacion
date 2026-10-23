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

3. *Apply*. Cuando termine, abre `https://<servicio>.onrender.com/api/v1/health`: debe
   responder `{"status":"ok", …}`. La primera vez de cada mañana puede tardar un minuto
   (el plan gratuito se duerme).
4. Revisa los *Logs*: líneas JSON con `request_id`, sin claves ni documentos. Si aparece
   `configuracion_incompleta`, la clave secreta no es la `sb_secret_…`. Si la compilación
   dice `No interpreter found for Python 3.13`, falta `PYTHON_VERSION` (la fija
   `render.yaml`; Render no permite que `uv` descargue Python).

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
   `URL_SITIO = https://<proyecto>.pages.dev`. El flujo «Mantener activo» despierta la API
   cada 10 minutos de lunes a viernes de 06:00 a 15:50 (hora de Lima).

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
| Supabase Free | Base de **500 MB**; 5 GB de salida; 1 GB de archivos; 50 000 usuarios activos por mes; 2 proyectos gratis | Más de 500 MB: la base queda en **solo lectura** (no se registra asistencia) | [Billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [Database size](https://supabase.com/docs/guides/platform/database-size) |
| Supabase Free | **Pausa** si hay poca actividad durante **7 días**; se puede restaurar desde el panel hasta 1 año después | El sistema deja de funcionar hasta restaurarlo (vacaciones: entrar al panel o usar el sistema al menos una vez por semana) | [Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing) |

Uso previsto: el ping de «Mantener activo» mantiene Render despierto unas 10 h por día
hábil (≈ 220 h al mes, dentro de las 750) y suma unas 60 peticiones diarias a `/api`, muy
por debajo de las 100 000. Ese ping **no** consulta la base (`/api/v1/health` no toca
Supabase), así que no evita la pausa de Supabase: en clases la evita el uso diario; en
vacaciones hay que entrar al sistema o al panel al menos una vez por semana.
