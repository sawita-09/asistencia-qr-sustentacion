#!/usr/bin/env bash
# Invariante 11 y E-19 bajo concurrencia (auditoría 20-10-2026), con dos sesiones reales:
#   a) el cierre mensual y una anulación de justificación del mismo mes a la vez, en los
#      dos órdenes: la instantánea VIGENTE coincide con el estado vivo
#        a1) la anulación empieza primero: el cierre la espera y la refleja;
#        a2) el cierre empieza primero: la anulación lo espera y ve el mes cerrado;
#   b) cerrar el año y reabrir un mes a la vez: nunca queda un año CERRADO con un mes
#      abierto, en ninguno de los dos órdenes.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/cierre_mensual.sh
# Requiere una base sin año que abarque el mes anterior (npm run db:test:aislado la prepara) y psql.
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
# npm run db:test:aislado pasa la base efímera; la CI, la de su ejecución.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

if [[ "$("${PSQL[@]}" -c "select count(*) from app.anio_escolar where daterange(inicio, fin, '[]') @> (date_trunc('month', app.fecha_escolar()) - interval '1 month')::date")" != "0" ]]; then
  echo "OMITIDA (no aprobada): la base ya tiene un año escolar que abarca el mes anterior."
  exit 2
fi
if [[ "$("${PSQL[@]}" -c "select count(*) from app.horario_version")" != "0" ]]; then
  echo "OMITIDA (no aprobada): la base ya tiene un horario configurado."
  exit 2
fi

read -r X1 S1 X2 S2 < <("${PSQL[@]}" <<'SQL'
with u as (
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'concurrencia.mes.' || n || '.' || gen_random_uuid() || '@prueba.local', '', now(), now(), now(), '{}', '{}'
    from generate_series(1, 2) n
  returning id
), c as (
  insert into app.cuenta (id, tipo, nombres, apellidos) select id, 'PERSONAL', 'Prueba', 'Mensual' from u returning id
), r as (
  insert into app.cuenta_rol (cuenta_id, rol) select id, 'ADMIN' from c returning cuenta_id
), s as (
  insert into auth.sessions (id, user_id, created_at, updated_at)
  select gen_random_uuid(), cuenta_id, now(), now() from r returning id, user_id
)
select string_agg(user_id || ' ' || id, ' ' order by user_id) from s;
SQL
)

# Año EN_CIERRE que va del primer día del mes anterior al último día de ese mes, un aula y un estudiante.
read -r ANIO AULA E1 MES D1 D2 < <("${PSQL[@]}" <<SQL
with p as (select (date_trunc('month', app.fecha_escolar()) - interval '1 month')::date as mes,
                  (date_trunc('month', app.fecha_escolar()) - interval '1 day')::date as fin),
a as (insert into app.anio_escolar (anio, inicio, fin, estado) select extract(year from mes)::int, mes, fin, 'EN_CIERRE' from p returning id, inicio),
x as (insert into app.aula (anio_id, grado, seccion) select id, 5, 'W' from a returning id, anio_id),
e as (insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por) values ('Concurrencia', 'Mes', '2012-01-01', '$X1') returning id),
s as (insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, registrada_por)
      select e.id, x.id, x.anio_id, daterange(a.inicio, (select fin from p), '[]'), 'REGISTRO', '$X1' from e, x, a returning estudiante_id),
h as (insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
      values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Concurrencia mensual') returning id)
select (select id from a) || ' ' || (select id from x) || ' ' || (select id from e) || ' ' || (select mes from p) || ' '
       || (select d::date from p, generate_series(p.mes, p.mes + 6, interval '1 day') d where extract(isodow from d) <= 5 limit 1)
       || ' '
       || (select d::date from p, generate_series(p.mes, p.mes + 6, interval '1 day') d where extract(isodow from d) <= 5 offset 1 limit 1)
  from (select count(*) from s) ss, (select count(*) from h) hh;
SQL
)

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
delete from app.aviso_interno where referencia ->> 'aula_id' = '$AULA';
delete from app.cierre_mensual_fila where cierre_id in (select id from app.cierre_mensual where aula_id = '$AULA');
delete from app.cierre_mensual where aula_id = '$AULA';
delete from app.justificacion_fecha where estudiante_id = '$E1';
delete from app.estado_diario_historial where estudiante_id = '$E1';
delete from app.estado_diario where estudiante_id = '$E1';
delete from app.hecho_asistencia where estudiante_id = '$E1';
delete from app.justificacion where estudiante_id = '$E1';
delete from app.cierre_diario where aula_id = '$AULA';
delete from app.horario_version where motivo = 'Concurrencia mensual';
delete from app.asignacion_estudiante where estudiante_id = '$E1';
delete from app.estudiante where id = '$E1';
delete from app.aula where id = '$AULA';
delete from app.anio_escolar where id = '$ANIO';
delete from app.operacion_idempotente where actor_id in ('$X1', '$X2');
delete from app.sesion_actividad where cuenta_id in ('$X1', '$X2');
delete from app.cuenta_rol where cuenta_id in ('$X1', '$X2');
delete from app.cuenta where id in ('$X1', '$X2');
delete from auth.sessions where user_id in ('$X1', '$X2');
delete from auth.users where id in ('$X1', '$X2');
SQL
  rm -f /tmp/concurrencia_mes_*.log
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

