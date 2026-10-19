-- =============================================================================
-- Operaciones idempotentes
-- Requisitos: RF-ASI-05, RNF-01 · Base Maestra §9.5 · ADR-07
-- Qué hace:   guarda el resultado de cada comando por su operation_id para que
--             un reintento devuelva el mismo resultado sin repetir efectos.
--               - Misma clave, mismo actor, mismo comando y mismo contenido:
--                 se devuelve el resultado anterior.
--               - Misma clave con cualquier otra diferencia: conflicto (409).
-- Uso en cada RPC de comando:
--   v_previo := app.idempotencia_iniciar(p_operation_id, 'comando', v_payload);
--   if v_previo is not null then return v_previo; end if;
--   ... efectos del comando ...
--   perform app.idempotencia_registrar(p_operation_id, 'comando', v_payload, v_resultado);
-- Reversión:  no aplica (estructura inicial).
-- =============================================================================

create table app.operacion_idempotente (
  operation_id  uuid primary key,
  tipo_actor    text not null,
  actor_id      uuid,
  actor_sistema text,
  comando       text not null,
  huella        text not null,
  resultado     jsonb not null,
  registrado_en timestamptz not null default clock_timestamp(),
  constraint operacion_comando_formato check (comando ~ '^[a-z][a-z0-9_.]{2,80}$'),
  constraint operacion_huella_formato check (huella ~ '^[0-9a-f]{64}$')
);

comment on table app.operacion_idempotente is
  'Resultado confirmado de cada comando por operation_id (ADR-07). Se conserva '
  'durante la vida del dato: no hay caducidad corta que vuelva inseguro un reintento tardío.';

alter table app.operacion_idempotente enable row level security;

-- Huella canónica del contenido: jsonb normaliza el orden de las claves.
create function app.huella_contenido(p_contenido jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_contenido::text, 'UTF8')), 'hex');
$$;

-- Comprueba la clave antes de ejecutar el comando. Serializa los intentos
-- concurrentes con la misma clave mediante un bloqueo de transacción.
create function app.idempotencia_iniciar(
  p_operation_id uuid,
  p_comando text,
  p_contenido jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_actor record;
  v_previa app.operacion_idempotente;
begin
  if p_operation_id is null then
    perform app.lanzar('operacion_sin_identificador', 'La operación no tiene identificador.', 422);
  end if;

  select * into v_actor from app.actor_actual();

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text, 0));

  select * into v_previa from app.operacion_idempotente where operation_id = p_operation_id;
  if not found then
    return null;
  end if;

  if v_previa.tipo_actor is distinct from v_actor.tipo_actor
     or v_previa.actor_id is distinct from v_actor.actor_id
     or v_previa.actor_sistema is distinct from v_actor.actor_sistema
     or v_previa.comando <> p_comando
     or v_previa.huella <> app.huella_contenido(p_contenido) then
    perform app.lanzar(
      'operacion_en_conflicto',
      'El identificador de la operación ya se usó con otros datos.',
      409
    );
  end if;

  return v_previa.resultado;
end;
$$;

-- Registra el resultado confirmado, en la misma transacción que los efectos.
create function app.idempotencia_registrar(
  p_operation_id uuid,
  p_comando text,
  p_contenido jsonb,
  p_resultado jsonb
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_actor record;
begin
  select * into v_actor from app.actor_actual();

  insert into app.operacion_idempotente (
    operation_id, tipo_actor, actor_id, actor_sistema, comando, huella, resultado
  ) values (
    p_operation_id, v_actor.tipo_actor, v_actor.actor_id, v_actor.actor_sistema,
    p_comando, app.huella_contenido(p_contenido), p_resultado
  );
end;
$$;

revoke all on function app.huella_contenido(jsonb) from public, anon, authenticated, service_role;
revoke all on function app.idempotencia_iniciar(uuid, text, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function app.idempotencia_registrar(uuid, text, jsonb, jsonb)
  from public, anon, authenticated, service_role;
