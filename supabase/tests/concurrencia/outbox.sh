#!/usr/bin/env bash
# Outbox (RF-NOT-02, N-147, N-151): 1) dos despachadores reclaman a la vez y nunca toman la
# misma entrega (SKIP LOCKED); 2) un aviso que un despachador está reclamando no se reemplaza,
# y uno que se está reemplazando no se reclama. Sin los bloqueos podría enviarse dos veces o
# retirarse un aviso que ya salió.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/outbox.sh
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

# Los avisos solo nacen para fechas del año que ve la familia (N-138): se usa el año actual,
# que la base efímera no tiene (las pruebas pgTAP deshacen todo).
ANIO="$("${PSQL[@]}" -c "select extract(year from app.fecha_escolar())::int")"
if [[ "$("${PSQL[@]}" -c "select count(*) from app.anio_escolar where anio = $ANIO")" != "0" ]]; then
  echo "OMITIDA (no aprobada): ya existe el año $ANIO en esta base."
  exit 2
fi

# Dos estudiantes, cada uno con una familia aprobada y una suscripción activa.
read -r PER FAM1 FAM2 E1 E2 < <("${PSQL[@]}" -v anio="$ANIO" <<'SQL'
with u as (
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'outbox.' || n || '.' || gen_random_uuid() || '@prueba.local', '', now(), now(), now(), '{}', '{}'
    from generate_series(1, 3) n
  returning id
), numeradas as (
  select id, row_number() over (order by id) n from u
), c as (
  insert into app.cuenta (id, tipo, nombres, apellidos)
  select id, case when n = 1 then 'PERSONAL' else 'FAMILIA' end, 'Prueba', 'Concurrencia' from numeradas returning id, tipo
), ap as (
  insert into app.apoderado (cuenta_id, tipo_documento, numero_documento, telefono, privacidad_version, privacidad_aceptada_en)
  select id, 'DNI', '41234567', '987654321', (select version from app.aviso_privacidad order by publicado_en desc limit 1), now()
    from c where tipo = 'FAMILIA' returning cuenta_id
), apn as (
  select cuenta_id, row_number() over (order by cuenta_id) n from ap
), anio as (
  insert into app.anio_escolar (anio, inicio, fin, estado)
  values (:anio, make_date(:anio, 1, 1), make_date(:anio, 12, 31), 'REABIERTO') returning id, inicio, fin
), aula as (
  insert into app.aula (anio_id, grado, seccion) select id, 1, 'Z' from anio returning id, anio_id
), est as (
  insert into app.estudiante (apellidos, nombres, fecha_nacimiento)
  select 'Concurrencia', 'Outbox ' || n, '2012-05-01' from generate_series(1, 2) n returning id, nombres
), estn as (
  select id, row_number() over (order by nombres) n from est
), asig as (
  insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen)
  select estn.id, aula.id, aula.anio_id, daterange(anio.inicio, anio.fin, '[]'), 'REGISTRO' from estn, aula, anio
  returning estudiante_id
), vin as (
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id,
                                     estado, aprobado_por, aprobado_en, verificacion, resuelto_por, resuelto_en)
  select apn.cuenta_id, estn.id, 'MADRE', 'DNI', 1, 'Z', aula.id, 'APROBADO',
         (select id from c where tipo = 'PERSONAL'), now(), 'PRESENCIAL', (select id from c where tipo = 'PERSONAL'), now()
    from apn join estn using (n), aula
  returning apoderado_id
), sus as (
  insert into app.suscripcion (apoderado_id, destino)
  select apoderado_id, jsonb_build_object('endpoint', 'https://fcm.googleapis.com/fcm/send/' || apoderado_id) from vin returning id
)
select (select id from c where tipo = 'PERSONAL') || ' '
    || (select string_agg(cuenta_id::text, ' ' order by n) from apn) || ' '
    || (select string_agg(id::text, ' ' order by n) from estn)
  from (select count(*) from sus) x;
SQL
)

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
begin;
set local session_replication_role = replica;
delete from app.entrega where outbox_id in (select id from app.outbox where estudiante_id in ('$E1', '$E2'));
delete from app.outbox where estudiante_id in ('$E1', '$E2');
delete from app.suscripcion where apoderado_id in ('$FAM1', '$FAM2');
delete from app.vinculo_apoderado where apoderado_id in ('$FAM1', '$FAM2');
delete from app.apoderado where cuenta_id in ('$FAM1', '$FAM2');
delete from app.asignacion_estudiante where estudiante_id in ('$E1', '$E2');
delete from app.estudiante where id in ('$E1', '$E2');
delete from app.aula where anio_id in (select id from app.anio_escolar where anio = $ANIO);
delete from app.anio_escolar where anio = $ANIO;
delete from app.cuenta where id in ('$PER', '$FAM1', '$FAM2');
delete from auth.users where id in ('$PER', '$FAM1', '$FAM2');
commit;
SQL
  rm -f /tmp/concurrencia_outbox_*.log
}
trap limpiar EXIT

reclamar() {  # $1 límite, $2 espera antes de confirmar: imprime las entregas reclamadas, una por línea
  "${PSQL[@]}" <<SQL
begin;
set local role service_role;
select e ->> 'entrega_id' from jsonb_array_elements(api.outbox_reclamar($1) -> 'entregas') e;
select pg_sleep($2);
commit;
SQL
}