# Preparación: justificación del primer día lectivo y cierre de todos los días del mes.
como "$X2" "$S2" "select api.justificacion_registrar(gen_random_uuid(), '$E1', array['$D1'::date], 'FALTA', 'Certificado') ->> 'omitidas'" 0 >/dev/null
como "$X2" "$S2" "select api.justificacion_registrar(gen_random_uuid(), '$E1', array['$D2'::date], 'FALTA', 'Certificado') ->> 'omitidas'" 0 >/dev/null
como "$X1" "$S1" "select count(*) from (select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', g::date, '$AULA') from generate_series('$MES'::date, ('$MES'::date + interval '1 month - 1 day')::date, interval '1 day') g where extract(isodow from g) <= 5) t" 0 >/dev/null
J1="$("${PSQL[@]}" -c "select j.id from app.justificacion j join app.justificacion_fecha f on f.justificacion_id = j.id where j.estudiante_id = '$E1' and f.fecha = '$D1'")"
J2="$("${PSQL[@]}" -c "select j.id from app.justificacion j join app.justificacion_fecha f on f.justificacion_id = j.id where j.estudiante_id = '$E1' and f.fecha = '$D2'")"
celda() {  # $1 fecha → símbolo en la versión VIGENTE
  "${PSQL[@]}" -c "select f.celdas -> (extract(day from '$1'::date)::int - 1) ->> 's' from app.cierre_mensual c join app.cierre_mensual_fila f on f.cierre_id = c.id where c.aula_id = '$AULA' and c.estado = 'VIGENTE'"
}

# a1) La anulación empieza primero y el cierre llega mientras (invariante 11) ---------------------------------
como "$X2" "$S2" "select api.justificacion_anular(gen_random_uuid(), '$J2', 'Registrada por error') -> 'justificacion' ->> 'estado'" 2 >/tmp/concurrencia_mes_a0.log 2>&1 &
PID=$!
sleep 0.7
set +e
como "$X1" "$S1" "select api.cierre_mensual_ejecutar(gen_random_uuid(), '$MES', 'SECUNDARIA') -> 'aulas' -> 0 ->> 'estado'" 0 >/tmp/concurrencia_mes_a0c.log 2>&1
RA0C=$?
wait "$PID"
RA0=$?
set -e
VIVO0="$("${PSQL[@]}" -c "select coalesce((select clasificacion_final from app.estado_diario where estudiante_id = '$E1' and fecha = '$D2'), 'SIN_ESTADO')")"
CELDA0="$(celda "$D2")"
echo "a1) anular justificación: código $RA0 · cierre mensual: código $RA0C ($(grep -h -m1 -o 'ERROR: .*' /tmp/concurrencia_mes_a0c.log || echo 'aceptado')) · estado vivo: $VIVO0 · celda de la versión vigente: $CELDA0"
if [[ "$RA0" != "0" || "$RA0C" != "0" || "$VIVO0" != "FALTA" || "$CELDA0" != "F" ]]; then
  echo "FALLO a1): el cierre no esperó a la anulación en curso: su instantánea no refleja el estado vivo."
  fallo=1
fi
# Reapertura para repetir con el otro orden.
como "$X1" "$S1" "select api.cierre_mensual_reabrir(gen_random_uuid(), '$AULA', '$MES', 'Prueba de concurrencia') ->> 'estado'" 0 >/dev/null

