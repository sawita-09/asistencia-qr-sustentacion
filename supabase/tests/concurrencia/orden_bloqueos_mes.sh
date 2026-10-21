#!/usr/bin/env bash
# Orden único de los bloqueos del mes (segunda revisión de la auditoría, 20-10-2026):
# el cierre mensual con alcance de secundaria y una excepción de calendario de toda la
# institución sobre ese mes, a la vez, no se bloquean mutuamente (deadlock).
#
# Escenario determinista: dos aulas cuyo orden por id es el inverso de su orden por
# grado. Una tercera sesión retiene el bloqueo del mes de la primera aula (por grado)
# para que el cierre mensual y el calendario lleguen en el orden que antes producía el
# deadlock (el calendario bloqueaba por id y el cierre por grado y sección).
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/orden_bloqueos_mes.sh
# Requiere una base sin año que abarque el mes anterior (npm run db:test:aislado la prepara) y psql.
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

if [[ "$("${PSQL[@]}" -c "select count(*) from app.anio_escolar where daterange(inicio, fin, '[]') @> (date_trunc('month', app.fecha_escolar()) - interval '1 month')::date")" != "0" ]]; then
  echo "OMITIDA (no aprobada): la base ya tiene un año escolar que abarca el mes anterior."
  exit 2
fi

# Primera por grado (1.º) y última por id; segunda por grado (2.º) y primera por id.
A1="ffffffff-0000-4000-8000-0000000000a1"
A2="00000000-0000-4000-8000-0000000000a2"

read -r X1 S1 X2 S2 < <("${PSQL[@]}" <<'SQL'
with u as (
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'concurrencia.orden.' || n || '.' || gen_random_uuid() || '@prueba.local', '', now(), now(), now(), '{}', '{}'
    from generate_series(1, 2) n
  returning id
), c as (
  insert into app.cuenta (id, tipo, nombres, apellidos) select id, 'PERSONAL', 'Prueba', 'Orden' from u returning id
), r as (
  insert into app.cuenta_rol (cuenta_id, rol) select id, 'ADMIN' from c returning cuenta_id
), s as (
  insert into auth.sessions (id, user_id, created_at, updated_at)
  select gen_random_uuid(), cuenta_id, now(), now() from r returning id, user_id
)
select string_agg(user_id || ' ' || id, ' ' order by user_id) from s;
SQL
)

# Año EN_CIERRE que va del primer al último día del mes anterior, con las dos aulas.
read -r ANIO MES D1 < <("${PSQL[@]}" <<SQL
with p as (select (date_trunc('month', app.fecha_escolar()) - interval '1 month')::date as mes,
                  (date_trunc('month', app.fecha_escolar()) - interval '1 day')::date as fin),
a as (insert into app.anio_escolar (anio, inicio, fin, estado) select extract(year from mes)::int, mes, fin, 'EN_CIERRE' from p returning id),
x as (insert into app.aula (id, anio_id, grado, seccion) select v.id, a.id, v.grado, 'Q' from a, (values ('$A1'::uuid, 1), ('$A2'::uuid, 2)) v(id, grado) returning id)
select (select id from a) || ' ' || (select mes from p) || ' '
       || (select d::date from p, generate_series(p.mes, p.mes + 6, interval '1 day') d where extract(isodow from d) <= 5 limit 1)
  from (select count(*) from x) xx;
SQL
)

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
delete from app.aviso_interno where referencia ->> 'aula_id' in ('$A1', '$A2');
delete from app.cierre_mensual_fila where cierre_id in (select id from app.cierre_mensual where aula_id in ('$A1', '$A2'));
delete from app.cierre_mensual where aula_id in ('$A1', '$A2');
delete from app.calendario_excepcion where anio_id = '$ANIO';
delete from app.aula where id in ('$A1', '$A2');
delete from app.anio_escolar where id = '$ANIO';
delete from app.operacion_idempotente where actor_id in ('$X1', '$X2');
delete from app.sesion_actividad where cuenta_id in ('$X1', '$X2');
delete from app.cuenta_rol where cuenta_id in ('$X1', '$X2');
delete from app.cuenta where id in ('$X1', '$X2');
delete from auth.sessions where user_id in ('$X1', '$X2');
delete from auth.users where id in ('$X1', '$X2');
SQL
  rm -f /tmp/concurrencia_orden_*.log
}
trap limpiar EXIT

como() {  # $1 actor, $2 sesión, $3 SQL
  "${PSQL[@]}" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated', 'session_id', '$2')::text, true);
set local role authenticated;
$3;
commit;
SQL
}

# La tercera sesión retiene el mes de la primera aula (por grado) durante 2 s.
"${PSQL[@]}" -c "begin; select pg_advisory_xact_lock(app.clave_bloqueo_mes('$A1', '$MES')); select pg_sleep(2); commit;" >/dev/null &
PID_H=$!
sleep 0.4
set +e
como "$X1" "$S1" "select api.cierre_mensual_ejecutar(gen_random_uuid(), '$MES', 'SECUNDARIA') ->> 'mes'" >/tmp/concurrencia_orden_cierre.log 2>&1 &
PID_C=$!
sleep 0.4
como "$X2" "$S2" "select api.calendario_excepcion_crear(gen_random_uuid(), '$ANIO', '$D1', 'INSTITUCION', null, null, 'NO_LECTIVO', null, 'Feriado registrado tarde', 'FERIADO') ->> 'id'" >/tmp/concurrencia_orden_calendario.log 2>&1
RCAL=$?
wait "$PID_C"
RC=$?
wait "$PID_H"
set -e
ERROR_C="$(grep -h -m1 -o 'ERROR: .*' /tmp/concurrencia_orden_cierre.log || echo 'aceptado')"
ERROR_CAL="$(grep -h -m1 -o 'ERROR: .*' /tmp/concurrencia_orden_calendario.log || echo 'aceptado')"
CERRADAS="$("${PSQL[@]}" -c "select count(*) from app.cierre_mensual where aula_id in ('$A1', '$A2') and estado = 'VIGENTE'")"
echo "cierre mensual: código $RC ($ERROR_C) · calendario: código $RCAL ($ERROR_CAL) · aulas cerradas: $CERRADAS"

if grep -qi 'deadlock' /tmp/concurrencia_orden_*.log; then
  echo "FALLO: el cierre mensual y el calendario se bloquearon mutuamente (deadlock)."
  exit 1
fi
# El cierre esperó y cerró las dos aulas; el calendario llegó después y vio el mes cerrado.
if [[ "$RC" != "0" || "$CERRADAS" != "2" || "$RCAL" == "0" || "$ERROR_CAL" != *"ya está cerrado"* ]]; then
  echo "FALLO: se esperaba el cierre de las dos aulas y el calendario rechazado por mes cerrado."
  exit 1
fi
echo "OK: los bloqueos del mes se toman en el mismo orden; sin deadlock y con el mes coherente."
