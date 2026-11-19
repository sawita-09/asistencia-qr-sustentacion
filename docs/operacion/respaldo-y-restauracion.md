# Respaldo y restauración

Base Maestra §12.3 · RNF-11 · caso de campo C-10.

El plan gratuito de Supabase no garantiza respaldos descargables: el respaldo lo saca la
institución. Esta guía dice cómo sacarlo, cómo restaurarlo y qué **no** viene dentro del respaldo
y hay que rehacer a mano. Se probó el 18-11-2026 (resultado al final).

> El respaldo contiene **datos personales de menores**. Nunca va al repositorio ni a un servicio
> externo. Se guarda en una carpeta privada y, si sale de la PC, cifrado.

## 1. Sacar el respaldo

Requiere la CLI con sesión (`npx supabase login`) y el proyecto enlazado.

```bash
R=~/respaldo-$(date +%F)
mkdir -p $R && chmod 700 $R
npx supabase db dump --linked -f $R/roles.sql --role-only
npx supabase db dump --linked -f $R/esquema.sql
npx supabase db dump --linked -f $R/datos.sql --use-copy --data-only
chmod 600 $R/*.sql
```

Comprobar sin abrir el archivo (deben salir 64 tablas de `app` y las de `auth`):

```bash
grep -o '^COPY "[a-z_]*"' $R/datos.sql | sort | uniq -c
```

Para llevarlo a otro disco, cifrarlo:

```bash
tar -C ~ -cz $(basename $R) | gpg --symmetric --cipher-algo AES256 -o $R.tar.gz.gpg
```

**Frecuencia:** la Base pide uno diario a cargo del CIST. Mientras eso no exista, como mínimo
uno por semana durante las clases, uno antes de cada `db push` y uno al cerrar el año.

## 2. Restaurar

En un proyecto de Supabase **nuevo y vacío** (o en una pila local sin migraciones). El orden
importa:

```bash
psql "$URL" -f $R/roles.sql
psql "$URL" -f $R/esquema.sql
psql "$URL" -f $R/datos.sql
```

`datos.sql` desactiva los disparadores mientras carga (`session_replication_role = replica`),
por eso la auditoría inmutable no estorba.

## 3. Lo que el respaldo no trae

La prueba mostró cuatro cosas que quedan fuera y hay que rehacer después de restaurar:

1. **Las seis tareas programadas (`pg_cron`).** Sin ellas no hay cierre automático, alertas,
   despacho de avisos ni limpiezas. Se vuelven a crear con las mismas líneas de las migraciones:

   ```sql
   select cron.schedule('asistencia-qr-tareas-automaticas', '*/5 * * * *', 'select app.tareas_automaticas_cron()');
   select cron.schedule('asistencia-qr-limpieza-familias', '0 8 * * *', 'select app.limpiar_familias()');
   select cron.schedule('asistencia-qr-limpieza-avisos', '15 8 * * *', 'select app.limpiar_avisos()');
   select cron.schedule('asistencia-qr-despacho-avisos', '* * * * *', 'select app.despacho_avisos_cron()');
   select cron.schedule('asistencia-qr-almacenamiento', '45 8 * * *', 'select app.avisar_almacenamiento()');
   select cron.schedule('asistencia-qr-alertas', '30 1 * * *', 'select app.alertas_cron()');
   ```

   Comprobar: `select count(*) from cron.job;` debe dar 6.
2. **Los secretos del despacho de avisos** (`vault.secrets`, nombres `despacho_avisos_%`):
   repetir el paso de `web-push.md` que los guarda.
3. **El historial de migraciones** (`supabase_migrations`). Sin él, `db push` querría aplicar todo
   otra vez. Marcar las migraciones como aplicadas:
   `npx supabase migration repair --status applied <versión…>` y comprobar con
   `npx supabase migration list`.
4. **La configuración del proyecto que no vive en la base:** plantillas y SMTP de Auth, URL del
   sitio, la función `despacho-avisos` y las variables de Render y Cloudflare (`supabase-nube.md`
   y `despliegue.md`). En un proyecto nuevo cambian la URL y las claves.

Los enlaces de un solo uso que estaban pendientes (invitaciones o recuperaciones sin usar) pueden
no cargarse si la versión de Auth del destino es distinta: se vuelven a enviar.

## 4. Comprobar

- Conteo de filas por tabla igual al del respaldo.
- `supabase/verificaciones/seguridad.sql`: todas las filas `ok = true`.
- `select count(*) from cron.job;` → 6.
- Ingresar con una cuenta de administrador y abrir un día con asistencia.

## 5. Registro de restauraciones de prueba

| Fecha | Dónde | Respaldo | Tiempo | Resultado |
|---|---|---|---|---|
| 18-11-2026 | Pila local vacía (base y Auth), en la PC de la responsable | 89 de 89 migraciones en la nube; `datos.sql` de 0,45 MB, 90 tablas, 1197 filas | Respaldo: 2 min 26 s. Carga: menos de 5 s. Objetivo: 4 h | 1195 de 1197 filas: faltaron 2 enlaces de un solo uso por la versión local de Auth. 64 tablas, 171 funciones de `api`, 251 de `app` y 23 disparadores, igual que una base migrada desde cero. `seguridad.sql`: 12 de 12. Faltaban las 6 tareas de `pg_cron`, los secretos y el historial de migraciones (sección 3); las tareas se recrearon y quedaron 6. **No se probó** ingresar a la aplicación sobre la base restaurada ni restaurar en un proyecto nuevo de la nube |
