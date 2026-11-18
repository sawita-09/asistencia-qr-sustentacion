# Activar el registro de familias (F11a)

Pasos de panel para que madres, padres y apoderados puedan crear su cuenta (Base §6.13,
N-97 a N-119). Nada de esto toca la base de datos: las migraciones van por la terminal.

> **Cuándo activarlo.** El registro se abre poniendo `TURNSTILE_SECRET_KEY` en Render (paso 3),
> **después de publicar F11b** (la bandeja «Solicitudes de apoderados»). Sin esa clave el
> sistema funciona con normalidad y el registro responde «no disponible por ahora» (N-119).

## 0. Migraciones (siempre antes de fusionar)

1. Respaldo de la base (§12.3).
2. `npx supabase db push --dry-run`: deben aparecer solo `20261107100000`,
   `20261107100100` y `20261107100200`.
3. `npx supabase db push`.
4. En el SQL Editor, comprueba que la limpieza diaria quedó programada (N-103):

   ```sql
   select jobname, schedule, active from cron.job order by jobname;
   ```

   Debe aparecer `asistencia-qr-limpieza-familias` con `0 8 * * *` (03:00 de Lima) y
   `active = true`, junto a `asistencia-qr-tareas-automaticas`.

## 1. Supabase: correo de activación y límite de envíos

1. **Authentication → Emails → Invite user:**
   - *Subject:* `Activa tu cuenta — Sistema de asistencia Alfonso Ugarte`
   - *Body:* el contenido completo de `supabase/templates/invitacion.html`. Tiene dos
     versiones, una para el personal y otra para las familias (N-106); se elige sola.
2. **Authentication → Rate Limits:** *emails sent per hour* = **20** (N-112). Protege el cupo
   diario de Brevo, que también usan las invitaciones del personal.
3. Prueba: invita a una persona del personal de prueba y revisa que el correo llegue con el
   asunto nuevo y el texto «Se creó una cuenta para ti».

## 2. Cloudflare Turnstile (CAPTCHA)

1. En el panel de Cloudflare (la misma cuenta de Pages): **Turnstile → Add widget**.
   - *Widget name:* `Asistencia QR — registro de familias`
   - *Hostnames:* `asistencia-qr-alfonso-ugarte.pages.dev`
   - *Widget mode:* `Managed`
2. Copia la **Site Key** (pública) y la **Secret Key** (secreta).
3. **Pages → el proyecto → Settings → Variables (Production):** crea
   `VITE_TURNSTILE_SITE_KEY` = la *Site Key*. Vuelve a desplegar el sitio (la clave se
   incluye al compilar).

## 3. Render (cuando F11b esté publicada)

**Environment:** crea `TURNSTILE_SECRET_KEY` = la *Secret Key* y despliega. Nunca la pongas
en Cloudflare Pages ni en el repositorio.

## 4. Comprobar

1. Abre `https://asistencia-qr-alfonso-ugarte.pages.dev/ingresar` → «Crear cuenta nueva».
   Debe verse la casilla «No soy un robot».
2. Si el registro responde «no disponible por ahora», falta la clave en Render (paso 3).
3. Los *Logs* de Render no deben mostrar IP, DNI ni teléfonos: solo `request_id`.

## 5. Antes de publicarlo a las familias

- El **aviso de privacidad** vigente es la versión `2026-11-18`, **aprobada por la Dirección**
  (N-115). Las anteriores fueron borradores y siguen en la base para saber qué aceptó cada
  apoderado. Un texto nuevo se carga con otra migración (nunca se edita el publicado). Dice que el
  personal puede escribir por **WhatsApp** al celular registrado (N-179); conviene usar un celular
  institucional.
- Quien **no es padre, madre ni tutor legal** (abuelos, tíos, hermanos mayores, otros) solo se
  aprueba con la **autorización escrita** de uno de ellos: quien aprueba marca la casilla y la
  institución guarda el documento (N-223).
- Avisa al personal: el docente, auxiliar o administrador que también es apoderado entra con
  su cuenta y usa **«Mi familia»**; no debe crear otra cuenta (ADR-14).
- Desde F13d, cada solicitud nueva deja un aviso en la **campana** del administrador y de cada
  auxiliar activo (N-181); la bandeja tiene cajas por estado y filtro por aula (N-182).
- Explica al administrador y a los auxiliares la bandeja **«Solicitudes de apoderados»**: antes
  de aprobar, confirmar que es el apoderado (que se presente, llamar a su celular registrado o
  comparar con la ficha de matrícula) y elegir cómo se verificó (N-120). El motivo de un rechazo
  o una revocación es interno: la familia no lo ve. Nadie aprueba su propia solicitud.
