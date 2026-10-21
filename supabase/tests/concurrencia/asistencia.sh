#!/usr/bin/env bash
# E-10 y E-13 con dos sesiones reales a la vez:
#   a) dos laptops escanean al mismo alumno: un ingreso y un «DUPLICADO»;
#   b) ingreso y cierre simultáneos: el resultado es coherente (el estudiante
#      queda con su ingreso, no con F) en el orden ingreso→cierre y cierre→ingreso.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/asistencia.sh
# Requiere una base sin el año 2097 (npm run db:test:aislado la prepara) y psql.
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
# npm run db:test:aislado pasa la base efímera; la CI, la de su ejecución.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

if [[ "$("${PSQL[@]}" -c "select count(*) from app.anio_escolar where anio = 2097 or estado = 'ACTIVO'")" != "0" ]]; then
  echo "OMITIDA (no aprobada): la base ya tiene el año 2097 o un año activo."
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
         'concurrencia.asis.' || n || '.' || gen_random_uuid() || '@prueba.local', '', now(), now(), now(), '{}', '{}'
    from generate_series(1, 2) n
  returning id
), c as (
  insert into app.cuenta (id, tipo, nombres, apellidos) select id, 'PERSONAL', 'Prueba', 'Asistencia' from u returning id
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

# Año que cubre hoy (en estado ACTIVO), aula, dos estudiantes con carnet, horario de prueba y día lectivo.
read -r ANIO AULA E1 E2 < <("${PSQL[@]}" <<SQL
with a as (
  insert into app.anio_escolar (anio, inicio, fin, estado)
  values (extract(year from app.fecha_escolar())::int, make_date(extract(year from app.fecha_escolar())::int, 1, 2),
          make_date(extract(year from app.fecha_escolar())::int, 12, 30), 'ACTIVO')
  on conflict (anio) do update set estado = app.anio_escolar.estado returning id
), x as (
  insert into app.aula (anio_id, grado, seccion) select id, 5, 'Z' from a returning id, anio_id
), e as (
  insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
  values ('Concurrencia', 'Uno', '2012-01-01', '$X1'), ('Concurrencia', 'Dos', '2012-01-01', '$X1') returning id, nombres
), s as (
  insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, registrada_por)
  select e.id, x.id, x.anio_id, daterange(make_date(extract(year from app.fecha_escolar())::int, 1, 2), make_date(extract(year from app.fecha_escolar())::int, 12, 30), '[]'), 'REGISTRO', '$X1' from e, x returning estudiante_id
), l as (
  insert into app.lote_credencial (tipo, cantidad, huella_lote, emitido_por) values ('EMISION', 2, repeat('0', 64), '$X1') returning id
), c as (
  insert into app.credencial (estudiante_id, token_hash, lote_id, emitida_por)
  select e.id, encode(sha256(convert_to('CONCURRENCIA' || upper(e.nombres) || 'XXXXXXXXXXXXXX', 'UTF8')), 'hex'), l.id, '$X1' from e, l returning id
), h as (
  insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
  values (time '00:00', time '00:00', 0, time '23:59', time '23:58', time '23:59', 'Concurrencia') returning id
), k as (
  insert into app.calendario_excepcion (anio_id, fecha, alcance, tipo, motivo)
  select a.id, app.fecha_escolar(), 'INSTITUCION', 'JORNADA_ESPECIAL', 'Concurrencia' from a returning id
)
select (select id from a) || ' ' || (select id from x) || ' '
       || (select id from e where nombres = 'Uno') || ' ' || (select id from e where nombres = 'Dos')
  from (select 1) base, (select count(*) from c) cc, (select count(*) from h) hh, (select count(*) from k) kk;
SQL
)

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
delete from app.estado_diario_historial where estudiante_id in ('$E1', '$E2');
delete from app.estado_diario where estudiante_id in ('$E1', '$E2');
delete from app.hecho_asistencia where estudiante_id in ('$E1', '$E2');
delete from app.cierre_diario where aula_id = '$AULA';
delete from app.credencial where estudiante_id in ('$E1', '$E2');
delete from app.lote_credencial where emitido_por = '$X1';
delete from app.calendario_excepcion where motivo = 'Concurrencia';
delete from app.horario_version where motivo = 'Concurrencia';
delete from app.asignacion_estudiante where estudiante_id in ('$E1', '$E2');
delete from app.estudiante where id in ('$E1', '$E2');
delete from app.aula where id = '$AULA';
delete from app.anio_escolar where id = '$ANIO';
delete from app.operacion_idempotente where actor_id in ('$X1', '$X2');
delete from app.sesion_actividad where cuenta_id in ('$X1', '$X2');
delete from app.cuenta_rol where cuenta_id in ('$X1', '$X2');
delete from app.cuenta where id in ('$X1', '$X2');
delete from auth.sessions where user_id in ('$X1', '$X2');
delete from auth.users where id in ('$X1', '$X2');
SQL
  rm -f /tmp/concurrencia_asis_*.log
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
HOY="$("${PSQL[@]}" -c "select app.fecha_escolar()")"
fallo=0

