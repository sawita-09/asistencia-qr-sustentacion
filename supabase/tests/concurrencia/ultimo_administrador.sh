#!/usr/bin/env bash
# Escenario E-02: dos administradores se desactivan mutuamente al mismo tiempo.
# Sin la fila guardiana, ambos cambios se confirmarían y no quedaría ningún
# administrador activo. Resultado esperado: exactamente uno sigue activo.
#
# Uso: DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/ultimo_administrador.sh
# Requiere la base local levantada (npm run db:start) y psql.
set -euo pipefail

# Sin valor predeterminado: el 54322 es la base local de demostración, que no se toca.
# npm run db:test:aislado pasa la base efímera; la CI, la de su ejecución.
if [[ -z "${DB_URL:-}" ]]; then
  echo "OMITIDA (no aprobada): indica DB_URL (por ejemplo, npm run db:test:aislado)."
  exit 2
fi
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -At "$DB_URL")

if [[ "$("${PSQL[@]}" -c "select count(*) from app.cuenta c join app.cuenta_rol r on r.cuenta_id = c.id and r.rol = 'ADMIN' and r.revocado_en is null where c.estado = 'ACTIVA'")" != "0" ]]; then
  echo "OMITIDA (no aprobada): ya existen administradores activos en esta base."
  echo "Ejecútala en una base vacía: bash supabase/tests/entorno_aislado.sh"
  exit 2
fi

read -r A SA B SB < <("${PSQL[@]}" <<'SQL'
with u as (
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
  select gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'concurrencia.' || n || '.' || gen_random_uuid() || '@prueba.local', '', now(), now(), now(), '{}', '{}'
    from generate_series(1, 2) n
  returning id
), c as (
  insert into app.cuenta (id, tipo, nombres, apellidos) select id, 'PERSONAL', 'Prueba', 'Concurrencia' from u returning id
), r as (
  insert into app.cuenta_rol (cuenta_id, rol) select id, 'ADMIN' from c returning cuenta_id
), s as (
  insert into auth.sessions (id, user_id, created_at, updated_at)
  select gen_random_uuid(), cuenta_id, now(), now() from r returning id, user_id
), sa as (
  -- Sesiones ya iniciadas: así ninguna de las dos espera en el primer uso de
  -- la sesión y ambas pasan los controles iniciales a la vez (el caso peligroso).
  insert into app.sesion_actividad (session_id, cuenta_id)
  select id, user_id from s returning session_id, cuenta_id
)
select string_agg(cuenta_id || ' ' || session_id, ' ' order by cuenta_id) from sa;
SQL
)

limpiar() {
  "${PSQL[@]}" <<SQL >/dev/null
delete from app.operacion_idempotente where actor_id in ('$A', '$B');
delete from app.sesion_actividad where cuenta_id in ('$A', '$B');
delete from app.cuenta_rol where cuenta_id in ('$A', '$B');
delete from app.cuenta where id in ('$A', '$B');
delete from auth.sessions where user_id in ('$A', '$B');
delete from auth.users where id in ('$A', '$B');
SQL
}
trap limpiar EXIT

desactivar() {  # $1 actor, $2 sesión, $3 objetivo, $4 espera tras el cambio
  "${PSQL[@]}" <<SQL
begin;
select set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated', 'session_id', '$2')::text, true);
set local role authenticated;
select api.personal_cambiar_estado(gen_random_uuid(), '$3', 'INACTIVA', 'Prueba de concurrencia') ->> 'estado';
select pg_sleep($4);
commit;
SQL
}

desactivar "$A" "$SA" "$B" 2 >/tmp/concurrencia_s1.log 2>&1 &
PID1=$!
sleep 0.5
set +e
desactivar "$B" "$SB" "$A" 0 >/tmp/concurrencia_s2.log 2>&1
R2=$?
wait "$PID1"
R1=$?
set -e

ACTIVOS="$("${PSQL[@]}" -c "select count(*) from app.cuenta where id in ('$A', '$B') and estado = 'ACTIVA'")"

echo "sesión 1 (A desactiva a B): código $R1"
echo "sesión 2 (B desactiva a A): código $R2 — $(grep -m1 -o 'ERROR: .*' /tmp/concurrencia_s2.log || true)"
echo "administradores activos al final: $ACTIVOS"
rm -f /tmp/concurrencia_s1.log /tmp/concurrencia_s2.log

if [[ "$ACTIVOS" == "1" && "$R1" == "0" && "$R2" != "0" ]]; then
  echo "OK: queda exactamente un administrador activo."
else
  echo "FALLO: la regla del último administrador no se cumplió con operaciones simultáneas."
  exit 1
fi
