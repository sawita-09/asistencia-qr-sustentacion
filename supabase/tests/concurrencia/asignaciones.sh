#!/usr/bin/env bash
# Varias aulas por asignación docente (N-177): «todas o ninguna» también cuando dos
# administradores trabajan a la vez.
#   1) Dos administradores asignan al mismo docente listas que se cruzan (A+B y B+C): el
#      segundo espera al primero y no guarda nada (B ya está), así que C no queda a medias.
#   2) Dos docentes distintos con las mismas aulas en orden inverso, con una tercera sesión
#      que retiene una de ellas para que las dos esperen a la vez: ambos se guardan, sin
#      interbloqueo (las aulas se bloquean siempre en el mismo orden, no en el recibido).
#   3) Asignar un aula mientras otro administrador la inhabilita: gana uno de los dos, nunca
#      un aula inhabilitada con asignaciones.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/asignaciones.sh
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

uuid() { cat /proc/sys/kernel/random/uuid; }
A1="$(uuid)"; S1="$(uuid)"; A2="$(uuid)"; S2="$(uuid)"; D1="$(uuid)"; D2="$(uuid)"; D3="$(uuid)"
ANIO="$(uuid)"; AA="$(uuid)"; AB="$(uuid)"; AC="$(uuid)"
# 2A < 2B en el orden de bloqueo (por id), para preparar el cruce del caso 2.
AD="00000000-0000-4000-8000-$(uuid | tr -d - | cut -c1-12)"; AE="ffffffff-0000-4000-8000-$(uuid | tr -d - | cut -c1-12)"
"${PSQL[@]}" <<SQL >/dev/null
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'asig.' || id || '@prueba.local', '',
       now(), now(), now(), '{}', '{}'
  from unnest(array['$A1', '$A2', '$D1', '$D2', '$D3']::uuid[]) id;
insert into app.cuenta (id, tipo, nombres, apellidos)
select id, 'PERSONAL', 'Prueba', 'Concurrencia' from unnest(array['$A1', '$A2', '$D1', '$D2', '$D3']::uuid[]) id;
insert into app.cuenta_rol (cuenta_id, rol)
values ('$A1', 'ADMIN'), ('$A2', 'ADMIN'), ('$D1', 'DOCENTE'), ('$D2', 'DOCENTE'), ('$D3', 'DOCENTE');
insert into auth.sessions (id, user_id, created_at, updated_at) values ('$S1', '$A1', now(), now()), ('$S2', '$A2', now(), now());
insert into app.sesion_actividad (session_id, cuenta_id) values ('$S1', '$A1'), ('$S2', '$A2');
insert into app.anio_escolar (id, anio, inicio, fin) values ('$ANIO', 2099, '2099-03-01', '2099-12-20');
insert into app.aula (id, anio_id, grado, seccion)
values ('$AA', '$ANIO', 1, 'A'), ('$AB', '$ANIO', 1, 'B'), ('$AC', '$ANIO', 1, 'C'), ('$AD', '$ANIO', 2, 'A'),
       ('$AE', '$ANIO', 2, 'B');
SQL

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
begin;
set local session_replication_role = replica;
delete from app.auditoria where actor_id in ('$A1', '$A2');
delete from app.operacion_idempotente where actor_id in ('$A1', '$A2');
delete from app.asignacion_docente where cuenta_id in ('$D1', '$D2', '$D3');
delete from app.aula where anio_id = '$ANIO';
delete from app.anio_escolar where id = '$ANIO';
delete from app.sesion_actividad where cuenta_id in ('$A1', '$A2');
delete from app.cuenta_rol where cuenta_id in ('$A1', '$A2', '$D1', '$D2', '$D3');
delete from app.cuenta where id in ('$A1', '$A2', '$D1', '$D2', '$D3');
delete from auth.sessions where user_id in ('$A1', '$A2');
delete from auth.users where id in ('$A1', '$A2', '$D1', '$D2', '$D3');
commit;
SQL
  rm -f /tmp/concurrencia_asignaciones_*.log
}
trap limpiar EXIT

