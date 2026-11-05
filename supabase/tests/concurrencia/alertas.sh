#!/usr/bin/env bash
# Alertas de asistencia (F14, N-206, N-207): dos auxiliares cierran la misma alerta a la vez
# (uno la revisa y retiene la transacción; el otro la descarta): la primera gana y el segundo ve
# «ya cerrada» (409); queda un solo cierre y una sola auditoría. Después, dos «Recalcular ahora» a
# la vez se serializan: las dos ejecuciones terminan y quedan registradas.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/alertas.sh
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

uuid() { cat /proc/sys/kernel/random/uuid; }
X1="$(uuid)"; S1="$(uuid)"; X2="$(uuid)"; S2="$(uuid)"; ANIO="$(uuid)"; AULA="$(uuid)"; EST="$(uuid)"; EJE="$(uuid)"; ALERTA="$(uuid)"
limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
begin;
set local session_replication_role = replica;
delete from app.auditoria where actor_id in ('$X1', '$X2');
delete from app.operacion_idempotente where actor_id in ('$X1', '$X2');
delete from app.aviso_interno where destinatario_id in ('$X1', '$X2');
delete from app.alerta_asistencia where anio_id = '$ANIO';
delete from app.alerta_ejecucion where id = '$EJE' or actor_id in ('$X1', '$X2');
delete from app.asignacion_estudiante where estudiante_id = '$EST';
delete from app.estudiante where id = '$EST';
delete from app.aula where id = '$AULA';
delete from app.anio_escolar where id = '$ANIO';
delete from app.sesion_actividad where cuenta_id in ('$X1', '$X2');
delete from app.cuenta_rol where cuenta_id in ('$X1', '$X2');
delete from app.cuenta where id in ('$X1', '$X2');
delete from auth.sessions where user_id in ('$X1', '$X2');
delete from auth.users where id in ('$X1', '$X2');
commit;
SQL
  rm -f /tmp/concurrencia_alertas_*.log
}
trap limpiar EXIT

"${PSQL[@]}" <<SQL >/dev/null
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alertas.' || id || '@prueba.local', '',
       now(), now(), now(), '{}', '{}'
  from unnest(array['$X1', '$X2']::uuid[]) id;
insert into app.cuenta (id, tipo, nombres, apellidos)
select id, 'PERSONAL', 'Prueba', 'Concurrencia' from unnest(array['$X1', '$X2']::uuid[]) id;
insert into app.cuenta_rol (cuenta_id, rol) values ('$X1', 'AUXILIAR'), ('$X2', 'AUXILIAR');
insert into auth.sessions (id, user_id, created_at, updated_at) values ('$S1', '$X1', now(), now()), ('$S2', '$X2', now(), now());
insert into app.sesion_actividad (session_id, cuenta_id) values ('$S1', '$X1'), ('$S2', '$X2');
insert into app.anio_escolar (id, anio, inicio, fin, estado)
select '$ANIO', extract(year from app.fecha_escolar())::int,
       make_date(extract(year from app.fecha_escolar())::int, 1, 1),
       make_date(extract(year from app.fecha_escolar())::int, 12, 31), 'ACTIVO';
insert into app.aula (id, anio_id, grado, seccion) values ('$AULA', '$ANIO', 5, 'W');
insert into app.estudiante (id, apellidos, nombres, fecha_nacimiento, creado_por) values ('$EST', 'Concurrencia', 'Prueba', '2011-01-01', '$X1');
insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, registrada_por)
values ('$EST', '$AULA', '$ANIO', daterange(make_date(extract(year from app.fecha_escolar())::int, 1, 1), make_date(extract(year from app.fecha_escolar())::int + 1, 1, 1)), 'REGISTRO', '$X1');
insert into app.alerta_ejecucion (id, fecha, origen, estado) values ('$EJE', app.fecha_escolar(), 'PG_CRON', 'HECHA');
insert into app.alerta_asistencia (id, tipo, anio_id, aula_id, estudiante_id, estado, nivel, desde, hasta, cifras, explicacion, ejecucion_id)
values ('$ALERTA', 'FALTAS', '$ANIO', '$AULA', '$EST', 'ABIERTA', 'ALTA', app.fecha_escolar() - 14, app.fecha_escolar() - 1, '{}', 'Prueba', '$EJE');
SQL