# a2) El cierre empieza primero y la anulación llega mientras (invariante 11) --------------------------------
como "$X1" "$S1" "select api.cierre_mensual_ejecutar(gen_random_uuid(), '$MES', 'SECUNDARIA') -> 'aulas' -> 0 ->> 'estado'" 2 >/tmp/concurrencia_mes_a1.log 2>&1 &
PID=$!
sleep 0.7
set +e
como "$X2" "$S2" "select api.justificacion_anular(gen_random_uuid(), '$J1', 'Registrada por error') -> 'justificacion' ->> 'estado'" 0 >/tmp/concurrencia_mes_a2.log 2>&1
RA2=$?
wait "$PID"
RA1=$?
set -e
VIVO="$("${PSQL[@]}" -c "select coalesce((select clasificacion_final from app.estado_diario where estudiante_id = '$E1' and fecha = '$D1'), 'SIN_ESTADO')")"
CELDA="$(celda "$D1")"
echo "a2) cierre mensual: código $RA1 · anular justificación: código $RA2 ($(grep -h -m1 -o 'ERROR: .*' /tmp/concurrencia_mes_a2.log || echo 'aceptada')) · estado vivo: $VIVO · celda de la versión vigente: $CELDA"
if [[ "$RA1" != "0" || "$CELDA" != "J" || "$VIVO" != "JUSTIFICADA" || "$RA2" == "0" ]]; then
  echo "FALLO a2): la instantánea del cierre mensual no coincide con el estado vivo, o la modificación entró en un mes cerrado."
  fallo=1
fi

# b) Cerrar el año y reabrir el mes a la vez, en ambos órdenes (E-19) ---------------------------------------
# Orden 1: el cierre del año empieza primero y la reapertura llega mientras tanto.
como "$X1" "$S1" "select api.anio_cerrar(gen_random_uuid(), '$ANIO') ->> 'estado'" 2 >/tmp/concurrencia_mes_b1.log 2>&1 &
PID=$!
sleep 0.7
set +e
como "$X2" "$S2" "select api.cierre_mensual_reabrir(gen_random_uuid(), '$AULA', '$MES', 'Corrección tardía') ->> 'estado'" 0 >/tmp/concurrencia_mes_b2.log 2>&1
RB2=$?
wait "$PID"
RB1=$?
set -e
ESTADO="$("${PSQL[@]}" -c "select estado from app.anio_escolar where id = '$ANIO'")"
ABIERTOS="$("${PSQL[@]}" -c "select jsonb_array_length(app.meses_abiertos_del_anio('$ANIO'))")"
echo "b1) cerrar año: código $RB1 · reabrir mes: código $RB2 ($(grep -h -m1 -o 'ERROR: .*' /tmp/concurrencia_mes_b2.log || echo 'aceptada')) · año: $ESTADO · meses abiertos: $ABIERTOS"
if [[ "$RB1" != "0" || "$RB2" == "0" || "$ESTADO" != "CERRADO" || "$ABIERTOS" != "0" ]]; then
  echo "FALLO b1): el año quedó cerrado con un mes abierto (o la reapertura no se rechazó)."
  fallo=1
fi
# Orden 2: se reabre el año, la reapertura del mes empieza primero y el cierre del año llega mientras tanto.
como "$X1" "$S1" "select api.anio_reabrir(gen_random_uuid(), '$ANIO', 'Prueba de concurrencia') ->> 'estado'" 0 >/dev/null
como "$X2" "$S2" "select api.cierre_mensual_reabrir(gen_random_uuid(), '$AULA', '$MES', 'Corrección tardía') ->> 'estado'" 2 >/tmp/concurrencia_mes_c2.log 2>&1 &
PID=$!
sleep 0.7
set +e
como "$X1" "$S1" "select api.anio_cerrar(gen_random_uuid(), '$ANIO') ->> 'estado'" 0 >/tmp/concurrencia_mes_c1.log 2>&1
RC1=$?
wait "$PID"
RC2=$?
set -e
ESTADO="$("${PSQL[@]}" -c "select estado from app.anio_escolar where id = '$ANIO'")"
ABIERTOS="$("${PSQL[@]}" -c "select jsonb_array_length(app.meses_abiertos_del_anio('$ANIO'))")"
echo "b2) reabrir mes: código $RC2 · cerrar año: código $RC1 ($(grep -h -m1 -o 'ERROR: .*' /tmp/concurrencia_mes_c1.log || echo 'aceptado')) · año: $ESTADO · meses abiertos: $ABIERTOS"
if [[ "$RC2" != "0" || "$RC1" == "0" || "$ESTADO" != "REABIERTO" || "$ABIERTOS" != "1" ]]; then
  echo "FALLO b2): con el mes reabierto, el año no debió cerrarse."
  fallo=1
fi

if [[ "$fallo" == "0" ]]; then
  echo "OK: la instantánea mensual coincide con el estado vivo (invariante 11) y el año nunca se cierra con un mes abierto (E-19)."
else
  exit 1
fi
