# Activar los avisos al celular (F11e, Web Push)

Pasos de nube para que las familias reciban avisos de ingreso, faltas, salidas y
correcciones (Base §6.13, §9.6, N-08, N-145 a N-165). Sirve igual para el proyecto de
prueba y para el **proyecto definitivo de la institución**: en un proyecto nuevo se hacen
todos los pasos, con claves nuevas.

> **Orden seguro.** Se puede fusionar y hacer `db push` antes de configurar nada: sin la
> clave pública en Render, «Mi familia» dice «Los avisos al celular todavía no están
> disponibles»; sin los secretos de Vault, la tarea de cada minuto no llama a nadie. Nada
> falla.

> **Secretos.** La clave **privada** VAPID y el token del despacho no van al repositorio,
> ni a Render, ni a capturas, ni a un chat. Los comandos de esta guía los copian al
> portapapeles **sin mostrarlos en pantalla**.

**Portapapeles.** Los comandos usan `wl-copy` (Linux con Wayland, como el equipo de
desarrollo). En Linux con X11 cambia `wl-copy` por `xclip -selection clipboard`; en macOS,
por `pbcopy`. Para vaciar el portapapeles después: `wl-copy --clear`.

Todos los comandos se ejecutan **desde la carpeta raíz del repositorio**
(`Registro_de_Asistencia_QR`).

## 0. Migraciones (siempre antes de fusionar)

1. Respaldo de la base (§12.3).
2. Comprueba a qué proyecto apunta la terminal (debe ser el que vas a configurar):

   ```bash
   cat supabase/.temp/project-ref; echo
   ```

   En un proyecto nuevo, primero: `npx supabase link --project-ref <ref-del-proyecto>`.
3. Revisa y aplica:

   ```bash
   npx supabase db push --dry-run   # en este paso de F11e: solo 20261111100000 y 20261111100100
   npx supabase db push
   ```

   (En un proyecto nuevo aparecen **todas** las migraciones: es lo esperado.)
4. En el SQL Editor:

   ```sql
   select jobname, schedule, active from cron.job order by jobname;
   ```

   Debe aparecer `asistencia-qr-despacho-avisos` con `* * * * *` y `active = true`.

## 1. Límites del plan gratuito (Base §12)

En el panel de Supabase, **Usage → Edge Function Invocations**, anota el límite vigente:

| Fecha | Proyecto | Límite de invocaciones al mes | Quién lo verificó |
|---|---|---|---|
| 2026-10-23 | prueba (`pkhmbjqjwkrmcacdwsnr`) | **500 000** (cuenta cada invocación, responda lo que responda) | Sahori Castro |

La función solo se llama si hay avisos pendientes, de 06:00 a 20:00 (N-160): como máximo
unas 840 veces al día. Aun en el peor caso (840 × 31 ≈ 26 000 al mes) se usa alrededor del
**5 %** del límite.

## 2. Claves VAPID y token del despacho (en tu equipo)

**2.1 Generar el archivo.** Copia el bloque completo y ejecútalo **una sola vez**. Los
paréntesis hacen que `umask 077` (solo tú puedes leer el archivo) valga únicamente para este
bloque y no cambie la configuración de tu terminal:

```bash
(
  umask 077
  cd supabase/functions/despacho-avisos
  deno eval --config deno.json \
    "import w from 'web-push'; const k = w.generateVAPIDKeys(); console.log('VAPID_PUBLIC_KEY=' + k.publicKey); console.log('VAPID_PRIVATE_KEY=' + k.privateKey)" \
    > ~/despacho-avisos.env
  echo "DESPACHO_TOKEN=$(openssl rand -hex 32)" >> ~/despacho-avisos.env
  echo "VAPID_SUBJECT=mailto:TU_CORREO" >> ~/despacho-avisos.env
)
```

Si lo ejecutas dos veces, el archivo queda con líneas repetidas: bórralo
(`rm ~/despacho-avisos.env`) y ejecuta el bloque otra vez.

**2.2 Poner el correo de contacto** (N-165; el de la institución cuando exista). Cambia
`correo@ejemplo.com` por el correo real:

