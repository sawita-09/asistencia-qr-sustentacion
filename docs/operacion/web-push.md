# Activar los avisos al celular (F11e, Web Push)

Pasos de nube para que las familias reciban avisos de ingreso, faltas, salidas y
correcciones (Base §6.13, §9.6, N-08, N-145 a N-165). Las migraciones van por la terminal;
lo demás son secretos, un despliegue y una variable de Render.

> **Orden seguro.** Se puede fusionar y hacer `db push` antes de configurar nada: sin la
> clave pública en Render, «Mi familia» dice «Los avisos al celular todavía no están
> disponibles»; sin los secretos de Vault, la tarea de cada minuto no llama a nadie
> (`sin_configurar`). Nada falla.

> **Secretos.** La clave **privada** VAPID y el token del despacho no van al repositorio,
> ni a Render, ni a capturas. Guarda los archivos con `chmod 600` y bórralos cuando estén
> cargados (o guárdalos en un gestor de contraseñas).

## 0. Migraciones (siempre antes de fusionar)

1. Respaldo de la base (§12.3).
2. `npx supabase db push --dry-run`: deben aparecer solo `20261111100000`
   (suscripción) y `20261111100100` (programación del despacho).
3. `npx supabase db push`.
4. En el SQL Editor:

   ```sql
   select jobname, schedule, active from cron.job order by jobname;
   ```

   Debe aparecer `asistencia-qr-despacho-avisos` con `* * * * *` y `active = true`.

## 1. Límites del plan gratuito (Base §12)

En el panel de Supabase, **Settings → Usage / Billing**, anota aquí el límite vigente de
invocaciones de **Edge Functions** del plan Free y la fecha en que lo miraste:

| Fecha | Límite de invocaciones al mes | Quién lo verificó |
|---|---|---|
| 2026-10-23 | **500 000** (cuenta cada invocación, responda lo que responda) | Sahori Castro, en el panel (*Usage → Edge Function Invocations*) |

La función solo se llama si hay avisos pendientes, de 06:00 a 20:00 (N-160): como máximo
unas 840 veces al día, normalmente muchas menos. Aun en el peor caso (840 × 31 ≈ 26 000 al
mes) se usa alrededor del **5 %** del límite. El panel muestra el uso por día; se actualiza
cada hora.

## 2. Claves VAPID y token del despacho (en tu equipo)

Desde la raíz del repositorio:

```bash
umask 077
cd supabase/functions/despacho-avisos
deno eval --config deno.json \
  "import w from 'web-push'; const k = w.generateVAPIDKeys(); console.log('VAPID_PUBLIC_KEY=' + k.publicKey); console.log('VAPID_PRIVATE_KEY=' + k.privateKey)" \
  > ~/despacho-avisos.env
echo "DESPACHO_TOKEN=$(openssl rand -hex 32)" >> ~/despacho-avisos.env
echo "VAPID_SUBJECT=mailto:TU_CORREO" >> ~/despacho-avisos.env   # N-165: tu correo por ahora
cd ../../..
```

Abre `~/despacho-avisos.env` con un editor y reemplaza `TU_CORREO`. No lo muestres en
pantalla compartida.

## 3. Secretos y despliegue de la Edge Function

```bash
npx supabase secrets set --env-file ~/despacho-avisos.env
npx supabase functions deploy despacho-avisos --no-verify-jwt
```

- `--no-verify-jwt`: la función no recibe usuarios; solo acepta el token compartido con
  `pg_cron` (también está en `supabase/config.toml`).
- La función usa la clave `service_role` que Supabase le da por defecto. Si el proyecto ya
  **desactivó las claves antiguas**, agrega también `CLAVE_SECRETA=sb_secret_…` al archivo
  y repite `secrets set`.
- Comprueba: **Edge Functions → despacho-avisos** debe figurar desplegada. Una llamada sin
  token responde 401 (`no_autorizado`).

## 4. Vault: dirección y token para `pg_cron`

En el panel: **Project Settings → Vault** (o *Integrations → Vault*), **Add new secret**:

| Nombre | Valor |
|---|---|
| `despacho_avisos_url` | `https://<ref>.supabase.co/functions/v1/despacho-avisos` |
| `despacho_avisos_token` | el mismo `DESPACHO_TOKEN` del archivo |

Usa el formulario del panel y no el SQL Editor, para que el token no quede en el historial
de consultas.

## 5. Render: la clave pública

**Environment** del servicio → `VAPID_PUBLIC_KEY` = el valor de `VAPID_PUBLIC_KEY` del
archivo (es pública). Guarda y espera el redeploy. Comprueba con una sesión de familia que
«Mi familia» muestra **Avisos en este celular → Activar avisos**.

Después, borra `~/despacho-avisos.env` o muévelo a tu gestor de contraseñas.

## 6. Comprobar que el despacho corre

En el SQL Editor (solo lectura):

```sql
select status, return_message, start_time
  from cron.job_run_details
 where jobid = (select jobid from cron.job where jobname = 'asistencia-qr-despacho-avisos')
 order by start_time desc limit 5;
```

`return_message` debe ser `sin_pendientes`, `fuera_de_horario` o, cuando haya avisos,
`invocada`. Si dice `sin_configurar`, revisa los dos nombres de Vault (paso 4). En
**Edge Functions → despacho-avisos → Logs** cada llamada registra solo conteos (nunca
destinos ni nombres).

## 7. Prueba con celulares reales

Con una cuenta de familia de prueba **autorizada por la institución** (vínculo aprobado):

1. **Android (Chrome):** entra al sitio, «Mi familia» → **Activar avisos** → permitir.
2. **iPhone (iOS 16.4 o más):** Safari → Compartir → **Agregar a inicio**; abre el sitio
   desde ese ícono, ingresa y activa los avisos (N-162).
3. El auxiliar registra el ingreso del estudiante: el aviso debe llegar en un minuto,
   con solo el nombre de pila (N-156). Tócalo: abre la asistencia de ese día (N-161).
4. Prueba también una salida, una falta al cierre y una justificación (corrección).
5. **Cerrar sesión** en el celular: los avisos siguientes ya no deben llegar (N-159).

Anota en `docs/avances/F11e-web-push.md` qué celulares y navegadores se probaron.

## Apagar los avisos (si hiciera falta)

Borra el secreto `despacho_avisos_token` de Vault: la tarea pasa a `sin_configurar` y no se
envía nada; los avisos pendientes vencen a las 12 horas (N-151). Para volver, crea el
secreto otra vez con el mismo token.
