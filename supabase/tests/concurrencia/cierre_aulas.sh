#!/usr/bin/env bash
# Cierre del día por lista de aulas (N-185): dos auxiliares cierran a la vez listas que se
# cruzan (A+B y B+C). Cada aula debe quedar con un solo cierre vigente; el segundo en llegar
# ve «ya cerrada» en la compartida y cierra la suya; ninguno se interbloquea.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/cierre_aulas.sh
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

uuid() { cat /proc/sys/kernel/random/uuid; }
HOY="$("${PSQL[@]}" -c "select app.fecha_escolar()")"
X1="$(uuid)"; S1="$(uuid)"; X2="$(uuid)"; S2="$(uuid)"; ANIO="$(uuid)"; AA="$(uuid)"; AB="$(uuid)"; AC="$(uuid)"
"${PSQL[@]}" <<SQL >/dev/null
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                        created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
select id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cierre.' || id || '@prueba.local', '',
       now(), now(), now(), '{}', '{}'
  from unnest(array['$X1', '$X2']::uuid[]) id;
insert into app.cuenta (id, tipo, nombres, apellidos)
select id, 'PERSONAL', 'Prueba', 'Concurrencia' from unnest(array['$X1', '$X2']::uuid[]) id;
insert into app.cuenta_rol (cuenta_id, rol) values ('$X1', 'AUXILIAR'), ('$X2', 'AUXILIAR');
insert into auth.sessions (id, user_id, created_at, updated_at) values ('$S1', '$X1', now(), now()), ('$S2', '$X2', now(), now());
insert into app.sesion_actividad (session_id, cuenta_id) values ('$S1', '$X1'), ('$S2', '$X2');
-- Año activo que cubre hoy, tres aulas, horario abierto todo el día y hoy lectivo.
insert into app.anio_escolar (id, anio, inicio, fin, estado)
select '$ANIO', extract(year from app.fecha_escolar())::int,
       make_date(extract(year from app.fecha_escolar())::int, 1, 1),
       make_date(extract(year from app.fecha_escolar())::int, 12, 31), 'ACTIVO';
insert into app.aula (id, anio_id, grado, seccion)
values ('$AA', '$ANIO', 5, 'X'), ('$AB', '$ANIO', 5, 'Y'), ('$AC', '$ANIO', 5, 'Z');
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba de concurrencia');
insert into app.calendario_excepcion (anio_id, fecha, alcance, tipo, motivo)
values ('$ANIO', app.fecha_escolar(), 'INSTITUCION', 'JORNADA_ESPECIAL', 'Prueba de concurrencia');
SQL

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
begin;
set local session_replication_role = replica;
delete from app.auditoria where actor_id in ('$X1', '$X2');
delete from app.operacion_idempotente where actor_id in ('$X1', '$X2');
delete from app.cierre_diario where aula_id in ('$AA', '$AB', '$AC');
delete from app.calendario_excepcion where anio_id = '$ANIO';
delete from app.horario_version where motivo = 'Prueba de concurrencia';
delete from app.aula where anio_id = '$ANIO';
delete from app.anio_escolar where id = '$ANIO';
delete from app.sesion_actividad where cuenta_id in ('$X1', '$X2');
delete from app.cuenta_rol where cuenta_id in ('$X1', '$X2');
delete from app.cuenta where id in ('$X1', '$X2');
delete from auth.sessions where user_id in ('$X1', '$X2');
delete from auth.users where id in ('$X1', '$X2');
commit;
SQL
  rm -f /tmp/concurrencia_cierre_aulas_*.log
}
trap limpiar EXIT

cerrar() {  # $1 cuenta, $2 sesión, $3 aulas (uuid separados por coma), $4 espera antes de confirmar
  "${PSQL[@]}" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated', 'session_id', '$2')::text, true);
set local role authenticated;
select string_agg((e ->> 'aula') || ':' || (e ->> 'estado'), ' ' order by e ->> 'aula')
  from jsonb_array_elements(api.cierre_diario_ejecutar_aulas(gen_random_uuid(), '$HOY', array[$3]::uuid[]) -> 'aulas') e;
select pg_sleep($4);
commit;
SQL
}

# A+B retiene su transacción; B+C llega mientras tanto y espera por B.
cerrar "$X1" "$S1" "'$AA', '$AB'" 2 >/tmp/concurrencia_cierre_aulas_1.log 2>&1 &
PID=$!
sleep 0.5
set +e
cerrar "$X2" "$S2" "'$AB', '$AC'" 0 >/tmp/concurrencia_cierre_aulas_2.log 2>&1
R2=$?
wait "$PID"
R1=$?
set -e
R1TXT="$(grep -m1 -E 'CERRADA|ERROR' /tmp/concurrencia_cierre_aulas_1.log || true)"
R2TXT="$(grep -m1 -E 'CERRADA|ERROR' /tmp/concurrencia_cierre_aulas_2.log || true)"
CIERRES="$("${PSQL[@]}" -c "select string_agg(x.seccion || '=' || n, ',' order by x.seccion)
  from (select aula_id, count(*) as n from app.cierre_diario where aula_id in ('$AA', '$AB', '$AC') and deshecho_en is null group by aula_id) c
  join app.aula x on x.id = c.aula_id")"
echo "A+B (código $R1): $R1TXT"
echo "B+C (código $R2): $R2TXT"
echo "cierres vigentes por aula: $CIERRES"

if [[ "$R1" == "0" && "$R2" == "0" && "$R1TXT" == "5.º X:CERRADA 5.º Y:CERRADA" && "$R2TXT" == "5.º Y:YA_CERRADA 5.º Z:CERRADA" && "$CIERRES" == "X=1,Y=1,Z=1" ]]; then
  echo "OK: dos cierres simultáneos con un aula en común dejan un solo cierre por aula y el segundo la ve ya cerrada."
else
  echo "FALLO: el cierre simultáneo por lista de aulas no quedó coherente."
  exit 1
fi