```bash
sed -i 's/TU_CORREO/correo@ejemplo.com/' ~/despacho-avisos.env
```

**2.3 Comprobar el archivo sin ver las claves:**

```bash
stat -c '%a' ~/despacho-avisos.env          # debe decir 600
grep -o '^[A-Z_]*=' ~/despacho-avisos.env   # deben salir las 4 líneas de abajo
grep -c 'TU_CORREO' ~/despacho-avisos.env   # debe decir 0
grep -o '^[A-Z_]*=' ~/despacho-avisos.env | sort | uniq -d   # no debe mostrar nada
```

Las 4 líneas: `VAPID_PUBLIC_KEY=`, `VAPID_PRIVATE_KEY=`, `DESPACHO_TOKEN=` y
`VAPID_SUBJECT=`, **una vez cada una**. Si el último comando muestra alguna, se ejecutó un
`echo … >>` dos veces: borra el archivo y vuelve a 2.1 (todavía no se cargó nada), o deja
solo la última línea de cada clave si ya hiciste el paso 3 (es la que tomó Supabase).

> Las claves de un proyecto **no se reutilizan** en otro: para el proyecto de la institución
> se genera un archivo nuevo (puedes llamarlo `~/despacho-avisos-institucion.env` y usar
> ese nombre en todos los comandos).

## 3. Secretos y despliegue de la Edge Function

**3.1 Cargar los secretos y desplegar:**

```bash
npx supabase secrets set --env-file ~/despacho-avisos.env
npx supabase functions deploy despacho-avisos --no-verify-jwt
```

- `--no-verify-jwt`: la función no recibe usuarios; solo acepta el token compartido con
  `pg_cron` (también está en `supabase/config.toml`).
- La función usa la clave `service_role` que Supabase le da por defecto. Si el proyecto ya
  **desactivó las claves antiguas**, agrega al archivo una línea `CLAVE_SECRETA=sb_secret_…`
  (la clave secreta del proyecto) y repite `secrets set`.

**3.2 Comprobar:**

```bash
npx supabase secrets list            # deben estar DESPACHO_TOKEN, VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY y VAPID_SUBJECT
npx supabase functions list          # despacho-avisos: ACTIVE, verify_jwt false
curl -s -X POST "https://$(cat supabase/.temp/project-ref).supabase.co/functions/v1/despacho-avisos"; echo
```

El último comando debe responder `{"error":"no_autorizado"}`: la función está arriba y
rechaza a quien no trae el token. `secrets list` muestra solo huellas (*digest*), nunca los
valores.

## 4. Vault: dirección y token para `pg_cron`

`pg_cron` (la tarea de cada minuto) necesita dos datos para despertar a la función: su
dirección y el token. Se guardan en Vault, la caja fuerte de Supabase.

En el panel: **Project Settings → Vault** (o *Integrations → Vault*) → **Add new secret**,
dos veces. Usa el formulario del panel y no el SQL Editor, para que el token no quede en el
historial de consultas.

**4.1 Secreto `despacho_avisos_url`.** Copia la dirección al portapapeles:

```bash
echo -n "https://$(cat supabase/.temp/project-ref).supabase.co/functions/v1/despacho-avisos" | wl-copy
```

En Vault: **Name** = `despacho_avisos_url`, **Secret** = pegar (Ctrl+V). Sin descripción.

**4.2 Secreto `despacho_avisos_token`.** Copia el token sin mostrarlo:

```bash
grep '^DESPACHO_TOKEN=' ~/despacho-avisos.env | tail -n1 | cut -d= -f2- | tr -d '\n' | wl-copy
```

En Vault: **Name** = `despacho_avisos_token`, **Secret** = pegar (Ctrl+V). Después:

```bash
wl-copy --clear
```

Los nombres deben ser exactamente esos (minúsculas y guion bajo).

**4.3 Comprobar** en el SQL Editor (solo muestra los nombres, nunca los valores):

```sql
select name from vault.secrets where name like 'despacho_avisos_%' order by name;
```

Deben salir 2 filas: `despacho_avisos_token` y `despacho_avisos_url`.

## 5. Render: la clave pública

**5.1 Copiar la clave pública** (es pública: puede verse, pero así no se escribe mal):