# 1) 30 avisos de E1; dos despachadores piden 20 cada uno, casi a la vez. ------------------------------------
"${PSQL[@]}" -c "select count(app.outbox_encolar('$E1', app.fecha_escolar(), 'CLASIFICACION', false, null,
                  '{\"clasificacion\": \"FALTA\"}', null)) from generate_series(1, 30)" >/dev/null
reclamar 20 2 >/tmp/concurrencia_outbox_1.log 2>&1 &
PID1=$!
sleep 0.5
set +e
INICIO2="$(date +%s%N)"
reclamar 20 0 >/tmp/concurrencia_outbox_2.log 2>&1
R2=$?
# SKIP LOCKED: el segundo no espera a que el primero confirme (lo retiene 2 s).
MS2="$(( ($(date +%s%N) - INICIO2) / 1000000 ))"
wait "$PID1"
R1=$?
set -e
N1="$(grep -cE '^[0-9a-f-]{36}$' /tmp/concurrencia_outbox_1.log || true)"
N2="$(grep -cE '^[0-9a-f-]{36}$' /tmp/concurrencia_outbox_2.log || true)"
REPETIDAS="$(cat /tmp/concurrencia_outbox_1.log /tmp/concurrencia_outbox_2.log | grep -E '^[0-9a-f-]{36}$' | sort | uniq -d | wc -l)"
ESTADO1="$("${PSQL[@]}" -c "select count(*) filter (where e.estado = 'RECLAMADA' and e.intentos = 1) || '/' || count(*)
                             from app.entrega e join app.outbox o on o.id = e.outbox_id where o.estudiante_id = '$E1'")"
echo "1) despachador 1: código $R1, $N1 entregas; despachador 2: código $R2, $N2 entregas en $MS2 ms; repetidas: $REPETIDAS; reclamadas una vez: $ESTADO1"
OK1=false
if [[ "$R1" == "0" && "$R2" == "0" && "$N1" == "20" && "$N2" == "10" && "$REPETIDAS" == "0" && "$ESTADO1" == "30/30" && "$MS2" -lt 1200 ]]; then
  OK1=true
fi

# 2a) El despachador reclama el aviso de E2 y lo retiene; a la vez, un cambio del día intenta reemplazarlo. -----
"${PSQL[@]}" -c "select app.outbox_encolar('$E2', app.fecha_escolar(), 'CLASIFICACION', false, null, '{\"clasificacion\": \"FALTA\"}', null)" >/dev/null
reclamar 5 2 >/tmp/concurrencia_outbox_3.log 2>&1 &
PID3=$!
sleep 0.5
set +e
REEMPLAZO_A="$("${PSQL[@]}" -c "select (app.outbox_reemplazar('$E2', app.fecha_escolar())).reemplazados" 2>&1)"
wait "$PID3"
R3=$?
set -e
ESTADO2A="$("${PSQL[@]}" -c "select string_agg(o.estado || '/' || e.estado, ',') from app.outbox o join app.entrega e on e.outbox_id = o.id
                              where o.estudiante_id = '$E2'")"
echo "2a) reclamo primero (código $R3): reemplazados $REEMPLAZO_A; aviso/entrega: $ESTADO2A"
OK2A=false
if [[ "$R3" == "0" && "$REEMPLAZO_A" == "0" && "$ESTADO2A" == "ACTIVO/RECLAMADA" ]]; then
  OK2A=true
fi

# 2b) Al revés: el reemplazo de un aviso nuevo de E2 retiene sus filas; a la vez, el despachador reclama. ------
"${PSQL[@]}" -c "select app.outbox_encolar('$E2', app.fecha_escolar(), 'CLASIFICACION', false, null, '{\"clasificacion\": \"JUSTIFICADA\"}', null)" >/dev/null
"${PSQL[@]}" <<SQL >/tmp/concurrencia_outbox_4.log 2>&1 &
begin;
select (app.outbox_reemplazar('$E2', app.fecha_escolar())).reemplazados;
select pg_sleep(2);
commit;
SQL
PID4=$!
sleep 0.5
set +e
reclamar 5 0 >/tmp/concurrencia_outbox_5.log 2>&1
R5=$?
wait "$PID4"
R4=$?
set -e
N5="$(grep -cE '^[0-9a-f-]{36}$' /tmp/concurrencia_outbox_5.log || true)"
ESTADO2B="$("${PSQL[@]}" -c "select o.estado || '/' || e.estado from app.outbox o join app.entrega e on e.outbox_id = o.id
                              where o.estudiante_id = '$E2' and o.datos ->> 'clasificacion' = 'JUSTIFICADA'")"
echo "2b) reemplazo primero (código $R4, $(head -1 /tmp/concurrencia_outbox_4.log) reemplazado): el despachador (código $R5) tomó $N5; aviso/entrega: $ESTADO2B"
OK2B=false
if [[ "$R4" == "0" && "$R5" == "0" && "$N5" == "0" && "$ESTADO2B" == "REEMPLAZADO/DESCARTADA" ]]; then
  OK2B=true
fi

if $OK1 && $OK2A && $OK2B; then
  echo "OK: ninguna entrega se reclamó dos veces y el reemplazo nunca retira un aviso que se está enviando."
else
  echo "FALLO: el despacho y el reemplazo de avisos no están bien aislados."
  exit 1
fi
