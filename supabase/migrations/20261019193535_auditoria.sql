-- =============================================================================
-- Auditoría
-- Requisitos: RF-AUD-01, RNF-05 · Base Maestra §4 (invariante 10), §10, §11
-- Qué hace:   crea la tabla de auditoría (solo inserciones), la identificación
--             del actor (usuario por JWT o proceso del sistema) y la función
--             app.auditar(), que cada RPC invoca dentro de su propia
--             transacción.
-- Reversión:  no aplica (estructura inicial).
-- =============================================================================

create table app.auditoria (
  id             bigint generated always as identity primary key,
  ocurrido_en    timestamptz not null default clock_timestamp(),
  tipo_actor     text not null,
  actor_id       uuid,
  actor_sistema  text,
  accion         text not null,
  entidad        text not null,
  entidad_id     text,
  motivo         text,
  antes          jsonb,
  despues        jsonb,
  request_id     text,
  constraint auditoria_tipo_actor_valido check (tipo_actor in ('USUARIO', 'SISTEMA')),
  constraint auditoria_actor_coherente check (
    (tipo_actor = 'USUARIO' and actor_id is not null and actor_sistema is null)
    or (tipo_actor = 'SISTEMA' and actor_id is null and actor_sistema is not null)
  ),
  constraint auditoria_accion_formato check (accion ~ '^[a-z][a-z0-9_.]{2,80}$'),
  constraint auditoria_entidad_formato check (entidad ~ '^[a-z][a-z0-9_]{2,62}$')
);

comment on table app.auditoria is
  'Registro inmutable de acciones sensibles. actor_id es el id de auth.users (sin FK: '
  'la auditoría se conserva aunque la cuenta cambie). Nunca guarda contraseñas, '
  'tokens QR ni enlaces completos.';

alter table app.auditoria enable row level security;

create index auditoria_entidad_idx on app.auditoria (entidad, entidad_id);
create index auditoria_actor_idx on app.auditoria (actor_id, ocurrido_en);
create index auditoria_ocurrido_en_idx on app.auditoria (ocurrido_en);

-- -----------------------------------------------------------------------------
-- Inmutabilidad: ni UPDATE, ni DELETE, ni TRUNCATE.
-- (La futura limpieza de años cerrados, E4, tendrá su propio procedimiento
-- administrativo y auditado.)
-- -----------------------------------------------------------------------------
create function app.impedir_modificar_auditoria()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform app.lanzar('auditoria_inmutable', 'La auditoría no se puede modificar ni eliminar.', 403);
  return null;
end;
$$;

revoke all on function app.impedir_modificar_auditoria() from public, anon, authenticated, service_role;

create trigger auditoria_sin_update_delete
  before update or delete on app.auditoria
  for each row execute function app.impedir_modificar_auditoria();

create trigger auditoria_sin_truncate
  before truncate on app.auditoria
  for each statement execute function app.impedir_modificar_auditoria();

-- -----------------------------------------------------------------------------
-- Contexto del actor
--
-- Usuario: siempre auth.uid() del JWT reenviado por la API (ADR-04).
-- Sistema: solo los procesos internos (pg_cron) declaran su nombre con
-- app.iniciar_proceso_sistema(), que ningún rol de la aplicación puede invocar.
-- Sin ninguno de los dos, la operación se rechaza.
-- -----------------------------------------------------------------------------
create function app.iniciar_proceso_sistema(p_proceso text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_proceso !~ '^[a-z][a-z0-9_:.-]{2,80}$' then
    raise exception 'Nombre de proceso del sistema inválido: %', p_proceso;
  end if;
  perform pg_catalog.set_config('app.proceso_sistema', p_proceso, true);
end;
$$;

create function app.actor_actual(
  out tipo_actor text,
  out actor_id uuid,
  out actor_sistema text
)
language plpgsql
set search_path = ''
as $$
begin
  actor_id := auth.uid();
  if actor_id is not null then
    tipo_actor := 'USUARIO';
    return;
  end if;

  actor_sistema := nullif(pg_catalog.current_setting('app.proceso_sistema', true), '');
  if actor_sistema is not null then
    tipo_actor := 'SISTEMA';
    return;
  end if;

  perform app.lanzar('actor_desconocido', 'No se pudo identificar al responsable de la operación.', 401);
end;
$$;

-- request_id llega como cabecera X-Request-ID (la API de datos expone las
-- cabeceras en request.headers). Solo se acepta con forma segura.
create function app.request_id_actual()
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_cabeceras text := nullif(pg_catalog.current_setting('request.headers', true), '');
  v_request_id text;
begin
  if v_cabeceras is null then
    return null;
  end if;
  v_request_id := v_cabeceras::jsonb ->> 'x-request-id';
  if v_request_id ~ '^[A-Za-z0-9-]{8,64}$' then
    return v_request_id;
  end if;
  return null;
exception when others then
  return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- Registrar una acción. Se invoca DENTRO de la transacción de cada comando:
-- si el comando falla, la auditoría tampoco queda (RNF-05).
-- -----------------------------------------------------------------------------
create function app.auditar(
  p_accion text,
  p_entidad text,
  p_entidad_id text,
  p_antes jsonb default null,
  p_despues jsonb default null,
  p_motivo text default null
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_actor record;
  v_id bigint;
begin
  select * into v_actor from app.actor_actual();

  insert into app.auditoria (
    tipo_actor, actor_id, actor_sistema, accion, entidad, entidad_id,
    motivo, antes, despues, request_id
  ) values (
    v_actor.tipo_actor, v_actor.actor_id, v_actor.actor_sistema, p_accion, p_entidad, p_entidad_id,
    nullif(btrim(p_motivo), ''), p_antes, p_despues, app.request_id_actual()
  )
  returning id into v_id;

  return v_id;
end;
$$;

comment on function app.auditar(text, text, text, jsonb, jsonb, text) is
  'Registra una acción sensible con el actor actual (usuario o sistema) y el '
  'request_id. Debe invocarse en la misma transacción que el cambio auditado.';

revoke all on function app.iniciar_proceso_sistema(text) from public, anon, authenticated, service_role;
revoke all on function app.actor_actual() from public, anon, authenticated, service_role;
revoke all on function app.request_id_actual() from public, anon, authenticated, service_role;
revoke all on function app.auditar(text, text, text, jsonb, jsonb, text)
  from public, anon, authenticated, service_role;
