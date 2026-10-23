#!/usr/bin/env bash
# Avisos (N-157, N-158): el mismo celular se activa dos veces a la vez, 1) por el mismo
# apoderado (doble toque) y 2) por dos apoderados (equipo compartido). Sin el bloqueo por
# celular, la segunda activación chocaría con el índice único y fallaría.
# Resultado esperado: ambas terminan bien y queda una sola suscripción activa.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/avisos.sh
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

# Dos apoderados con su sesión ya iniciada (ninguna espera en el primer uso).
read -r A SA B SB < <("${PSQL[@]}" <<'SQL'
with u as (
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'avisos.' || n || '.' || gen_random_uuid() || '@prueba.local', '', now(), now(), now(), '{}', '{}'
    from generate_series(1, 2) n
  returning id
), c as (
  insert into app.cuenta (id, tipo, nombres, apellidos) select id, 'FAMILIA', 'Prueba', 'Concurrencia' from u returning id
), ap as (
  insert into app.apoderado (cuenta_id, tipo_documento, numero_documento, telefono, privacidad_version, privacidad_aceptada_en)
  select id, 'DNI', '41234567', '987654321', (select version from app.aviso_privacidad order by publicado_en desc limit 1), now()
    from c returning cuenta_id
), s as (
  insert into auth.sessions (id, user_id, created_at, updated_at)
  select gen_random_uuid(), cuenta_id, now(), now() from ap returning id, user_id
), sa as (
  insert into app.sesion_actividad (session_id, cuenta_id) select id, user_id from s returning session_id, cuenta_id
)
select string_agg(cuenta_id || ' ' || session_id, ' ' order by cuenta_id) from sa;
SQL
)
E1="https://fcm.googleapis.com/fcm/send/concurrencia-$A"
E2="https://fcm.googleapis.com/fcm/send/concurrencia-compartido-$A"

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
begin;
set local session_replication_role = replica;
delete from app.suscripcion where apoderado_id in ('$A', '$B');
delete from app.apoderado where cuenta_id in ('$A', '$B');
delete from app.operacion_idempotente where actor_id in ('$A', '$B');
delete from app.sesion_actividad where cuenta_id in ('$A', '$B');
delete from app.cuenta where id in ('$A', '$B');
delete from auth.sessions where user_id in ('$A', '$B');
delete from auth.users where id in ('$A', '$B');
commit;
SQL
  rm -f /tmp/concurrencia_avisos_*.log
}
trap limpiar EXIT

activar() {  # $1 actor, $2 sesión, $3 endpoint, $4 espera tras activar
  "${PSQL[@]}" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated', 'session_id', '$2')::text, true);
set local role authenticated;
select api.familia_avisos_activar(gen_random_uuid(), '$3', 'B' || repeat('x', 86), repeat('a', 22)) ->> 'activa';
select pg_sleep($4);
commit;
SQL
}

a_la_vez() {  # $1 $2 primera sesión, $3 $4 segunda, $5 endpoint, $6 nombre del caso
  activar "$1" "$2" "$5" 2 >/tmp/concurrencia_avisos_1.log 2>&1 &
  local pid=$!
  sleep 0.5
  set +e
  activar "$3" "$4" "$5" 0 >/tmp/concurrencia_avisos_2.log 2>&1
  local r2=$?
  wait "$pid"
  local r1=$?
  set -e
  local estado
  estado="$("${PSQL[@]}" -c "select count(*) filter (where estado = 'ACTIVA') || '/' || count(*)
                               || '/' || coalesce(max(apoderado_id::text) filter (where estado = 'ACTIVA'), '-')
                               from app.suscripcion where endpoint = '$5'")"
  echo "$6: códigos $r1 y $r2; activas/total/dueño: $estado $(grep -m1 -o 'ERROR: .*' /tmp/concurrencia_avisos_2.log || true)" >&2
  echo "$r1 $r2 $estado"
}

read -r R1 R2 ESTADO1 < <(a_la_vez "$A" "$SA" "$A" "$SA" "$E1" "1) doble toque del mismo apoderado")
read -r R3 R4 ESTADO2 < <(a_la_vez "$A" "$SA" "$B" "$SB" "$E2" "2) dos apoderados en el mismo celular")

if [[ "$R1$R2" == "00" && "$ESTADO1" == "1/1/$A" && "$R3$R4" == "00" && "$ESTADO2" == "1/2/$B" ]]; then
  echo "OK: el mismo celular queda con una sola suscripción activa; en un equipo compartido gana el último apoderado."
else
  echo "FALLO: activar el mismo celular a la vez no deja una sola suscripción activa."
  exit 1
fi