como() {  # $1 admin, $2 sesión, $3 SQL, $4 espera antes de confirmar
  "${PSQL[@]}" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated', 'session_id', '$2')::text, true);
set local role authenticated;
$3
select pg_sleep($4);
commit;
SQL
}
asignar() {  # $1 admin, $2 sesión, $3 docente, $4 aulas (uuid separados por coma), $5 espera
  como "$1" "$2" "select jsonb_array_length(api.asignaciones_docentes_crear(gen_random_uuid(), '$3', array[$4]::uuid[], 'CURSO') -> 'asignaciones');" "$5"
}
aulas_de() {
  "${PSQL[@]}" -c "select coalesce(string_agg(x.grado || x.seccion, ',' order by x.grado, x.seccion), '-')
                     from app.asignacion_docente d join app.aula x on x.id = d.aula_id where d.cuenta_id = '$1'"
}
error_de() { grep -m1 -o 'ERROR: .*' "$1" || true; }

# 1) Mismo docente, listas que se cruzan: A+B retiene su transacción; B+C llega después.
asignar "$A1" "$S1" "$D1" "'$AA', '$AB'" 2 >/tmp/concurrencia_asignaciones_1.log 2>&1 &
PID=$!
sleep 0.5
set +e
asignar "$A2" "$S2" "$D1" "'$AC', '$AB'" 0 >/tmp/concurrencia_asignaciones_2.log 2>&1
R2=$?
wait "$PID"
R1=$?
set -e
E1="$(aulas_de "$D1")"
ERROR1="$(error_de /tmp/concurrencia_asignaciones_2.log)"
echo "1) A+B (código $R1) y luego B+C (código $R2: $ERROR1) → aulas del docente: $E1"

# 2) Docentes distintos, mismas aulas en orden inverso. Una sesión retiene 2B; entra primero
#    2B+2A (D3) y después 2A+2B (D2). Si se bloqueara en el orden recibido, D3 esperaría 2B
#    mientras D2 tiene 2A y espera 2B; al soltarse 2B, D3 pediría 2A: interbloqueo.
"${PSQL[@]}" -c "begin; select 1 from app.aula where id = '$AE' for update; select pg_sleep(2); commit;" \
  >/tmp/concurrencia_asignaciones_r.log 2>&1 &
PIDR=$!
sleep 0.4
asignar "$A2" "$S2" "$D3" "'$AE', '$AD'" 0 >/tmp/concurrencia_asignaciones_4.log 2>&1 &
PID4=$!
sleep 0.4
set +e
asignar "$A1" "$S1" "$D2" "'$AD', '$AE'" 0 >/tmp/concurrencia_asignaciones_3.log 2>&1
R3=$?
wait "$PID4"
R4=$?
wait "$PIDR"
set -e
E2="$(aulas_de "$D2")/$(aulas_de "$D3")"
echo "2) orden inverso (códigos $R3 y $R4: $(error_de /tmp/concurrencia_asignaciones_3.log)$(error_de /tmp/concurrencia_asignaciones_4.log)) → $E2"

# 3) Inhabilitar 1C mientras otro administrador se la asigna a un docente.
inhabilitar() {  # $1 admin, $2 sesión, $3 aula, $4 espera
  como "$1" "$2" "select api.aula_cambiar_estado(gen_random_uuid(), '$3', 'INHABILITADA', 'Prueba de concurrencia') ->> 'estado';" "$4"
}
asignar "$A1" "$S1" "$D2" "'$AC'" 2 >/tmp/concurrencia_asignaciones_5.log 2>&1 &
PID=$!
sleep 0.5
set +e
inhabilitar "$A2" "$S2" "$AC" 0 >/tmp/concurrencia_asignaciones_6.log 2>&1
R6=$?
wait "$PID"
R5=$?
set -e
E3="$("${PSQL[@]}" -c "select estado || '/' || (select count(*) from app.asignacion_docente where aula_id = '$AC') from app.aula where id = '$AC'")"
ERROR3="$(error_de /tmp/concurrencia_asignaciones_6.log)"
echo "3) asigna 1C (código $R5) e inhabilita a la vez (código $R6: $ERROR3) → estado/asignaciones: $E3"

if [[ "$R1" == "0" && "$R2" != "0" && "$ERROR1" == *"No se guardó nada"*"1.º B"* && "$E1" == "1A,1B"
      && "$R3" == "0" && "$R4" == "0" && "$E2" == "2A,2B/2A,2B"
      && "$R5" == "0" && "$R6" != "0" && "$ERROR3" == *"asignaciones docentes vigentes"* && "$E3" == "ACTIVA/1" ]]; then
  echo "OK: varias aulas a la vez se guardan enteras o no se guardan, sin interbloqueos ni aulas inhabilitadas con docentes."
else
  echo "FALLO: asignar varias aulas a la vez no quedó coherente."
  exit 1
fi
