#!/usr/bin/env bash
# RNF-01 con estudiantes (E-05, E-06), con dos sesiones reales a la vez:
#   a) dos auxiliares registran el mismo DNI en aulas distintas: queda un solo
#      estudiante con ese documento y el segundo recibe un rechazo de negocio;
#   b) dos cambios de aula simultáneos del mismo estudiante en la misma fecha:
#      se aplica uno, el otro se rechaza y no hay asignaciones superpuestas.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/estudiantes.sh
# Requiere una base sin el año 2099 (npm run db:test:aislado la prepara) y psql.
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
# npm run db:test:aislado pasa la base efímera; la CI, la de su ejecución.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

if [[ "$("${PSQL[@]}" -c "select count(*) from app.anio_escolar where anio = 2099")" != "0" ]]; then
  echo "OMITIDA (no aprobada): la base ya tiene el año 2099."
  exit 2
fi

read -r X1 S1 X2 S2 < <("${PSQL[@]}" <<'SQL'
with u as (
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'concurrencia.aux.' || n || '.' || gen_random_uuid() || '@prueba.local', '', now(), now(), now(), '{}', '{}'
    from generate_series(1, 2) n
  returning id
), c as (
  insert into app.cuenta (id, tipo, nombres, apellidos) select id, 'PERSONAL', 'Prueba', 'Concurrencia' from u returning id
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

read -r ANIO A1 A2 A3 < <("${PSQL[@]}" <<'SQL'
with a as (
  insert into app.anio_escolar (anio, inicio, fin) values (2099, '2099-03-01', '2099-12-20') returning id
), x as (
  insert into app.aula (anio_id, grado, seccion)
  select a.id, 1, s from a, unnest(array['X', 'Y', 'Z']) s returning id, seccion
)
select (select id from a) || ' ' || string_agg(id::text, ' ' order by seccion) from x;
SQL
)

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
delete from app.caso_revision where aula_id in ('$A1', '$A2', '$A3');
delete from app.asignacion_estudiante where anio_id = '$ANIO';
delete from app.documento_estudiante d using app.estudiante e
 where d.estudiante_id = e.id and e.creado_por in ('$X1', '$X2');
delete from app.estudiante where creado_por in ('$X1', '$X2');
delete from app.aula where anio_id = '$ANIO';
delete from app.anio_escolar where id = '$ANIO';
delete from app.operacion_idempotente where actor_id in ('$X1', '$X2');
delete from app.sesion_actividad where cuenta_id in ('$X1', '$X2');
delete from app.cuenta_rol where cuenta_id in ('$X1', '$X2');
delete from app.cuenta where id in ('$X1', '$X2');
delete from auth.sessions where user_id in ('$X1', '$X2');
delete from auth.users where id in ('$X1', '$X2');
SQL
  rm -f /tmp/concurrencia_est_*.log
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

fallo=0

# a) Mismo DNI a la vez ---------------------------------------------------------------------------
registrar() {  # $1 aula
  echo "select api.estudiante_registrar(gen_random_uuid(), 'Concurrencia', 'Prueba', '2012-01-01', 'DNI', '98989898', '$1', '2099-03-01') -> 'estudiante' ->> 'codigo'"
}
como "$X1" "$S1" "$(registrar "$A1")" 2 >/tmp/concurrencia_est_a1.log 2>&1 &
PID=$!
sleep 0.5
set +e
como "$X2" "$S2" "$(registrar "$A2")" 0 >/tmp/concurrencia_est_a2.log 2>&1
RA2=$?
wait "$PID"
RA1=$?
set -e
CON_DNI="$("${PSQL[@]}" -c "select count(*) from app.documento_estudiante where tipo = 'DNI' and numero = '98989898' and estado = 'VIGENTE'")"
echo "a) sesión 1: código $RA1 · sesión 2: código $RA2 — $(grep -m1 -o 'ERROR: .*' /tmp/concurrencia_est_a2.log || true)"
echo "a) estudiantes con ese DNI vigente: $CON_DNI"
if [[ "$CON_DNI" != "1" || "$RA1" != "0" || "$RA2" == "0" ]] || ! grep -q 'PT409\|documento' /tmp/concurrencia_est_a2.log; then
  echo "FALLO a): el mismo documento quedó duplicado o el rechazo no fue de negocio."
  fallo=1
fi

# b) Dos cambios de aula del mismo estudiante en la misma fecha -------------------------------
E="$("${PSQL[@]}" -c "select e.id from app.estudiante e join app.documento_estudiante d on d.estudiante_id = e.id where d.numero = '98989898' and d.estado = 'VIGENTE'")"
cambiar() {  # $1 aula destino
  echo "select api.estudiante_cambiar_aula(gen_random_uuid(), '$E', '$1', '2099-05-04', 'Prueba de concurrencia') -> 'estudiante' ->> 'codigo'"
}
como "$X1" "$S1" "$(cambiar "$A2")" 2 >/tmp/concurrencia_est_b1.log 2>&1 &
PID=$!
sleep 0.5
set +e
como "$X2" "$S2" "$(cambiar "$A3")" 0 >/tmp/concurrencia_est_b2.log 2>&1
RB2=$?
wait "$PID"
RB1=$?
set -e
read -r TOTAL SOLAPES AULA_D < <("${PSQL[@]}" -F ' ' -c "
select count(*),
       (select count(*) from app.asignacion_estudiante a join app.asignacion_estudiante b
           on a.estudiante_id = b.estudiante_id and a.id < b.id and a.vigencia && b.vigencia
         where a.estudiante_id = '$E'),
       (select seccion from app.aula where id = (app.asignacion_en_fecha('$E', '2099-05-04')).aula_id)
  from app.asignacion_estudiante where estudiante_id = '$E'")
echo "b) sesión 1: código $RB1 · sesión 2: código $RB2 — $(grep -m1 -o 'ERROR: .*' /tmp/concurrencia_est_b2.log || true)"
echo "b) asignaciones: $TOTAL · superpuestas: $SOLAPES · aula en D: $AULA_D"
if [[ "$TOTAL" != "2" || "$SOLAPES" != "0" || "$AULA_D" != "Y" || "$RB1" != "0" || "$RB2" == "0" ]]; then
  echo "FALLO b): los cambios simultáneos dejaron asignaciones incoherentes."
  fallo=1
fi

if [[ "$fallo" == "0" ]]; then
  echo "OK: sin documentos duplicados ni asignaciones superpuestas bajo concurrencia."
else
  exit 1
fi