# a) Dos laptops escanean al mismo alumno (E-10) ----------------------------------------------
como "$X1" "$S1" "select api.asistencia_ingreso_qr(gen_random_uuid(), 'CONCURRENCIAUNOXXXXXXXXXXXXXX') ->> 'resultado'" 2 >/tmp/concurrencia_asis_a1.log 2>&1 &
PID=$!
sleep 0.5
set +e
como "$X2" "$S2" "select api.asistencia_ingreso_qr(gen_random_uuid(), 'CONCURRENCIAUNOXXXXXXXXXXXXXX') ->> 'resultado'" 0 >/tmp/concurrencia_asis_a2.log 2>&1
RA2=$?
wait "$PID"
RA1=$?
set -e
INGRESOS="$("${PSQL[@]}" -c "select count(*) from app.hecho_asistencia where estudiante_id = '$E1' and tipo = 'INGRESO'")"
echo "a) sesión 1: $(grep -m1 -E 'CONFIRMADO|DUPLICADO' /tmp/concurrencia_asis_a1.log || echo '?') · sesión 2: $(grep -m1 -E 'CONFIRMADO|DUPLICADO' /tmp/concurrencia_asis_a2.log || echo '?') · ingresos: $INGRESOS"
if [[ "$INGRESOS" != "1" || "$RA1" != "0" || "$RA2" != "0" ]] || ! grep -q CONFIRMADO /tmp/concurrencia_asis_a1.log || ! grep -q DUPLICADO /tmp/concurrencia_asis_a2.log; then
  echo "FALLO a): dos escaneos simultáneos no dejaron un ingreso y un duplicado."
  fallo=1
fi

# b) Ingreso del segundo alumno y cierre del aula a la vez (E-13), en ambos órdenes -------------
cierre() { echo "select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', '$HOY', '$AULA') -> 'aulas' -> 0 ->> 'estado'"; }
ingreso() { echo "select api.asistencia_ingreso_qr(gen_random_uuid(), 'CONCURRENCIADOSXXXXXXXXXXXXXX') ->> 'resultado'"; }
# Orden 1: el cierre empieza primero y el ingreso llega mientras tanto.
como "$X1" "$S1" "$(cierre)" 2 >/tmp/concurrencia_asis_b1.log 2>&1 &
PID=$!
sleep 0.5
set +e
como "$X2" "$S2" "$(ingreso)" 0 >/tmp/concurrencia_asis_b2.log 2>&1
RB2=$?
wait "$PID"
RB1=$?
set -e
ESTADO="$("${PSQL[@]}" -c "select origen || '/' || clasificacion_final from app.estado_diario where estudiante_id = '$E2' and fecha = app.fecha_escolar()")"
echo "b1) cierre: código $RB1 · ingreso: código $RB2 · estado final del alumno 2: $ESTADO — $(grep -h -m1 -o 'ERROR: .*' /tmp/concurrencia_asis_b1.log /tmp/concurrencia_asis_b2.log || true)"
if [[ "$RB1" != "0" || "$RB2" != "0" || "$ESTADO" != "QR/TARDANZA" ]]; then
  echo "FALLO b1): con cierre e ingreso simultáneos el alumno no quedó con su ingreso."
  fallo=1
fi
# Orden 2: se deshace para repetir con el ingreso primero.
"${PSQL[@]}" -c "delete from app.estado_diario where estudiante_id = '$E2'; delete from app.hecho_asistencia where estudiante_id = '$E2'; delete from app.cierre_diario where aula_id = '$AULA'; delete from app.operacion_idempotente where actor_id in ('$X1', '$X2') and comando in ('cierre_diario.ejecutar')" >/dev/null
como "$X2" "$S2" "$(ingreso)" 2 >/tmp/concurrencia_asis_c2.log 2>&1 &
PID=$!
sleep 0.5
set +e
como "$X1" "$S1" "$(cierre)" 0 >/tmp/concurrencia_asis_c1.log 2>&1
RC1=$?
wait "$PID"
RC2=$?
set -e
ESTADO="$("${PSQL[@]}" -c "select origen || '/' || clasificacion_final from app.estado_diario where estudiante_id = '$E2' and fecha = app.fecha_escolar()")"
FALTAS="$("${PSQL[@]}" -c "select faltas from app.cierre_diario where aula_id = '$AULA' and deshecho_en is null")"
echo "b2) ingreso: código $RC2 · cierre: código $RC1 · estado final del alumno 2: $ESTADO · faltas del cierre: $FALTAS — $(grep -h -m1 -o 'ERROR: .*' /tmp/concurrencia_asis_c1.log /tmp/concurrencia_asis_c2.log || true)"
if [[ "$RC1" != "0" || "$RC2" != "0" || "$ESTADO" != "QR/TARDANZA" || "$FALTAS" != "0" ]]; then
  echo "FALLO b2): con ingreso y cierre simultáneos el resultado no fue coherente."
  fallo=1
fi

if [[ "$fallo" == "0" ]]; then
  echo "OK: un solo ingreso con dos escaneos (E-10) e ingreso/cierre coherentes en ambos órdenes (E-13)."
else
  exit 1
fi
