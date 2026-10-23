#!/usr/bin/env bash
# Incidencias (RF-INC-02, N-88): dos auxiliares destinatarios asumen el mismo caso
# al mismo tiempo. Sin el bloqueo de la fila, ambos quedarían como responsables
# sucesivos. Resultado esperado: uno la asume y el otro recibe «ya fue asumida».
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/incidencias.sh
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

# Año 2099 en estado REABIERTO: admite cambios y no choca con el año activo.
if [[ "$("${PSQL[@]}" -c "select count(*) from app.anio_escolar where anio = 2099")" != "0" ]]; then
  echo "OMITIDA (no aprobada): ya existe el año 2099 en esta base."
  exit 2
fi

read -r DOC A SA B SB INC < <("${PSQL[@]}" <<'SQL'
with u as (
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'incidencias.' || n || '.' || gen_random_uuid() || '@prueba.local', '', now(), now(), now(), '{}', '{}'
    from generate_series(1, 3) n
  returning id
), c as (
  insert into app.cuenta (id, tipo, nombres, apellidos) select id, 'PERSONAL', 'Prueba', 'Concurrencia' from u returning id
), numeradas as (
  select id, row_number() over (order by id) n from c
), r as (
  insert into app.cuenta_rol (cuenta_id, rol)
  select id, case when n = 1 then 'DOCENTE' else 'AUXILIAR' end from numeradas returning cuenta_id, rol
), s as (
  insert into auth.sessions (id, user_id, created_at, updated_at)
  select gen_random_uuid(), cuenta_id, now(), now() from r where rol = 'AUXILIAR' returning id, user_id
), sa as (
  -- Sesiones ya iniciadas: ninguna espera en el primer uso y ambas llegan a la vez.
  insert into app.sesion_actividad (session_id, cuenta_id) select id, user_id from s returning session_id, cuenta_id
), anio as (
  insert into app.anio_escolar (anio, inicio, fin, estado) values (2099, '2099-01-02', '2099-12-30', 'REABIERTO') returning id
), aula as (
  insert into app.aula (anio_id, grado, seccion) select id, 1, 'Z' from anio returning id
), inc as (
  insert into app.incidencia (aula_id, autor_id, curso, fecha, hora, observacion)
  select aula.id, (select cuenta_id from r where rol = 'DOCENTE'), 'Arte', '2099-03-02', '09:00', 'Prueba de concurrencia'
    from aula returning id
), d as (
  insert into app.incidencia_destinatario (incidencia_id, cuenta_id) select inc.id, sa.cuenta_id from inc, sa returning incidencia_id
)
select (select cuenta_id from r where rol = 'DOCENTE') || ' '
    || (select string_agg(cuenta_id || ' ' || session_id, ' ' order by cuenta_id) from sa) || ' '
    || (select id from inc) || coalesce((select '' from d limit 1), '');
SQL
)

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
begin;
-- El historial solo admite inserciones: se omiten sus disparadores para limpiar.
set local session_replication_role = replica;
delete from app.incidencia_evento where incidencia_id = '$INC';
delete from app.incidencia_destinatario where incidencia_id = '$INC';
delete from app.incidencia where id = '$INC';
delete from app.aula where anio_id in (select id from app.anio_escolar where anio = 2099);
delete from app.anio_escolar where anio = 2099;
delete from app.operacion_idempotente where actor_id in ('$A', '$B');
delete from app.sesion_actividad where cuenta_id in ('$A', '$B');
delete from app.cuenta_rol where cuenta_id in ('$DOC', '$A', '$B');
delete from app.cuenta where id in ('$DOC', '$A', '$B');
delete from auth.sessions where user_id in ('$A', '$B');
delete from auth.users where id in ('$DOC', '$A', '$B');
commit;
SQL
}
trap limpiar EXIT

asumir() {  # $1 actor, $2 sesión, $3 espera tras el cambio
  "${PSQL[@]}" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated', 'session_id', '$2')::text, true);
set local role authenticated;
select api.incidencia_asumir(gen_random_uuid(), '$INC') ->> 'estado';
select pg_sleep($3);
commit;
SQL
}

asumir "$A" "$SA" 2 >/tmp/concurrencia_inc1.log 2>&1 &
PID1=$!
sleep 0.5
set +e
asumir "$B" "$SB" 0 >/tmp/concurrencia_inc2.log 2>&1
R2=$?
wait "$PID1"
R1=$?
set -e

RESPONSABLE="$("${PSQL[@]}" -c "select responsable_id from app.incidencia where id = '$INC'")"
ASUMIDAS="$("${PSQL[@]}" -c "select count(*) from app.incidencia_evento where incidencia_id = '$INC' and tipo = 'ASUMIDA'")"
ERROR2="$(grep -m1 -o 'ERROR: .*' /tmp/concurrencia_inc2.log || true)"

echo "sesión 1 (A asume): código $R1"
echo "sesión 2 (B asume a la vez): código $R2 — $ERROR2"
echo "eventos ASUMIDA: $ASUMIDAS"
rm -f /tmp/concurrencia_inc1.log /tmp/concurrencia_inc2.log

if [[ "$R1" == "0" && "$R2" != "0" && "$RESPONSABLE" == "$A" && "$ASUMIDAS" == "1" && "$ERROR2" == *"ya fue asumida"* ]]; then
  echo "OK: un solo responsable; el segundo recibió «ya fue asumida»."
else
  echo "FALLO: dos auxiliares pudieron asumir la misma incidencia."
  exit 1
fi
