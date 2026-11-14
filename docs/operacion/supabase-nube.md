# Supabase en la nube: creación y configuración

> Para instalar todo el sistema en orden (cuentas, base, API, sitio, familias, avisos y
> datos), sigue la lista maestra [`puesta-en-marcha.md`](puesta-en-marcha.md).

Guía para crear el proyecto en Supabase (plan **Free**) y dejarlo igual de seguro que el
entorno local. La ejecuta la responsable del proyecto: usa contraseñas y claves que
**nunca** se pegan en chats, issues, commits ni capturas.

> Los nombres de los menús del panel de Supabase pueden cambiar con el tiempo. Si un
> nombre no coincide, busca la opción equivalente.

## 0. Antes de empezar

- Cuenta en <https://supabase.com> (puede ser con GitHub).
- Cuenta en Brevo con un **remitente verificado** (el correo que firmará las invitaciones).
- Un gestor de contraseñas (o un lugar seguro) para guardar: contraseña de la base de
  datos, clave secreta de Supabase y clave SMTP de Brevo.

## 1. Crear el proyecto

1. *New project* → plan **Free**.
2. **Nombre:** `asistencia-qr-alfonso-ugarte`.
3. **Región:** *South America (São Paulo)*.
4. **Database password:** usa una contraseña larga y aleatoria y **guárdala**: la pide la CLI.
5. Espera a que el proyecto termine de crearse.
6. Anota el **Project ref** (aparece en la URL: `https://supabase.com/dashboard/project/<ref>`).

## 2. Aplicar las migraciones (desde la terminal)

En la raíz del repositorio:

```bash
npx supabase login                       # abre el navegador para autorizar la CLI
npx supabase link --project-ref <ref>    # pide la contraseña de la base de datos
npx supabase db push                     # muestra las migraciones y pide confirmar
```

- **Nunca** pegues las migraciones en el SQL Editor: `db push` registra cuáles se
  aplicaron y la próxima vez solo envía las nuevas.
- **No uses `supabase config push`.** Subiría la configuración local (por ejemplo, la
  URL `http://127.0.0.1:5173`). La configuración de la nube se hace en el panel (paso 3).

## 3. Configuración en el panel

### 3.1 API de datos

- **Esquemas expuestos:** solo `api`. Quita `public` y `graphql_public`.
- Si existe la opción de exponer automáticamente las tablas nuevas, **desactívala**.
- Desactiva GraphQL si no se usa.

### 3.2 Autenticación

| Opción | Valor |
|---|---|
| Registro de usuarios nuevos (*Allow new users to sign up*) | **Desactivado** (el personal entra por invitación; los apoderados llegan en E3) |
| Proveedor *Email* | **Activado** (si se desactiva, nadie puede iniciar sesión) |
| Confirmar correo | Activado |
| Contraseña mínima | 8 caracteres, con letras y dígitos |
| Cambio de contraseña seguro | Activado |
| Cambio de correo seguro (*Secure email change*) | **Activado** (N-213): el enlace llega al correo actual y al nuevo, y el cambio se hace al abrir los dos |
| Duración del JWT | 3600 s (1 hora) |
| Vencimiento de los enlaces de correo (*Email OTP Expiration*) | **86400 s (24 horas)** (N-173): vale para invitaciones y para «olvidé mi contraseña»; cada enlace sigue siendo de un solo uso |
| *Site URL* | La URL pública del frontend (`https://<proyecto>.pages.dev`, ver `despliegue.md`). Mientras no esté desplegado: `http://127.0.0.1:5173` |
| *Redirect URLs* | `http://127.0.0.1:5173/**` y, cuando exista, `https://<dominio-del-frontend>/**` |

### 3.3 Plantillas de correo

> Desde D03 (20-10-2026) el enlace lleva un código de un solo uso
> (`{{ .RedirectTo }}?token_hash=…&type=…`), no la sesión. Si las plantillas de la nube son
> anteriores, actualízalas: los enlaces viejos ya no funcionan.

- **Invite user:**
  - asunto: «Invitación al sistema de asistencia — I. E. Alfonso Ugarte»;
  - cuerpo: el contenido de `supabase/templates/invitacion.html`.
