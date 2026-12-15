#!/usr/bin/env bash
# Límite de 5 intentos fallidos en 24 horas de las familias (N-112; revisión del 12-12-2026,
# hallazgo 10) con peticiones simultáneas. Con 4 fallidos ya guardados, llegan a la vez 4
# peticiones que fallarían (estudiante que no existe):
#   - registro público (api.familia_registro_reservar), misma huella de conexión;
#   - «Agregar estudiante» desde la sesión (api.familia_solicitar_vinculo), misma cuenta en 4
#     sesiones distintas (varios equipos: con una sola sesión ya se serializan por la fila de
#     app.sesion_actividad que actualiza cada petición).
# Sin el candado por la huella / la cuenta, las 4 leen «4 fallidos» y siguen (8 fallidos).
# Resultado esperado: una sola responde NO_VERIFICADO, las otras 3 LIMITADO y quedan 5 fallidos.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/familia_intentos.sh
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")
N=4
LOGS="$(mktemp -d /tmp/concurrencia_familia.XXXXXX)"

# Huella de conexión ficticia (64 hexadecimales, como la que calcula la API).
CONEXION="$("${PSQL[@]}" -c "select encode(sha256(convert_to('concurrencia-familia-' || gen_random_uuid(), 'UTF8')), 'hex')")"
AVISO="$("${PSQL[@]}" -c "select version from app.aviso_privacidad order by publicado_en desc limit 1")"

read -r FAM HUELLA_CUENTA SESIONES < <("${PSQL[@]}" -v n="$N" <<'SQL'
with u as (
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'familia.intentos.' || gen_random_uuid() || '@prueba.local', '', now(), now(), now(), '{}', '{}')
  returning id
), c as (
  insert into app.cuenta (id, tipo, nombres, apellidos) select id, 'FAMILIA', 'Prueba', 'Concurrencia' from u returning id
), ap as (
  insert into app.apoderado (cuenta_id, tipo_documento, numero_documento, telefono, privacidad_version, privacidad_aceptada_en)
  select id, 'DNI', '41234567', '987654321', (select version from app.aviso_privacidad order by publicado_en desc limit 1), now()
    from c returning cuenta_id
), s as (
  insert into auth.sessions (id, user_id, created_at, updated_at)
  select gen_random_uuid(), cuenta_id, now(), now() from ap, generate_series(1, :n)
  returning id, user_id
), sa as (
  -- Sesiones ya iniciadas: ninguna petición espera en el primer uso.
  insert into app.sesion_actividad (session_id, cuenta_id) select id, user_id from s returning session_id, cuenta_id
)
select min(cuenta_id::text) || ' ' || app.huella_contenido(to_jsonb('cuenta:' || min(cuenta_id::text))) || ' '
    || string_agg(session_id::text, ' ') from sa;
SQL
)
read -r -a SES <<<"$SESIONES"

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
begin;
set local session_replication_role = replica;
delete from app.registro_intento where huella_conexion in ('$CONEXION', '$HUELLA_CUENTA');
delete from app.operacion_idempotente where actor_id = '$FAM';
delete from app.sesion_actividad where cuenta_id = '$FAM';
delete from app.apoderado where cuenta_id = '$FAM';
delete from app.cuenta where id = '$FAM';
delete from auth.sessions where user_id = '$FAM';
delete from auth.users where id = '$FAM';
commit;
SQL
  rm -rf "$LOGS"
}
trap limpiar EXIT

# 4 fallidos previos de la conexión y de la cuenta (el quinto lo dará la primera petición).
"${PSQL[@]}" -c "insert into app.registro_intento (huella_conexion, resultado)
                 select h, 'FALLIDO' from unnest(array['$CONEXION', '$HUELLA_CUENTA']) h, generate_series(1, 4)" >/dev/null

registro() {  # $1 número de la petición
  "${PSQL[@]}" <<SQL
begin;
set local role service_role;
select api.familia_registro_reservar(gen_random_uuid(), '$CONEXION', 'intentos.$1.' || gen_random_uuid() || '@prueba.local',
         'Rosa', 'Prueba', 'DNI', '41234567', '987654321', '$AVISO',
         '99999999', '1999-01-01', 1::smallint, 'Z', 'MADRE') ->> 'estado';
select pg_sleep(1.5);
commit;
SQL
}

vinculo() {  # $1 sesión
  "${PSQL[@]}" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$FAM', 'role', 'authenticated', 'session_id', '$1')::text, true);
set local role authenticated;
select api.familia_solicitar_vinculo(gen_random_uuid(), '99999999', '1999-01-01', 1::smallint, 'Z', 'MADRE') ->> 'estado';
select pg_sleep(1.5);
commit;
SQL
}

pids=()
for i in $(seq 1 "$N"); do
  registro "$i" >"$LOGS/registro_$i.log" 2>&1 &
  pids+=($!)
  vinculo "${SES[$((i - 1))]}" >"$LOGS/vinculo_$i.log" 2>&1 &
  pids+=($!)
done
errores=0
for p in "${pids[@]}"; do wait "$p" || errores=$((errores + 1)); done

resumen() {  # $1 prefijo de los registros
  cat "$LOGS/$1"_*.log | { grep -E '^(NO_VERIFICADO|LIMITADO)$' || true; } | sort | uniq -c | awk '{printf "%s=%s ", $2, $1}'
}
R_REG="$(resumen registro)"
R_VIN="$(resumen vinculo)"
F_REG="$("${PSQL[@]}" -c "select count(*) from app.registro_intento where huella_conexion = '$CONEXION' and resultado = 'FALLIDO'")"
F_VIN="$("${PSQL[@]}" -c "select count(*) from app.registro_intento where huella_conexion = '$HUELLA_CUENTA' and resultado = 'FALLIDO'")"
echo "registro (misma conexión, $N a la vez): $R_REG— fallidos guardados: $F_REG"
echo "vínculo (misma cuenta, $N a la vez): $R_VIN— fallidos guardados: $F_VIN"
if [[ "$errores" != "0" ]]; then
  echo "FALLO: $errores petición(es) terminaron con error:"
  grep -h -m1 'ERROR' "$LOGS"/*.log || true
  exit 1
fi

ESPERADO="LIMITADO=$((N - 1)) NO_VERIFICADO=1 "
if [[ "$R_REG" == "$ESPERADO" && "$R_VIN" == "$ESPERADO" && "$F_REG" == "5" && "$F_VIN" == "5" ]]; then
  echo "OK: con peticiones simultáneas el tope de 5 fallidos se respeta (conexión y cuenta)."
else
  echo "FALLO: las peticiones simultáneas superaron el límite de 5 intentos fallidos."
  exit 1
fi