como() {  # $1 cuenta, $2 sesión, $3 sentencia, $4 espera antes de confirmar
  "${PSQL[@]}" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated', 'session_id', '$2')::text, true);
set local role authenticated;
$3
select pg_sleep($4);
commit;
SQL
}

# 1. Revisar retiene la transacción; descartar llega mientras tanto y espera por la fila.
como "$X1" "$S1" "select api.alerta_revisar(gen_random_uuid(), '$ALERTA', 'Hablé con la familia') ->> 'estado';" 2 >/tmp/concurrencia_alertas_1.log 2>&1 &
PID=$!
sleep 0.5
set +e
como "$X2" "$S2" "select api.alerta_descartar(gen_random_uuid(), '$ALERTA', 'No corresponde') ->> 'estado';" 0 >/tmp/concurrencia_alertas_2.log 2>&1
R2=$?
wait "$PID"
R1=$?
set -e
R1TXT="$(grep -m1 -E 'REVISADA|ERROR' /tmp/concurrencia_alertas_1.log || true)"
R2TXT="$(grep -m1 -E 'DESCARTADA|ERROR' /tmp/concurrencia_alertas_2.log || true)"
ESTADO="$("${PSQL[@]}" -c "select estado || '|' || coalesce(nota, '-') || '|' || coalesce(motivo, '-') from app.alerta_asistencia where id = '$ALERTA'")"
AUDITORIAS="$("${PSQL[@]}" -c "select count(*) from app.auditoria where entidad = 'alerta_asistencia' and entidad_id = '$ALERTA'")"
echo "revisar (código $R1): $R1TXT"
echo "descartar (código $R2): $R2TXT"
echo "alerta: $ESTADO · auditorías: $AUDITORIAS"

if [[ "$R1" == "0" && "$R2" != "0" && "$R1TXT" == "REVISADA" && "$R2TXT" == *"ya fue marcada como revisada"* \
      && "$ESTADO" == "REVISADA|Hablé con la familia|-" && "$AUDITORIAS" == "1" ]]; then
  echo "OK: revisar y descartar a la vez dejan un solo cierre; el segundo ve que ya está revisada."
else
  echo "FALLO: el cierre simultáneo de la alerta no quedó coherente."
  exit 1
fi

# 2. Dos «Recalcular ahora» a la vez: se serializan y las dos quedan registradas.
como "$X1" "$S1" "select api.alertas_recalcular(gen_random_uuid()) ->> 'estado';" 1 >/tmp/concurrencia_alertas_3.log 2>&1 &
PID=$!
sleep 0.3
set +e
como "$X2" "$S2" "select api.alertas_recalcular(gen_random_uuid()) ->> 'estado';" 0 >/tmp/concurrencia_alertas_4.log 2>&1
R4=$?
wait "$PID"
R3=$?
set -e
R3TXT="$(grep -m1 -E 'HECHA|OMITIDA|FALLO|ERROR' /tmp/concurrencia_alertas_3.log || true)"
R4TXT="$(grep -m1 -E 'HECHA|OMITIDA|FALLO|ERROR' /tmp/concurrencia_alertas_4.log || true)"
EJECUCIONES="$("${PSQL[@]}" -c "select count(*) from app.alerta_ejecucion where origen = 'MANUAL' and estado = 'HECHA' and actor_id in ('$X1', '$X2')")"
echo "recalcular 1 (código $R3): $R3TXT"
echo "recalcular 2 (código $R4): $R4TXT"
echo "ejecuciones manuales hechas: $EJECUCIONES"
if [[ "$R3" == "0" && "$R4" == "0" && "$R3TXT" == "HECHA" && "$R4TXT" == "HECHA" && "$EJECUCIONES" == "2" ]]; then
  echo "OK: dos recálculos simultáneos se serializan y quedan registrados."
else
  echo "FALLO: los recálculos simultáneos no quedaron coherentes."
  exit 1
fi