```bash
grep '^VAPID_PUBLIC_KEY=' ~/despacho-avisos.env | tail -n1 | cut -d= -f2- | tr -d '\n' | wl-copy
```

**5.2** En Render: el servicio de la API → **Environment** → **Add Environment Variable**:
**Key** = `VAPID_PUBLIC_KEY`, **Value** = pegar. **Save changes** y espera el redeploy.

**5.3 Comprobar:** con una cuenta de apoderado, «Mi familia» muestra **Avisos en este
celular → Activar avisos** (si dice «todavía no están disponibles», la variable no llegó).

## 6. Comprobar que el despacho corre

En `cron.job_run_details`, `pg_cron` solo anota si la tarea se ejecutó: `succeeded` con
`1 row` significa que corrió sin errores. **No muestra lo que decidió la tarea.** Para eso:

**6.1 ¿La tarea corre cada minuto?**

```sql
select status, return_message, start_time
  from cron.job_run_details
 where jobid = (select jobid from cron.job where jobname = 'asistencia-qr-despacho-avisos')
 order by start_time desc limit 5;
```

Esperado: `succeeded` y `1 row`, un registro por minuto.

**6.2 ¿Qué decide ahora?** Ejecuta la tarea una vez a mano (hace exactamente lo mismo que
`pg_cron` cada minuto):

```sql
select app.despacho_avisos_cron();
```

| Respuesta | Significa |
|---|---|
| `fuera_de_horario` | Antes de las 06:00 o desde las 20:00 de Lima: no envía (N-160) |
| `sin_pendientes` | En horario y sin avisos por enviar: todo listo |
| `sin_configurar` | Hay avisos por enviar pero falta un secreto de Vault o su nombre está mal (paso 4) |
| `invocada` | Había avisos y llamó a la función |

**6.3 ¿La función respondió?** Después de un `invocada`:

```sql
select status_code, created from net._http_response order by created desc limit 5;
```

`200` es lo esperado; `401` significa que el token de Vault no es el mismo que el de la
función (repite 4.2). En **Edge Functions → despacho-avisos → Logs** cada llamada registra
solo conteos (`reclamadas`, `enviadas`…), nunca destinos ni nombres.

## 7. Prueba con celulares reales

Con una cuenta de apoderado **autorizada por la institución** y un vínculo aprobado:

1. **Android (Chrome):** entra al sitio, «Mi familia» → **Activar avisos** → permitir.
   (Brave trae los avisos apagados: el sistema explica cómo activarlos o usar Chrome.)
2. **iPhone (iOS 16.4 o más):** Safari → Compartir → **Agregar a inicio**; abre el sitio
   desde ese ícono, ingresa y activa los avisos (N-162).
3. **Entre las 06:00 y las 20:00**, el auxiliar registra el ingreso del estudiante: el aviso
   debe llegar en un minuto, con solo el nombre de pila (N-156). Tócalo: abre la asistencia
   de ese día (N-161).
4. Prueba también una salida, una falta al cierre y una justificación (corrección).
5. **Cerrar sesión** en el celular: los avisos siguientes ya no deben llegar (N-159).
6. Al terminar, si el vínculo era solo de prueba, retíralo desde «Mi familia» (**Dejar de
   ser apoderado**).

Si un aviso no llega: 6.2 debe decir `invocada` y 6.3 `200`; en los *Logs* de la función,
`enviadas` debe ser mayor que 0. Anota en `docs/avances/F11e-web-push.md` qué celulares y
navegadores se probaron.

## 8. Al terminar

Borra el archivo de secretos, o guárdalo en un gestor de contraseñas y bórralo del disco:

```bash
shred -u ~/despacho-avisos.env
```

Si se pierde, no pasa nada grave: se generan claves nuevas (pasos 2 a 5) y cada familia
vuelve a tocar **Activar avisos**.

## Apagar los avisos (si hiciera falta)

Borra el secreto `despacho_avisos_token` de Vault: la tarea pasa a `sin_configurar` y no se
envía nada; los avisos pendientes vencen a las 12 horas (N-151). Para volver, crea el
secreto otra vez con el mismo token (paso 4.2).
