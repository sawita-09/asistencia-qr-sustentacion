-- =============================================================================
-- Invitaciones durables
-- Requisitos: RF-ACC-04 · Base Maestra §9.5, §11.2 («creación de cuenta y
--             perfil atómica o con conciliación»), invariante 4 · ADR-03,
--             ADR-04, ADR-07
-- Qué hace:   sustituye el flujo «validar → Auth → registrar» (migración
--             20261019201903), que no guardaba ningún estado entre pasos, por
--             uno con estado durable por operation_id:
--               1. api.personal_invitacion_reservar: autoriza al administrador,
--                  normaliza los datos y guarda la reserva con su huella. Un
--                  reintento con la misma clave y otro contenido (otro correo,
--                  otros roles, otro actor) responde 409. Si Auth ya creó al
--                  usuario en un intento anterior cuya respuesta se perdió, lo
--                  concilia: mismo correo, invitado por Auth, sin cuenta y
--                  creado después de la reserva.
--               2. (API) Auth crea el usuario y envía el enlace, solo si la
--                  reserva no trae ya un usuario conciliado.
--               3. api.personal_registrar: crea la cuenta y los roles con los
--                  datos GUARDADOS en la reserva (nunca con los del reintento),
--                  confirma la invitación, audita y registra la idempotencia,
--                  todo en una transacción.
--             Las funciones antiguas api.personal_validar_invitacion y
--             api.personal_registrar(uuid, uuid, text, text, text[]) se
--             eliminan: la API ya no las usa.
-- Reversión:  la tabla se conserva (no contiene datos personales distintos de
--             los de la cuenta). Las funciones antiguas se recrearían a partir
--             de la migración 20261019201903.
-- =============================================================================

create table app.invitacion_personal (
  operation_id    uuid primary key,
  actor_id        uuid not null references app.cuenta (id) on delete restrict,
  correo          text not null,
  nombres         text not null,
  apellidos       text not null,
  roles           text[] not null,
  huella          text not null,
  estado          text not null default 'RESERVADA',
  usuario_id      uuid,
  creada_en       timestamptz not null default now(),
  actualizada_en  timestamptz not null default now(),
  constraint invitacion_personal_estado_valido check (estado in ('RESERVADA', 'CONFIRMADA')),
  constraint invitacion_personal_confirmada_con_usuario check (estado <> 'CONFIRMADA' or usuario_id is not null),
  constraint invitacion_personal_huella_formato check (huella ~ '^[0-9a-f]{64}$')
);

comment on table app.invitacion_personal is
  'Estado durable de cada invitación de personal por operation_id (ADR-07). RESERVADA: '
  'aún falta crear el usuario en Auth o registrar la cuenta; CONFIRMADA: la cuenta existe. '
  'Permite reintentar sin duplicar y conciliar un usuario de Auth cuya respuesta se perdió.';

alter table app.invitacion_personal enable row level security;
create index invitacion_personal_correo_idx on app.invitacion_personal (correo) where estado = 'RESERVADA';

