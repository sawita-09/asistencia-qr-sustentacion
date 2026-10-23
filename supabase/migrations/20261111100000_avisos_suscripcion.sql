-- =============================================================================
-- Web Push (E3, F11e): suscripción del dispositivo y nombre de pila en el despacho
-- Requisitos: RF-NOT-01, RF-NOT-02 · Base Maestra §6.13, §11.5, N-150,
--             N-156 a N-159, N-163, N-164 · ADR-04, ADR-10, ADR-14
-- Qué hace:
--   - app.servicio_push: servicios de avisos aceptados como destino (N-157).
--     Así el despachador nunca envía a una dirección cualquiera.
--   - app.suscripcion.endpoint (columna generada) y un índice único parcial:
--     un mismo celular tiene una sola suscripción activa.
--   - api.familia_avisos_activar / _desactivar / _estado: el apoderado (actor
--     del JWT, ADR-04) activa, desactiva o consulta los avisos de su
--     dispositivo. Hasta 5 activas: la sexta da de baja la más antigua (N-158).
--     Si el celular era de otro apoderado, la suscripción anterior se da de
--     baja (equipo compartido). Se audita sin datos de destino (N-164).
--   - api.outbox_reclamar (misma firma): agrega el nombre de pila del
--     estudiante para el texto de la pantalla bloqueada (N-156) y descarta los
--     destinos que no sean de un servicio aceptado.
-- Reversión:  drop de las tres RPC, del índice, de la columna y de la tabla;
--             volver a crear outbox_reclamar desde 20261110100200.
-- =============================================================================

create table app.servicio_push (
  host        text primary key,
  solo_https  boolean not null default true,
  constraint servicio_push_host_valido check (host ~ '^[a-z0-9.-]{3,100}$')
);
comment on table app.servicio_push is
  'Servicios de avisos aceptados como destino (N-157): el host del endpoint debe ser uno de estos o un subdominio.';
alter table app.servicio_push enable row level security;
insert into app.servicio_push (host) values
  ('fcm.googleapis.com'),            -- Chrome, Edge y Android
  ('push.services.mozilla.com'),     -- Firefox
  ('push.apple.com'),                -- Safari e iPhone (web.push.apple.com)
  ('notify.windows.com');            -- Windows

-- ¿El endpoint pertenece a un servicio aceptado? https obligatorio salvo hosts
-- marcados para pruebas locales.
create function app.destino_push_valido(p_endpoint text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select exists (
      select 1 from app.servicio_push s
       where (m[2] = s.host or m[2] like '%.' || s.host)
         and (m[1] = 'https' or not s.solo_https))
      from (select pg_catalog.regexp_match(p_endpoint, '^(https?)://([a-z0-9.-]+)(:[0-9]{1,5})?/[^[:space:]]*$') m) x
     where char_length(p_endpoint) <= 2048 and m is not null), false);
$$;
comment on function app.destino_push_valido(text) is 'N-157: el destino es de un servicio de avisos aceptado.';

alter table app.suscripcion add column endpoint text generated always as (destino ->> 'endpoint') stored;
create unique index suscripcion_endpoint_activa on app.suscripcion (endpoint) where estado = 'ACTIVA';

-- -----------------------------------------------------------------------------
-- Activar, desactivar y consultar (actor del JWT; cualquier apoderado, N-163)
-- -----------------------------------------------------------------------------
create function app.exigir_apoderado(p_registrar_actividad boolean)
returns app.cuenta
language plpgsql
set search_path = ''
as $$
declare
  v_actor app.cuenta := app.exigir_cuenta(p_registrar_actividad);
begin
  if not app.es_apoderado(v_actor.id) then
    perform app.lanzar('no_apoderado', 'Los avisos son para los apoderados.', 403);
  end if;
  return v_actor;
end;
$$;
comment on function app.exigir_apoderado(boolean) is 'Sesión vigente de una cuenta con perfil de apoderado (ADR-14).';