- **Reset password:**
  - asunto: «Recuperar contraseña — Sistema de asistencia Alfonso Ugarte»;
  - cuerpo: el contenido de `supabase/templates/recuperacion.html`.
- **Change email address** (N-213, desde el 11-11-2026; sin ella el enlace del cambio de correo
  del apoderado no abre `/confirmar-correo` y el cambio no se completa):
  - asunto: «Confirma el cambio de correo — Sistema de asistencia Alfonso Ugarte»;
  - cuerpo: el contenido de `supabase/templates/cambio_correo.html`.

### 3.4 SMTP propio (Brevo)

En la configuración de SMTP de Auth activa *Custom SMTP*:

| Campo | Valor |
|---|---|
| Host | `smtp-relay.brevo.com` |
| Puerto | `587` |
| Usuario | El *login* SMTP que muestra Brevo (sección SMTP y API) |
| Contraseña | Una **clave SMTP** generada en Brevo (no la contraseña de tu cuenta) |
| Remitente | El correo verificado en Brevo |
| Nombre del remitente | `Asistencia — I. E. Alfonso Ugarte` |

Revisa también el límite de correos por hora de Auth; con SMTP propio se puede subir.

**Problema conocido (N-217): Hotmail y Outlook no reciben los correos.** Sin un dominio propio
verificado en Brevo, los mensajes salen con una dirección compartida (`…@…brevosend.com`). El 12
y el 13-11-2026 los enviados a casillas de Hotmail quedaron en «Sent» en el registro de Brevo
(sin «Delivered») y no llegaron ni a la bandeja ni a «no deseado»; a Gmail sí llegaron. Para
revisarlo: Brevo → Transactional → Logs. Mientras no haya correo institucional, el sistema
recomienda Gmail en sus pantallas. Cuando lo haya, dos salidas:

1. **Dominio verificado en Brevo** (la definitiva): autenticar el dominio del correo
   institucional con los registros DNS que indica Brevo y usar ese remitente.
2. **Servidor de correo de esa cuenta** (gratuita, no probada con este proyecto): si es una
   cuenta de Google, `smtp.gmail.com`, puerto `465`, usuario = la dirección completa y, como
   contraseña, una «contraseña de aplicación» (exige la verificación en dos pasos); tope de
   unos 500 correos por día. Anota antes los valores de Brevo para poder volver.

Después del cambio, prueba con «¿Olvidaste tu contraseña?» hacia una casilla de Hotmail y otra de
Gmail, y retira el aviso de `frontend/src/lib/avisoCorreo.ts`.

## 4. Verificar la seguridad

En el **SQL Editor** ejecuta el contenido de `supabase/verificaciones/seguridad.sql`.
Es de solo lectura. **Todas las filas deben mostrar `ok = true`.** Si alguna da `false`,
no continúes y revísalo.

## 5. Primer administrador

Sigue `docs/operacion/primer-administrador.md`: invita a la persona desde
*Authentication → Users*, copia su id y ejecuta `app.crear_primer_administrador(...)` en el
SQL Editor.

## 6. Conectar el entorno local a la nube (prueba de invitación real)

En tu equipo, sin compartir los valores con nadie:

- `backend/.env`:
  - `SUPABASE_URL=https://<ref>.supabase.co`;
  - `SUPABASE_PUBLISHABLE_KEY` = la clave publicable;
  - `SUPABASE_SECRET_KEY` = la clave secreta;
  - `FRONTEND_URL=http://127.0.0.1:5173`.
- `frontend/.env.local`:
  - `VITE_SUPABASE_URL=https://<ref>.supabase.co`;
  - `VITE_SUPABASE_PUBLISHABLE_KEY` = la clave publicable.

Reinicia el backend y el frontend. Ingresa como administradora, invita a una persona con
un correo real tuyo y comprueba que:

1. el correo llega (revisa spam), en español, desde el remitente de Brevo;
2. el enlace abre `http://127.0.0.1:5173/activar` y permite crear la contraseña;
3. la persona ingresa con su contraseña nueva.

Para volver a trabajar en local, restaura los valores locales en ambos archivos.

## 7. Mantener el proyecto activo

El plan Free pausa los proyectos sin actividad durante varios días. Mientras se desarrolla,
basta con usarlo. Antes del piloto se configurará un ping programado y el respaldo diario
(Base Maestra §12).