-- Contenido canónico de la invitación: la misma construcción en la reserva y
-- en el registro, para que la huella de idempotencia sea comparable.
create function app.contenido_invitacion(
  p_correo text,
  p_nombres text,
  p_apellidos text,
  p_roles text[]
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('correo', p_correo, 'nombres', p_nombres,
                            'apellidos', p_apellidos, 'roles', p_roles);
$$;

-- Usuario de Auth que corresponde a una reserva cuya respuesta de Auth se
-- perdió: mismo correo, invitado por Auth, todavía sin cuenta y creado después
-- de la primera reserva pendiente de ese correo (con un minuto de tolerancia
-- entre relojes). Un usuario anterior a la reserva nunca se adopta.
create function app.conciliar_usuario_invitado(p_correo text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select u.id
    from auth.users u
   where pg_catalog.lower(u.email) = p_correo
     and u.invited_at is not null
     and not exists (select 1 from app.cuenta c where c.id = u.id)
     and u.created_at >= (
           select min(i.creada_en) - interval '1 minute'
             from app.invitacion_personal i
            where i.correo = p_correo and i.estado = 'RESERVADA')
   order by u.created_at desc
   limit 1;
$$;

-- -----------------------------------------------------------------------------
-- Paso 1: reservar
-- Devuelve {estado: 'RESERVADA', correo, usuario_id} (usuario_id solo si se
-- concilió uno) o {estado: 'CONFIRMADA', personal: {...}} en un reintento de
-- una invitación ya registrada.
-- -----------------------------------------------------------------------------
create function api.personal_invitacion_reservar(
  p_operation_id uuid,
  p_correo text,
  p_nombres text,
  p_apellidos text,
  p_roles text[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_correo text;
  v_nombres text;
  v_apellidos text;
  v_roles text[];
  v_contenido jsonb;
  v_huella text;
  v_previo jsonb;
  v_invitacion app.invitacion_personal;
  v_usuario uuid;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_correo := app.normalizar_correo(p_correo);
  v_nombres := app.normalizar_nombre(p_nombres);
  v_apellidos := app.normalizar_nombre(p_apellidos);
  v_roles := app.normalizar_roles(p_roles);
  v_contenido := app.contenido_invitacion(v_correo, v_nombres, v_apellidos, v_roles);
  v_huella := app.huella_contenido(v_contenido);

  -- Ya confirmada: mismo resultado; con otro contenido u otro actor, 409.
  -- Además deja tomado el bloqueo de la operación durante esta transacción.
  v_previo := app.idempotencia_iniciar(p_operation_id, 'personal.invitar', v_contenido);
  if v_previo is not null then
    return jsonb_build_object('estado', 'CONFIRMADA', 'personal', v_previo);
  end if;

  select * into v_invitacion
    from app.invitacion_personal
   where operation_id = p_operation_id
     for update;

  if found then
    if v_invitacion.actor_id <> v_actor.id or v_invitacion.huella <> v_huella then
      perform app.lanzar('operacion_en_conflicto',
        'El identificador de la operación ya se usó con otros datos.', 409);
    end if;
  else
    if exists (select 1 from auth.users where pg_catalog.lower(email) = v_correo) then
      perform app.lanzar('correo_en_uso', 'Ya existe una cuenta con ese correo.', 409);
    end if;
    insert into app.invitacion_personal (operation_id, actor_id, correo, nombres, apellidos, roles, huella)
    values (p_operation_id, v_actor.id, v_correo, v_nombres, v_apellidos, v_roles, v_huella)
    returning * into v_invitacion;
  end if;

  v_usuario := v_invitacion.usuario_id;
  if v_usuario is null then
    v_usuario := app.conciliar_usuario_invitado(v_correo);
    if v_usuario is not null then
      update app.invitacion_personal
         set usuario_id = v_usuario, actualizada_en = now()
       where operation_id = p_operation_id;
    elsif exists (select 1 from auth.users where pg_catalog.lower(email) = v_correo) then
      -- El correo lo ocupa un usuario que no proviene de esta invitación.
      perform app.lanzar('correo_en_uso', 'Ya existe una cuenta con ese correo.', 409);
    end if;
  end if;

  return jsonb_build_object('estado', 'RESERVADA', 'correo', v_correo, 'usuario_id', v_usuario);
end;
$$;

comment on function api.personal_invitacion_reservar(uuid, text, text, text, text[]) is
  'Paso 1 de la invitación: reserva durable por operation_id con huella del contenido. '
  'Reintento con otro contenido: 409. Concilia un usuario de Auth creado por un intento previo.';

-- -----------------------------------------------------------------------------
-- Paso 3: registrar la cuenta con los datos de la reserva.
-- -----------------------------------------------------------------------------
create function api.personal_registrar(
  p_operation_id uuid,
  p_usuario_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_invitacion app.invitacion_personal;
  v_contenido jsonb;
  v_previo jsonb;
  v_correo_auth text;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  if p_operation_id is null or p_usuario_id is null then
    perform app.lanzar('operacion_sin_identificador', 'La operación no tiene identificador.', 422);
  end if;

  -- Mismo orden de bloqueos que la reserva: operación → fila de la invitación.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_operation_id::text, 0));

  select * into v_invitacion
    from app.invitacion_personal
   where operation_id = p_operation_id and actor_id = v_actor.id
     for update;
  if not found then
    perform app.lanzar('invitacion_no_encontrada',
      'No existe una invitación reservada para esta operación.', 404);
  end if;

  v_contenido := app.contenido_invitacion(v_invitacion.correo, v_invitacion.nombres,
                                          v_invitacion.apellidos, v_invitacion.roles);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'personal.invitar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  if v_invitacion.usuario_id is not null and v_invitacion.usuario_id <> p_usuario_id then
    perform app.lanzar('invitacion_en_conflicto',
      'La invitación ya está asociada a otro usuario.', 409);
  end if;

  select pg_catalog.lower(email) into v_correo_auth from auth.users where id = p_usuario_id;
  if v_correo_auth is null then
    perform app.lanzar('usuario_no_encontrado', 'No existe el usuario invitado.', 404);
  end if;
  if v_correo_auth <> v_invitacion.correo then
    perform app.lanzar('usuario_no_coincide',
      'El usuario invitado no corresponde al correo de la invitación.', 409);
  end if;
  if exists (select 1 from app.cuenta where id = p_usuario_id) then
    perform app.lanzar('cuenta_ya_registrada', 'Ese usuario ya tiene una cuenta.', 409);
  end if;

  insert into app.cuenta (id, tipo, nombres, apellidos)
  values (p_usuario_id, 'PERSONAL', v_invitacion.nombres, v_invitacion.apellidos);

  insert into app.cuenta_rol (cuenta_id, rol, otorgado_por)
  select p_usuario_id, r, v_actor.id from unnest(v_invitacion.roles) as r;

  update app.invitacion_personal
     set estado = 'CONFIRMADA', usuario_id = p_usuario_id, actualizada_en = now()
   where operation_id = p_operation_id;

  v_resultado := app.resumen_personal(p_usuario_id);
  perform app.auditar('personal.registrar', 'cuenta', p_usuario_id::text, null, v_resultado);
  perform app.idempotencia_registrar(p_operation_id, 'personal.invitar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

comment on function api.personal_registrar(uuid, uuid) is
  'Paso 3 de la invitación: crea la cuenta y los roles con los datos de la reserva y la confirma.';

-- -----------------------------------------------------------------------------
-- Funciones antiguas (sin estado durable)
-- -----------------------------------------------------------------------------
drop function api.personal_validar_invitacion(text, text, text, text[]);
drop function api.personal_registrar(uuid, uuid, text, text, text[]);

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on table app.invitacion_personal from public, anon, authenticated, service_role;
revoke all on function app.contenido_invitacion(text, text, text, text[]) from public, anon, authenticated, service_role;
revoke all on function app.conciliar_usuario_invitado(text) from public, anon, authenticated, service_role;
revoke all on function api.personal_invitacion_reservar(uuid, text, text, text, text[]) from public, anon, authenticated, service_role;
revoke all on function api.personal_registrar(uuid, uuid) from public, anon, authenticated, service_role;

grant execute on function api.personal_invitacion_reservar(uuid, text, text, text, text[]) to authenticated;
grant execute on function api.personal_registrar(uuid, uuid) to authenticated;
