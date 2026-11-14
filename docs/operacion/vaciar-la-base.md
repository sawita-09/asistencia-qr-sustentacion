# Vaciar la base de la nube antes del piloto

Para empezar la **prueba piloto** sin los datos de prueba (estudiantes, asistencia y cuentas
cargados durante el desarrollo). Se vacía la base **en el mismo proyecto** de Supabase: las
direcciones y las claves no cambian, así que Render, Cloudflare Pages y la función de avisos
siguen configurados (decisión de la responsable, 10-11-2026).

> **No se deshace.** Se hace una sola vez, con el respaldo del paso 1 guardado, y lo ejecuta la
> responsable. Ensayado el 10-11-2026 contra una base local con la CLI 2.121.0 (`--db-url`), que
> usa el mismo procedimiento que `--linked`; en la nube todavía no se ha ejecutado.

## Qué se borra y qué queda

| Se borra | Se conserva |
|---|---|
| Todas las cuentas de Auth (personal y familias) y sus sesiones | El proyecto, su dirección y sus claves |
| Estudiantes, aulas, años, horarios, calendario, asistencia, justificaciones, carnets, incidencias, alertas y auditoría | Los secretos de Vault (`despacho_avisos_url` y `despacho_avisos_token`) |
| Suscripciones de avisos de los celulares (cada familia los activa de nuevo) | Las seis tareas programadas (`pg_cron`), que las migraciones vuelven a declarar |
| | Los datos de la institución que trae la migración (nombre, número, código modular, DRE, UGEL) |

Los carnets impresos antes del vaciado **dejan de servir**: sus credenciales ya no existen.

## Pasos

Todos desde la raíz del repositorio, con `main` al día y desplegado, y con la CLI enlazada al
proyecto (`npx supabase link --project-ref <ref>`; pide la contraseña de la base).

### 1. Respaldo (obligatorio)

```bash
R=~/respaldo-antes-del-piloto
mkdir -p $R && chmod 700 $R
npx supabase db dump --linked -f $R/roles.sql --role-only
npx supabase db dump --linked -f $R/esquema.sql
npx supabase db dump --linked -f $R/datos.sql --use-copy --data-only
chmod 600 $R/*.sql
```

La carpeta queda **fuera del repositorio**. `datos.sql` debe traer las tablas de `app` (64) y las
de `auth`. Comprobarlo sin abrir el archivo:

```bash
grep -o '^COPY "[a-z_]*"' ~/respaldo-antes-del-piloto/datos.sql | sort | uniq -c
```

El respaldo contiene **datos personales de menores**: no va al repositorio ni a ningún servicio
externo. Cuando el piloto lleve una semana sin necesitarlo, se destruye
(`shred -u ~/respaldo-antes-del-piloto/*.sql`).

### 2. Vaciar

```bash
npx supabase db reset --linked --no-seed
```

La CLI pregunta `Do you want to reset the remote database?`: responder `y`. Borra los esquemas
propios y los datos de Auth, y aplica otra vez todas las migraciones. Al terminar:

```bash
npx supabase migration list        # la columna local y la remota deben coincidir en todas las filas
```

### 3. Primer administrador

Seguir [`primer-administrador.md`](primer-administrador.md): crear el usuario en
*Authentication → Users* y ejecutar `app.crear_primer_administrador` en el *SQL Editor*.

### 4. Comprobar lo que debía conservarse

En el *SQL Editor*:

```sql
select name from vault.secrets where name like 'despacho_avisos_%' order by name;   -- dos filas
select jobname from cron.job order by jobname;                                       -- seis filas
select count(*) from auth.users;                                                     -- 1
select count(*) from app.estudiante;                                                 -- 0
```

Si faltara un secreto de Vault, se vuelve a crear con el paso 4 de [`web-push.md`](web-push.md).

### 5. Cargar los datos del piloto

Fase F de [`puesta-en-marcha.md`](puesta-en-marcha.md), en ese orden: institución, personal, año y
aulas (activar el año), calendario, horarios, asignaciones docentes, nóminas y carnets.

### 6. En cada equipo que ya usó el sistema

Abrir el sitio y pulsar **Cerrar sesión / cambiar operador** (limpia la cuenta recordada y la cola
del escáner sin conexión de la cuenta anterior), y volver a ingresar con la cuenta nueva.

## Registro

| Fecha | Quién | Respaldo (tamaño de `datos.sql`) | Resultado |
|---|---|---|---|
| 11-11-2026, hacia las 22:03 (Lima) | La responsable | 1,2 MB (respaldo de las 21:59) | Base vacía; `migration list` 81 de 81 (local = remota) y la API responde 200 a una consulta que pasa por el esquema `api` |

## Resultado del ensayo local (10-11-2026)

| Dato | Antes | Después del vaciado |
|---|---|---|
| Cuentas de Auth | 5 | 0 |
| Estudiantes | 19 | 0 |
| Secretos de Vault | 2 | 2 |
| Tareas programadas | 6 | 6 |
| Migraciones aplicadas | 77 | 77 |
| Funciones del esquema `api` | 165 | 165 |

Después se creó el primer administrador, ingresó y la API respondió (`/sesion/yo`,
`/institucion` con los datos de la institución y `/anios` vacío). Contra una base sin TLS la
dirección necesita `?sslmode=disable`; en la nube no hace falta.
