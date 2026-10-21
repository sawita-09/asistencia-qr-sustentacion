#!/usr/bin/env bash
# Escenario E-08: reposición concurrente de carnets. Dos auxiliares a la vez:
#   a) emiten el primer carnet del mismo estudiante: uno lo emite y el otro
#      recibe «ya tiene un carnet activo»;
#   b) reponen el carnet del mismo estudiante: las dos reposiciones se aplican en
#      orden y al final hay exactamente UNA credencial activa.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/credenciales.sh
# Requiere una base sin el año 2098 (npm run db:test:aislado la prepara) y psql.
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
# npm run db:test:aislado pasa la base efímera; la CI, la de su ejecución.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

if [[ "$("${PSQL[@]}" -c "select count(*) from app.anio_escolar where anio = 2098")" != "0" ]]; then
  echo "OMITIDA (no aprobada): la base ya tiene el año 2098."
  exit 2
fi

read -r X1 S1 X2 S2 < <("${PSQL[@]}" <<'SQL'
with u as (
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'concurrencia.carnet.' || n || '.' || gen_random_uuid() || '@prueba.local', '', now(), now(), now(), '{}', '{}'
    from generate_series(1, 2) n
  returning id
), c as (
  insert into app.cuenta (id, tipo, nombres, apellidos) select id, 'PERSONAL', 'Prueba', 'Carnets' from u returning id
), r as (
  insert into app.cuenta_rol (cuenta_id, rol) select id, 'AUXILIAR' from c returning cuenta_id
), s as (
  insert into auth.sessions (id, user_id, created_at, updated_at)
  select gen_random_uuid(), cuenta_id, now(), now() from r returning id, user_id
), sa as (
  insert into app.sesion_actividad (session_id, cuenta_id)
  select id, user_id from s returning session_id, cuenta_id
)
select string_agg(cuenta_id || ' ' || session_id, ' ' order by cuenta_id) from sa;
SQL
)

read -r ANIO AULA EST < <("${PSQL[@]}" <<SQL
with a as (
  insert into app.anio_escolar (anio, inicio, fin) values (2098, '2098-03-01', '2098-12-20') returning id
), x as (
  insert into app.aula (anio_id, grado, seccion) select id, 1, 'Q' from a returning id, anio_id
), e as (
  insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
  values ('Concurrencia', 'Carnet', '2012-01-01', '$X1') returning id
), s as (
  insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, registrada_por)
  select e.id, x.id, x.anio_id, daterange('2098-03-01', '2098-12-20', '[]'), 'REGISTRO', '$X1' from e, x returning estudiante_id
)
select (select id from a) || ' ' || (select id from x) || ' ' || (select estudiante_id from s);
SQL
)

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
delete from app.credencial where estudiante_id = '$EST';
delete from app.lote_credencial where emitido_por in ('$X1', '$X2');
delete from app.asignacion_estudiante where anio_id = '$ANIO';
delete from app.estudiante where id = '$EST';
delete from app.aula where anio_id = '$ANIO';
delete from app.anio_escolar where id = '$ANIO';
delete from app.operacion_idempotente where actor_id in ('$X1', '$X2');
delete from app.sesion_actividad where cuenta_id in ('$X1', '$X2');
delete from app.cuenta_rol where cuenta_id in ('$X1', '$X2');
delete from app.cuenta where id in ('$X1', '$X2');
delete from auth.sessions where user_id in ('$X1', '$X2');
delete from auth.users where id in ('$X1', '$X2');
SQL
  rm -f /tmp/concurrencia_cred_*.log
}
trap limpiar EXIT

como() {  # $1 actor, $2 sesión, $3 SQL, $4 espera antes de confirmar
  "${PSQL[@]}" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated', 'session_id', '$2')::text, true);
set local role authenticated;
$3;
select pg_sleep($4);
commit;
SQL
}

emitir() {  # $1 token, $2 reposición (true/false), $3 motivo SQL
  echo "select api.credenciales_emitir(gen_random_uuid(), jsonb_build_array(jsonb_build_object('estudiante_id', '$EST', 'token_hash', encode(sha256(convert_to('$1', 'UTF8')), 'hex'))), $2, $3, encode(sha256(convert_to('$1', 'UTF8')), 'hex')) ->> 'tipo'"
}

fallo=0

# a) Dos emisiones a la vez ------------------------------------------------------------------------
como "$X1" "$S1" "$(emitir TOKENA1 false null)" 2 >/tmp/concurrencia_cred_a1.log 2>&1 &
PID=$!
sleep 0.5
set +e
como "$X2" "$S2" "$(emitir TOKENA2 false null)" 0 >/tmp/concurrencia_cred_a2.log 2>&1
RA2=$?
wait "$PID"
RA1=$?
set -e
ACTIVAS="$("${PSQL[@]}" -c "select count(*) from app.credencial where estudiante_id = '$EST' and estado = 'ACTIVA'")"
echo "a) sesión 1: código $RA1 · sesión 2: código $RA2 — $(grep -m1 -o 'ERROR: .*' /tmp/concurrencia_cred_a2.log || true)"
if [[ "$ACTIVAS" != "1" || "$RA1" != "0" || "$RA2" == "0" ]] || ! grep -q 'carnet activo' /tmp/concurrencia_cred_a2.log; then
  echo "FALLO a): dos emisiones simultáneas no dejaron exactamente un carnet activo."
  fallo=1
fi

# b) Dos reposiciones a la vez ---------------------------------------------------------------------
como "$X1" "$S1" "$(emitir TOKENB1 true "'Reposición 1'")" 2 >/tmp/concurrencia_cred_b1.log 2>&1 &
PID=$!
sleep 0.5
set +e
como "$X2" "$S2" "$(emitir TOKENB2 true "'Reposición 2'")" 0 >/tmp/concurrencia_cred_b2.log 2>&1
RB2=$?
wait "$PID"
RB1=$?
set -e
read -r ACTIVAS TOTAL < <("${PSQL[@]}" -F ' ' -c "select count(*) filter (where estado = 'ACTIVA'), count(*) from app.credencial where estudiante_id = '$EST'")
echo "b) sesión 1: código $RB1 · sesión 2: código $RB2 · activas: $ACTIVAS · total: $TOTAL"
if [[ "$ACTIVAS" != "1" || "$TOTAL" != "3" || "$RB1" != "0" || "$RB2" != "0" ]]; then
  echo "FALLO b): las reposiciones simultáneas no dejaron exactamente una credencial activa."
  fallo=1
fi

if [[ "$fallo" == "0" ]]; then
  echo "OK: una sola credencial activa por estudiante bajo concurrencia (E-08)."
else
  exit 1
fi
