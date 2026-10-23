#!/usr/bin/env bash
# Vínculos (N-128): dos auxiliares resuelven la misma solicitud al mismo tiempo, uno la
# aprueba y el otro la rechaza. Sin el bloqueo de la fila podrían quedar ambas cosas
# registradas. Resultado esperado: gana el primero y el otro recibe «ya fue resuelta».
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/vinculos.sh
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

# El estudiante necesita un aula vigente hoy (N-127): se usa el año actual, que la base
# efímera no tiene (las pruebas pgTAP deshacen todo).
ANIO="$("${PSQL[@]}" -c "select extract(year from app.fecha_escolar())::int")"
if [[ "$("${PSQL[@]}" -c "select count(*) from app.anio_escolar where anio = $ANIO")" != "0" ]]; then
  echo "OMITIDA (no aprobada): ya existe el año $ANIO en esta base."
  exit 2
fi

read -r FAM A SA B SB VIN < <("${PSQL[@]}" -v anio="$ANIO" <<'SQL'
with u as (
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'vinculos.' || n || '.' || gen_random_uuid() || '@prueba.local', '', now(), now(), now(), '{}', '{}'
    from generate_series(1, 3) n
  returning id
), numeradas as (
  select id, row_number() over (order by id) n from u
), c as (
  insert into app.cuenta (id, tipo, nombres, apellidos)
  select id, case when n = 1 then 'FAMILIA' else 'PERSONAL' end, 'Prueba', 'Concurrencia' from numeradas returning id, tipo
), r as (
  insert into app.cuenta_rol (cuenta_id, rol) select id, 'AUXILIAR' from c where tipo = 'PERSONAL' returning cuenta_id
), ap as (
  insert into app.apoderado (cuenta_id, tipo_documento, numero_documento, telefono, privacidad_version, privacidad_aceptada_en)
  select id, 'DNI', '41234567', '987654321', (select version from app.aviso_privacidad order by publicado_en desc limit 1), now()
    from c where tipo = 'FAMILIA' returning cuenta_id
), s as (
  insert into auth.sessions (id, user_id, created_at, updated_at)
  select gen_random_uuid(), cuenta_id, now(), now() from r returning id, user_id
), sa as (
  -- Sesiones ya iniciadas: ninguna espera en el primer uso y ambas llegan a la vez.
  insert into app.sesion_actividad (session_id, cuenta_id) select id, user_id from s returning session_id, cuenta_id
), anio as (
  insert into app.anio_escolar (anio, inicio, fin, estado)
  values (:anio, make_date(:anio, 1, 1), make_date(:anio, 12, 31), 'REABIERTO') returning id, inicio, fin
), aula as (
  insert into app.aula (anio_id, grado, seccion) select id, 1, 'Z' from anio returning id, anio_id
), est as (
  insert into app.estudiante (apellidos, nombres, fecha_nacimiento) values ('Concurrencia', 'Prueba', '2012-05-01') returning id
), asig as (
  insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen)
  select est.id, aula.id, aula.anio_id, daterange(anio.inicio, anio.fin, '[]'), 'REGISTRO' from est, aula, anio returning estudiante_id
), vin as (
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id)
  select ap.cuenta_id, asig.estudiante_id, 'MADRE', 'DNI', 1, 'Z', aula.id from ap, asig, aula returning id
)
select (select cuenta_id from ap) || ' '
    || (select string_agg(cuenta_id || ' ' || session_id, ' ' order by cuenta_id) from sa) || ' '
    || (select id from vin);
SQL
)

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
begin;
set local session_replication_role = replica;
delete from app.vinculo_apoderado where id = '$VIN';
delete from app.apoderado where cuenta_id = '$FAM';
delete from app.asignacion_estudiante where aula_id in (select x.id from app.aula x join app.anio_escolar a on a.id = x.anio_id where a.anio = $ANIO);
delete from app.estudiante where apellidos = 'Concurrencia' and nombres = 'Prueba';
delete from app.aula where anio_id in (select id from app.anio_escolar where anio = $ANIO);
delete from app.anio_escolar where anio = $ANIO;
delete from app.operacion_idempotente where actor_id in ('$A', '$B');
delete from app.sesion_actividad where cuenta_id in ('$A', '$B');
delete from app.cuenta_rol where cuenta_id in ('$A', '$B');
delete from app.cuenta where id in ('$FAM', '$A', '$B');
delete from auth.sessions where user_id in ('$A', '$B');
delete from auth.users where id in ('$FAM', '$A', '$B');
commit;
SQL
}
trap limpiar EXIT

resolver() {  # $1 actor, $2 sesión, $3 llamada, $4 espera tras el cambio
  "${PSQL[@]}" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated', 'session_id', '$2')::text, true);
set local role authenticated;
select $3 ->> 'estado';
select pg_sleep($4);
commit;
SQL
}

resolver "$A" "$SA" "api.vinculo_aprobar(gen_random_uuid(), '$VIN', 'PRESENCIAL')" 2 >/tmp/concurrencia_vin1.log 2>&1 &
PID1=$!
sleep 0.5
set +e
resolver "$B" "$SB" "api.vinculo_rechazar(gen_random_uuid(), '$VIN', 'Prueba de concurrencia')" 0 >/tmp/concurrencia_vin2.log 2>&1
R2=$?
wait "$PID1"
R1=$?
set -e

ESTADO="$("${PSQL[@]}" -c "select estado || '/' || (aprobado_por = '$A')::text from app.vinculo_apoderado where id = '$VIN'")"
ERROR2="$(grep -m1 -o 'ERROR: .*' /tmp/concurrencia_vin2.log || true)"
echo "sesión 1 (A aprueba): código $R1"
echo "sesión 2 (B rechaza a la vez): código $R2 — $ERROR2"
echo "estado final: $ESTADO"
rm -f /tmp/concurrencia_vin1.log /tmp/concurrencia_vin2.log

if [[ "$R1" == "0" && "$R2" != "0" && "$ESTADO" == "APROBADO/true" && "$ERROR2" == *"ya fue resuelta"* ]]; then
  echo "OK: la solicitud quedó aprobada una sola vez; el segundo recibió «ya fue resuelta»."
else
  echo "FALLO: dos personas pudieron resolver la misma solicitud."
  exit 1
fi
