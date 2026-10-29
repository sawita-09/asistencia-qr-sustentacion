#!/usr/bin/env bash
# Limpieza de un año cerrado (N-191): dos administradores la ejecutan a la vez con operaciones
# distintas y, en paralelo, otro intenta reabrir el año. Debe quedar UNA sola limpieza (el otro
# ve «ya fue limpiado»), la reapertura se rechaza si llegó después de la limpieza o la limpieza
# se rechaza si el año ya estaba reabierto; nunca las dos cosas ni un interbloqueo.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/limpieza_anio.sh
set -euo pipefail

if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

uuid() { cat /proc/sys/kernel/random/uuid; }
X1="$(uuid)"; S1="$(uuid)"; X2="$(uuid)"; S2="$(uuid)"; X3="$(uuid)"; S3="$(uuid)"
ANIO="$(uuid)"; P1="$(uuid)"; P2="$(uuid)"; AULA="$(uuid)"; EXP="$(uuid)"; EST="$(uuid)"

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
begin;
set local session_replication_role = replica;
delete from app.auditoria where actor_id in ('$X1', '$X2', '$X3');
delete from app.operacion_idempotente where actor_id in ('$X1', '$X2', '$X3');
delete from app.resumen_anio_aula_mes where anio_id = '$ANIO';
update app.anio_escolar set limpiado_en = null, limpiado_por = null, exportacion_id = null where id = '$ANIO';
delete from app.exportacion_anio where id = '$EXP';
delete from app.asignacion_estudiante where estudiante_id = '$EST';
delete from app.estudiante where id = '$EST';
delete from app.aula where id = '$AULA';
delete from app.anio_escolar where id in ('$ANIO', '$P1', '$P2');
delete from app.sesion_actividad where cuenta_id in ('$X1', '$X2', '$X3');
delete from app.cuenta_rol where cuenta_id in ('$X1', '$X2', '$X3');
delete from app.cuenta where id in ('$X1', '$X2', '$X3');
delete from auth.sessions where user_id in ('$X1', '$X2', '$X3');
delete from auth.users where id in ('$X1', '$X2', '$X3');
commit;
SQL
}
trap limpiar EXIT

"${PSQL[@]}" <<SQL >/dev/null
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'limpieza.' || id || '@prueba.local', '',
       now(), now(), now(), '{}', '{}'
  from unnest(array['$X1', '$X2', '$X3']::uuid[]) id;
insert into app.cuenta (id, tipo, nombres, apellidos)
select id, 'PERSONAL', 'Prueba', 'Concurrencia' from unnest(array['$X1', '$X2', '$X3']::uuid[]) id;
insert into app.cuenta_rol (cuenta_id, rol) values ('$X1', 'ADMIN'), ('$X2', 'ADMIN'), ('$X3', 'ADMIN');
insert into auth.sessions (id, user_id, created_at, updated_at)
values ('$S1', '$X1', now(), now()), ('$S2', '$X2', now(), now()), ('$S3', '$X3', now(), now());
insert into app.sesion_actividad (session_id, cuenta_id) values ('$S1', '$X1'), ('$S2', '$X2'), ('$S3', '$X3');
-- Un año cerrado antiguo (2020, el mínimo válido; elegible: tiene dos cerrados posteriores) con un aula y un estudiante.
insert into app.anio_escolar (id, anio, inicio, fin, estado) values
  ('$ANIO', 2020, '2020-03-01', '2020-12-15', 'CERRADO'),
  ('$P1', 2021, '2021-03-01', '2021-12-15', 'CERRADO'),
  ('$P2', 2022, '2022-03-01', '2022-12-15', 'CERRADO');
insert into app.aula (id, anio_id, grado, seccion) values ('$AULA', '$ANIO', 1, 'Z');
insert into app.estudiante (id, apellidos, nombres, fecha_nacimiento)
values ('$EST', 'Concurrencia', 'Prueba', '1990-01-01');
insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen)
values ('$EST', '$AULA', '$ANIO', daterange('2020-03-01', '2020-12-16'), 'REGISTRO');
insert into app.exportacion_anio (id, anio_id, huella, bytes, archivos, generada_por)
values ('$EXP', '$ANIO', repeat('ab', 32), 1, '[]', '$X1');
SQL


# Cada sesión fija su JWT como lo haría PostgREST. La primera retiene su transacción dos
# segundos después de limpiar: las otras dos llegan mientras tanto y esperan por el año.
como() {  # $1 cuenta, $2 sesión, $3 sql, $4 espera antes de confirmar
  psql -X -q -At "$DB_URL" <<SQL 2>&1
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated', 'session_id', '$2')::text, true);
set local role authenticated;
$3
select pg_sleep($4);
commit;
SQL
}
LOG=/tmp/concurrencia_limpieza_anio
rm -f "$LOG"_*.log
como "$X1" "$S1" "select 'R=' || (api.anio_limpiar('$(uuid)', '$ANIO', '$EXP', 'Concurrencia 1') ->> 'exportacion_id');" 2 >"$LOG"_1.log &
PID1=$!
sleep 0.5
set +e
como "$X2" "$S2" "select 'R=' || (api.anio_limpiar('$(uuid)', '$ANIO', '$EXP', 'Concurrencia 2') ->> 'exportacion_id');" 0 >"$LOG"_2.log &
PID2=$!
como "$X3" "$S3" "select 'R=' || (api.anio_reabrir('$(uuid)', '$ANIO', 'Concurrencia 3') ->> 'estado');" 0 >"$LOG"_3.log &
PID3=$!
wait "$PID1" "$PID2" "$PID3"
set -e
R1="$(grep -m1 -E '^R=|ERROR' "$LOG"_1.log || true)"
R2="$(grep -m1 -E '^R=|ERROR' "$LOG"_2.log || true)"
R3="$(grep -m1 -E '^R=|ERROR' "$LOG"_3.log || true)"
rm -f "$LOG"_*.log

LIMPIEZAS="$("${PSQL[@]}" -c "select count(*) from app.auditoria where accion = 'anio.limpiar' and entidad_id = '$ANIO'")"
REAPERTURAS="$("${PSQL[@]}" -c "select count(*) from app.auditoria where accion = 'anio.reabrir' and entidad_id = '$ANIO'")"
ESTADO="$("${PSQL[@]}" -c "select estado || '/' || coalesce(limpiado_en::text, 'sin limpiar') from app.anio_escolar where id = '$ANIO'")"
echo "limpiezas=$LIMPIEZAS reaperturas=$REAPERTURAS estado=$ESTADO"
echo "  admin1: $R1"; echo "  admin2: $R2"; echo "  admin3: $R3"

if [[ "$LIMPIEZAS" == "1" && "$REAPERTURAS" == "0" && "$ESTADO" == CERRADO/* && "$ESTADO" != */sin\ limpiar ]]; then
  echo "OK: una sola limpieza; la reapertura se rechazó"
  exit 0
fi
if [[ "$LIMPIEZAS" == "0" && "$REAPERTURAS" == "1" && "$ESTADO" == "REABIERTO/sin limpiar" ]]; then
  echo "OK: la reapertura ganó; las limpiezas se rechazaron"
  exit 0
fi
echo "FALLO: estado incoherente"
exit 1
