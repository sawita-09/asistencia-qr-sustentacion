#!/usr/bin/env bash
# Invitaciones (N-171): el administrador cancela una invitación justo cuando la persona la
# activa (Auth confirma su correo). Debe ganar uno de los dos, nunca quedar a medias:
#   1) la activación llega primero → la cancelación se rechaza («ya activó su cuenta»);
#   2) la cancelación llega primero → la cuenta y su usuario se borran y la activación no
#      encuentra a quién confirmar.
# Sin el bloqueo del usuario de Auth, en el caso 1 se borraría una cuenta ya activada.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/invitaciones.sh
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

# Un administrador con sesión y dos invitaciones pendientes (correo sin confirmar).
uuid() { cat /proc/sys/kernel/random/uuid; }
ADMIN="$(uuid)"; SESION="$(uuid)"; P1="$(uuid)"; P2="$(uuid)"
"${PSQL[@]}" <<SQL >/dev/null
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values ('$ADMIN', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inv.admin.$ADMIN@prueba.local', '', now(), now(), now(), '{}', '{}'),
       ('$P1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inv.p1.$P1@prueba.local', '', null, now(), now(), '{}', '{}'),
       ('$P2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'inv.p2.$P2@prueba.local', '', null, now(), now(), '{}', '{}');
insert into app.cuenta (id, tipo, nombres, apellidos)
values ('$ADMIN', 'PERSONAL', 'Prueba', 'Concurrencia'), ('$P1', 'PERSONAL', 'Prueba', 'Concurrencia'),
       ('$P2', 'PERSONAL', 'Prueba', 'Concurrencia');
insert into app.cuenta_rol (cuenta_id, rol) values ('$ADMIN', 'ADMIN'), ('$P1', 'DOCENTE'), ('$P2', 'DOCENTE');
insert into auth.sessions (id, user_id, created_at, updated_at) values ('$SESION', '$ADMIN', now(), now());
insert into app.sesion_actividad (session_id, cuenta_id) values ('$SESION', '$ADMIN');
SQL

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
begin;
set local session_replication_role = replica;
delete from app.operacion_idempotente where actor_id = '$ADMIN';
delete from app.sesion_actividad where cuenta_id = '$ADMIN';
delete from app.cuenta_rol where cuenta_id in ('$ADMIN', '$P1', '$P2');
delete from app.cuenta where id in ('$ADMIN', '$P1', '$P2');
delete from auth.sessions where user_id = '$ADMIN';
delete from auth.users where id in ('$ADMIN', '$P1', '$P2');
commit;
SQL
  rm -f /tmp/concurrencia_invitaciones_*.log
}
trap limpiar EXIT

cancelar() {  # $1 cuenta, $2 espera antes de confirmar
  "${PSQL[@]}" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$ADMIN', 'role', 'authenticated', 'session_id', '$SESION')::text, true);
set local role authenticated;
select api.personal_invitacion_cancelar(gen_random_uuid(), '$1', 'Prueba de concurrencia') ->> 'estado';
select pg_sleep($2);
commit;
SQL
}

activar() {  # $1 cuenta, $2 espera antes de confirmar: lo que hace Auth al canjear el enlace
  "${PSQL[@]}" <<SQL
begin;
update auth.users set email_confirmed_at = now() where id = '$1' returning 'confirmada';
select pg_sleep($2);
commit;
SQL
}

estado() {
  "${PSQL[@]}" -c "select (select count(*) from app.cuenta where id = '$1') || '/' ||
                          coalesce((select (email_confirmed_at is not null)::text from auth.users where id = '$1'), 'sin_usuario')"
}

# 1) La activación llega primero y retiene su transacción; la cancelación llega después.
activar "$P1" 2 >/tmp/concurrencia_invitaciones_1.log 2>&1 &
PID=$!
sleep 0.5
set +e
cancelar "$P1" 0 >/tmp/concurrencia_invitaciones_2.log 2>&1
R2=$?
wait "$PID"
R1=$?
set -e
E1="$(estado "$P1")"
ERROR1="$(grep -m1 -o 'ERROR: .*' /tmp/concurrencia_invitaciones_2.log || true)"
echo "1) activa primero (código $R1), cancela después (código $R2: $ERROR1) → cuenta/confirmada: $E1"

# 2) La cancelación llega primero y retiene su transacción; la activación llega después.
cancelar "$P2" 2 >/tmp/concurrencia_invitaciones_3.log 2>&1 &
PID=$!
sleep 0.5
set +e
SALIDA4="$(activar "$P2" 0 2>&1)"
R4=$?
wait "$PID"
R3=$?
set -e
E2="$(estado "$P2")"
echo "2) cancela primero (código $R3), activa después (código $R4, «${SALIDA4:-sin filas}») → cuenta/confirmada: $E2"

if [[ "$R1" == "0" && "$R2" != "0" && "$ERROR1" == *"ya activó su cuenta"* && "$E1" == "1/true"
      && "$R3" == "0" && "$R4" == "0" && -z "$SALIDA4" && "$E2" == "0/sin_usuario" ]]; then
  echo "OK: cancelar y activar a la vez nunca deja una cuenta activada borrada ni una cancelación a medias."
else
  echo "FALLO: cancelar una invitación mientras se activa no quedó coherente."
  exit 1
fi