create function api.familia_avisos_activar(p_operation_id uuid, p_endpoint text, p_p256dh text, p_auth text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_contenido jsonb := jsonb_build_object('endpoint', p_endpoint, 'p256dh', p_p256dh, 'auth', p_auth);
  v_previo jsonb;
  v_actual app.suscripcion;
  v_id uuid;
  v_resultado jsonb;
  v_baja record;
begin
  v_actor := app.exigir_apoderado(true);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'familia.avisos_activar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  if not app.destino_push_valido(p_endpoint)
     or coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{80,100}={0,2}$'
     or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{16,32}={0,2}$' then
    perform app.lanzar('destino_invalido', 'Este navegador no entregó una suscripción de avisos válida.', 422);
  end if;

  -- Un mismo celular a la vez (el índice único lo garantiza; el bloqueo evita el error).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('suscripcion:' || p_endpoint, 0));
  -- Las suscripciones del apoderado, en orden, para el tope de 5 (N-158).
  perform 1 from app.suscripcion where apoderado_id = v_actor.id and estado = 'ACTIVA' order by id for update;

  select * into v_actual from app.suscripcion where endpoint = p_endpoint and estado = 'ACTIVA' for update;
  if v_actual.id is not null and v_actual.apoderado_id = v_actor.id then
    -- El navegador pudo renovar sus claves: se guardan las nuevas.
    update app.suscripcion set destino = v_contenido where id = v_actual.id;
    v_id := v_actual.id;
  else
    if v_actual.id is not null then
      -- Equipo compartido: el celular pasa a este apoderado.
      update app.suscripcion set estado = 'BAJA' where id = v_actual.id;
      perform app.auditar('familia.avisos_baja', 'suscripcion', v_actual.id::text, null,
        jsonb_build_object('motivo', 'OTRO_APODERADO'));
    end if;
    insert into app.suscripcion (apoderado_id, canal, destino) values (v_actor.id, 'WEB_PUSH', v_contenido)
    returning id into v_id;
    for v_baja in
      select id from app.suscripcion where apoderado_id = v_actor.id and estado = 'ACTIVA'
       order by creado_en desc, id desc offset 5
    loop
      update app.suscripcion set estado = 'BAJA' where id = v_baja.id;
      perform app.auditar('familia.avisos_baja', 'suscripcion', v_baja.id::text, null,
        jsonb_build_object('motivo', 'LIMITE_DISPOSITIVOS'));
    end loop;
    perform app.auditar('familia.avisos_activar', 'suscripcion', v_id::text, null,
      jsonb_build_object('canal', 'WEB_PUSH'));
  end if;

  v_resultado := jsonb_build_object('suscripcion_id', v_id, 'activa', true,
    'dispositivos', (select count(*) from app.suscripcion where apoderado_id = v_actor.id and estado = 'ACTIVA'));
  perform app.idempotencia_registrar(p_operation_id, 'familia.avisos_activar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;
comment on function api.familia_avisos_activar(uuid, text, text, text) is
  'F11e: activa los avisos de este dispositivo para el apoderado de la sesión (N-158, N-163).';

create function api.familia_avisos_desactivar(p_operation_id uuid, p_endpoint text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_contenido jsonb := jsonb_build_object('endpoint', p_endpoint);
  v_previo jsonb;
  v_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_apoderado(true);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'familia.avisos_desactivar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  update app.suscripcion set estado = 'BAJA'
   where endpoint = p_endpoint and apoderado_id = v_actor.id and estado = 'ACTIVA'
  returning id into v_id;
  if v_id is not null then
    perform app.auditar('familia.avisos_baja', 'suscripcion', v_id::text, null, jsonb_build_object('motivo', 'APODERADO'));
  end if;
  -- Sin suscripción de este apoderado en el celular también es «desactivado» (cerrar sesión, N-159).
  v_resultado := jsonb_build_object('activa', false,
    'dispositivos', (select count(*) from app.suscripcion where apoderado_id = v_actor.id and estado = 'ACTIVA'));
  perform app.idempotencia_registrar(p_operation_id, 'familia.avisos_desactivar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;
comment on function api.familia_avisos_desactivar(uuid, text) is
  'F11e: desactiva los avisos de este dispositivo (también al cerrar sesión, N-159).';

create function api.familia_avisos_estado(p_endpoint text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_apoderado(false);
  return jsonb_build_object(
    'activa', p_endpoint is not null and exists (
      select 1 from app.suscripcion where endpoint = p_endpoint and apoderado_id = v_actor.id and estado = 'ACTIVA'),
    'dispositivos', (select count(*) from app.suscripcion where apoderado_id = v_actor.id and estado = 'ACTIVA'));
end;
$$;
comment on function api.familia_avisos_estado(text) is 'F11e: si este dispositivo recibe avisos y cuántos tiene activos el apoderado.';

-- -----------------------------------------------------------------------------
-- Despacho: nombre de pila (N-156) y destino aceptado (N-157). Misma firma.
-- -----------------------------------------------------------------------------
create or replace function api.outbox_reclamar(p_limite integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz := clock_timestamp();
  v_e record;
  v_estado text;
  v_reclamadas jsonb := '[]'::jsonb;
begin
  perform app.iniciar_proceso_sistema('edge:despacho_avisos');
  if p_limite is null or p_limite not between 1 and 100 then
    perform app.lanzar('limite_invalido', 'El límite de entregas por reclamo va de 1 a 100.', 422);
  end if;

  for v_e in
    select e.id, e.estado, e.intentos, o.id as outbox_id, o.estado as outbox_estado, o.vence_en, o.estudiante_id,
           o.fecha, o.tipo, o.correccion, o.datos, s.canal, s.destino,
           (select pg_catalog.split_part(pg_catalog.btrim(x.nombres), ' ', 1) from app.estudiante x
             where x.id = o.estudiante_id) as nombre,
           s.estado = 'ACTIVA'
             and app.destino_push_valido(s.endpoint)
             and exists (select 1 from app.cuenta c where c.id = s.apoderado_id and c.estado = 'ACTIVA')
             and exists (select 1 from app.vinculo_apoderado v
                          where v.apoderado_id = s.apoderado_id and v.estudiante_id = o.estudiante_id
                            and v.estado = 'APROBADO') as elegible
      from app.entrega e
      join app.outbox o on o.id = e.outbox_id
      join app.suscripcion s on s.id = e.suscripcion_id
     where (e.estado in ('PENDIENTE', 'REINTENTO') and e.disponible_desde <= v_ahora)
        or (e.estado = 'RECLAMADA' and e.reclamada_hasta <= v_ahora)
     order by e.disponible_desde, e.id
     limit p_limite
     for update of e skip locked
  loop
    v_estado := case
      when v_e.outbox_estado <> 'ACTIVO' or not v_e.elegible then 'DESCARTADA'
      when v_e.vence_en <= v_ahora then 'VENCIDA'
      when v_e.intentos >= 5 then 'FALLIDA'  -- su último reclamo venció sin resultado
      else 'RECLAMADA' end;
    update app.entrega
       set estado = v_estado,
           intentos = intentos + case when v_estado = 'RECLAMADA' then 1 else 0 end,
           reclamada_hasta = case when v_estado = 'RECLAMADA' then v_ahora + interval '2 minutes' end,
           ultimo_error = case when v_estado = 'FALLIDA' then 'reclamo_vencido' else ultimo_error end
     where id = v_e.id;
    if v_estado = 'RECLAMADA' then
      v_reclamadas := v_reclamadas || jsonb_build_object(
        'entrega_id', v_e.id, 'intento', v_e.intentos + 1, 'canal', v_e.canal, 'destino', v_e.destino,
        'aviso', jsonb_build_object('id', v_e.outbox_id, 'tipo', v_e.tipo, 'correccion', v_e.correccion,
                                    'estudiante_id', v_e.estudiante_id, 'nombre', v_e.nombre,
                                    'fecha', v_e.fecha, 'datos', v_e.datos));
    end if;
  end loop;

  return jsonb_build_object('entregas', v_reclamadas, 'reclamo_hasta', v_ahora + interval '2 minutes');
end;
$$;

revoke all on table app.servicio_push from public, anon, authenticated, service_role;
revoke all on function app.destino_push_valido(text), app.exigir_apoderado(boolean),
  api.familia_avisos_activar(uuid, text, text, text), api.familia_avisos_desactivar(uuid, text),
  api.familia_avisos_estado(text)
  from public, anon, authenticated, service_role;
grant execute on function api.familia_avisos_activar(uuid, text, text, text), api.familia_avisos_desactivar(uuid, text),
  api.familia_avisos_estado(text) to authenticated;
