-- =============================================================================
-- Administración del personal
-- Requisitos: RF-ACC-01, RF-ACC-02, RF-ACC-04 · Base Maestra §5 (reglas
--             adicionales), invariante 13 · escenarios E-01 y E-02
-- Qué hace:
--   - Flujo de invitación en dos pasos (la creación del usuario en Auth la hace
--     la API con la clave privilegiada, ADR-04):
--       1. api.personal_validar_invitacion: el administrador y los datos son
--          válidos y el correo no está en uso.
--       2. (API) Auth crea el usuario y envía el enlace de invitación.
--       3. api.personal_registrar: crea la cuenta y sus roles, auditado.
--   - Listado, cambio de estado, cambio de roles y corrección de datos.
--   - Regla del último administrador: nunca queda el sistema sin un
--     administrador activo, tampoco con operaciones simultáneas (fila
--     guardiana bloqueada). Nadie se desactiva ni se quita el rol ADMIN a sí mismo.
--   - app.crear_primer_administrador: instalación inicial, solo desde la
--     consola de base de datos (docs/operacion/primer-administrador.md).
-- Reversión:  no aplica (estructura nueva).
-- =============================================================================

-- Fila guardiana: las operaciones que pueden reducir administradores la
-- bloquean para ejecutarse de una en una.
create table app.guardia_administradores (
  id boolean primary key default true,
  constraint guardia_administradores_fila_unica check (id)
);
alter table app.guardia_administradores enable row level security;
insert into app.guardia_administradores default values;

-- -----------------------------------------------------------------------------
-- Validaciones comunes
-- -----------------------------------------------------------------------------
create function app.normalizar_nombre(p_valor text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_valor text := pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_valor, '')), '\s+', ' ', 'g');
begin
  if v_valor = '' or pg_catalog.char_length(v_valor) > 100 or v_valor ~ '[[:cntrl:]]' then
    perform app.lanzar('nombre_invalido', 'Los nombres y apellidos son obligatorios (máximo 100 caracteres).', 422);
  end if;
  return v_valor;
end;
$$;

create function app.normalizar_correo(p_correo text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_correo text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_correo, '')));
begin
  if v_correo !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or pg_catalog.char_length(v_correo) > 254 then
    perform app.lanzar('correo_invalido', 'El correo electrónico no es válido.', 422);
  end if;
  return v_correo;
end;
$$;

create function app.normalizar_roles(p_roles text[])
returns text[]
language plpgsql
set search_path = ''
as $$
declare
  v_roles text[];
begin
  select coalesce(array_agg(distinct pg_catalog.upper(pg_catalog.btrim(r)) order by pg_catalog.upper(pg_catalog.btrim(r))), '{}')
    into v_roles
    from unnest(coalesce(p_roles, '{}')) as r;

  if pg_catalog.cardinality(v_roles) = 0 then
    perform app.lanzar('roles_requeridos', 'Asigna al menos un rol.', 422);
  end if;
  if not (v_roles <@ array['ADMIN', 'AUXILIAR', 'DOCENTE']) then
    perform app.lanzar('rol_invalido', 'Los roles válidos son ADMIN, AUXILIAR y DOCENTE.', 422);
  end if;
  return v_roles;
end;
$$;

create function app.exigir_motivo(p_motivo text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_motivo text := pg_catalog.btrim(coalesce(p_motivo, ''));
begin
  if pg_catalog.char_length(v_motivo) < 3 or pg_catalog.char_length(v_motivo) > 500 then
    perform app.lanzar('motivo_requerido', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 422);
  end if;
  return v_motivo;
end;
$$;

-- -----------------------------------------------------------------------------
-- Regla del último administrador
-- -----------------------------------------------------------------------------
create function app.bloquear_guardia_administradores()
returns void
language sql
set search_path = ''
as $$
  select 1 from app.guardia_administradores where id for update;
$$;

create function app.exigir_administrador_restante()
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
      from app.cuenta c
      join app.cuenta_rol r on r.cuenta_id = c.id and r.rol = 'ADMIN' and r.revocado_en is null
     where c.estado = 'ACTIVA'
  ) then
    perform app.lanzar('ultimo_administrador', 'Debe quedar al menos un administrador activo.', 409);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Representación de una cuenta de personal para la interfaz
-- -----------------------------------------------------------------------------
create function app.resumen_personal(p_cuenta_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id,
    'nombres', c.nombres,
    'apellidos', c.apellidos,
    'correo', u.email,
    'roles', to_jsonb(app.roles_vigentes(c.id)),
    'estado', c.estado,
    'activacion_pendiente', u.email_confirmed_at is null,
    'ultimo_ingreso', u.last_sign_in_at,
    'creada_en', c.creada_en
  )
  from app.cuenta c
  join auth.users u on u.id = c.id
  where c.id = p_cuenta_id and c.tipo = 'PERSONAL';
$$;

create function app.cuenta_personal_o_error(p_cuenta_id uuid)
returns app.cuenta
language plpgsql
set search_path = ''
as $$
declare
  v_cuenta app.cuenta;
begin
  select * into v_cuenta from app.cuenta where id = p_cuenta_id and tipo = 'PERSONAL' for update;
  if not found then
    perform app.lanzar('cuenta_no_encontrada', 'No existe esa cuenta de personal.', 404);
  end if;
  return v_cuenta;
end;
$$;

-- -----------------------------------------------------------------------------
-- Invitación
-- -----------------------------------------------------------------------------
create function api.personal_validar_invitacion(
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
  v_correo text;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_correo := app.normalizar_correo(p_correo);
  perform app.normalizar_nombre(p_nombres);
  perform app.normalizar_nombre(p_apellidos);
  perform app.normalizar_roles(p_roles);

  if exists (select 1 from auth.users where pg_catalog.lower(email) = v_correo) then
    perform app.lanzar('correo_en_uso', 'Ya existe una cuenta con ese correo.', 409);
  end if;

  return jsonb_build_object('correo', v_correo);
end;
$$;

create function api.personal_registrar(
  p_operation_id uuid,
  p_usuario_id uuid,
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
  v_contenido jsonb;
  v_previo jsonb;
  v_nombres text;
  v_apellidos text;
  v_roles text[];
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_nombres := app.normalizar_nombre(p_nombres);
  v_apellidos := app.normalizar_nombre(p_apellidos);
  v_roles := app.normalizar_roles(p_roles);

  v_contenido := jsonb_build_object('usuario_id', p_usuario_id, 'nombres', v_nombres,
                                    'apellidos', v_apellidos, 'roles', v_roles);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'personal.registrar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  if not exists (select 1 from auth.users where id = p_usuario_id) then
    perform app.lanzar('usuario_no_encontrado', 'No existe el usuario invitado.', 404);
  end if;
  if exists (select 1 from app.cuenta where id = p_usuario_id) then
    perform app.lanzar('cuenta_ya_registrada', 'Ese usuario ya tiene una cuenta.', 409);
  end if;

  insert into app.cuenta (id, tipo, nombres, apellidos)
  values (p_usuario_id, 'PERSONAL', v_nombres, v_apellidos);

  insert into app.cuenta_rol (cuenta_id, rol, otorgado_por)
  select p_usuario_id, r, v_actor.id from unnest(v_roles) as r;

  v_resultado := app.resumen_personal(p_usuario_id);
  perform app.auditar('personal.registrar', 'cuenta', p_usuario_id::text, null, v_resultado);
  perform app.idempotencia_registrar(p_operation_id, 'personal.registrar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Listado (paginado sobre el conjunto completo)
-- -----------------------------------------------------------------------------
create function api.personal_listar(
  p_buscar text default null,
  p_estado text default null,
  p_limite integer default 50,
  p_desplazamiento integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patron text;
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_total integer;
  v_filas jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], false);

  if p_estado is not null and p_estado not in ('ACTIVA', 'INACTIVA') then
    perform app.lanzar('estado_invalido', 'El estado debe ser ACTIVA o INACTIVA.', 422);
  end if;

  if nullif(pg_catalog.btrim(p_buscar), '') is not null then
    v_patron := '%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
      pg_catalog.btrim(p_buscar), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with filtradas as (
    select c.id, c.apellidos, c.nombres
      from app.cuenta c
      join auth.users u on u.id = c.id
     where c.tipo = 'PERSONAL'
       and (p_estado is null or c.estado = p_estado)
       and (v_patron is null
            or c.nombres ilike v_patron
            or c.apellidos ilike v_patron
            or u.email ilike v_patron)
  )
  select (select count(*)::integer from filtradas),
         coalesce((select jsonb_agg(app.resumen_personal(p.id) order by p.apellidos, p.nombres, p.id)
                     from (select * from filtradas
                            order by apellidos, nombres, id
                            limit v_limite offset v_desplazamiento) p), '[]'::jsonb)
    into v_total, v_filas;

  return jsonb_build_object('total', v_total, 'limite', v_limite,
                            'desplazamiento', v_desplazamiento, 'filas', v_filas);
end;
$$;

-- -----------------------------------------------------------------------------
-- Activar o desactivar
-- -----------------------------------------------------------------------------
create function api.personal_cambiar_estado(
  p_operation_id uuid,
  p_cuenta_id uuid,
  p_estado text,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_cuenta app.cuenta;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  if p_estado not in ('ACTIVA', 'INACTIVA') or p_estado is null then
    perform app.lanzar('estado_invalido', 'El estado debe ser ACTIVA o INACTIVA.', 422);
  end if;
  v_motivo := app.exigir_motivo(p_motivo);

  v_contenido := jsonb_build_object('cuenta_id', p_cuenta_id, 'estado', p_estado, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'personal.cambiar_estado', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  if p_cuenta_id = v_actor.id and p_estado = 'INACTIVA' then
    perform app.lanzar('autodesactivacion_no_permitida', 'No puedes desactivar tu propia cuenta.', 403);
  end if;

  perform app.bloquear_guardia_administradores();
  v_cuenta := app.cuenta_personal_o_error(p_cuenta_id);
  v_antes := app.resumen_personal(p_cuenta_id);

  if v_cuenta.estado <> p_estado then
    update app.cuenta set estado = p_estado where id = p_cuenta_id;
    -- No se tocan las sesiones de la cuenta: app.cuenta_actual() ya la rechaza
    -- en su siguiente solicitud, y bloquear sus sesiones aquí invertiría el
    -- orden de bloqueos (guardia → sesión frente a sesión → guardia).
    if p_estado = 'INACTIVA' then
      perform app.exigir_administrador_restante();
    end if;
    v_resultado := app.resumen_personal(p_cuenta_id);
    perform app.auditar('personal.cambiar_estado', 'cuenta', p_cuenta_id::text, v_antes, v_resultado, v_motivo);
  else
    v_resultado := v_antes;
  end if;

  perform app.idempotencia_registrar(p_operation_id, 'personal.cambiar_estado', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Cambiar roles (reemplaza el conjunto vigente; conserva el historial)
-- -----------------------------------------------------------------------------
create function api.personal_actualizar_roles(
  p_operation_id uuid,
  p_cuenta_id uuid,
  p_roles text[],
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_roles text[];
  v_actuales text[];
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_roles := app.normalizar_roles(p_roles);
  v_motivo := app.exigir_motivo(p_motivo);

  v_contenido := jsonb_build_object('cuenta_id', p_cuenta_id, 'roles', v_roles, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'personal.actualizar_roles', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform app.bloquear_guardia_administradores();
  perform app.cuenta_personal_o_error(p_cuenta_id);
  v_actuales := app.roles_vigentes(p_cuenta_id);

  if p_cuenta_id = v_actor.id and 'ADMIN' = any (v_actuales) and not ('ADMIN' = any (v_roles)) then
    perform app.lanzar('autorretiro_no_permitido', 'No puedes quitarte el rol de administrador.', 403);
  end if;

  if v_actuales = v_roles then
    v_resultado := app.resumen_personal(p_cuenta_id);
  else
    v_antes := app.resumen_personal(p_cuenta_id);

    update app.cuenta_rol
       set revocado_en = now(), revocado_por = v_actor.id
     where cuenta_id = p_cuenta_id and revocado_en is null and not (rol = any (v_roles));

    insert into app.cuenta_rol (cuenta_id, rol, otorgado_por)
    select p_cuenta_id, r, v_actor.id
      from unnest(v_roles) as r
     where not (r = any (v_actuales));

    perform app.exigir_administrador_restante();
    v_resultado := app.resumen_personal(p_cuenta_id);
    perform app.auditar('personal.actualizar_roles', 'cuenta', p_cuenta_id::text, v_antes, v_resultado, v_motivo);
  end if;

  perform app.idempotencia_registrar(p_operation_id, 'personal.actualizar_roles', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Corregir nombres y apellidos
-- -----------------------------------------------------------------------------
create function api.personal_actualizar_datos(
  p_operation_id uuid,
  p_cuenta_id uuid,
  p_nombres text,
  p_apellidos text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nombres text;
  v_apellidos text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_nombres := app.normalizar_nombre(p_nombres);
  v_apellidos := app.normalizar_nombre(p_apellidos);

  v_contenido := jsonb_build_object('cuenta_id', p_cuenta_id, 'nombres', v_nombres, 'apellidos', v_apellidos);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'personal.actualizar_datos', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform app.cuenta_personal_o_error(p_cuenta_id);
  v_antes := app.resumen_personal(p_cuenta_id);
  update app.cuenta set nombres = v_nombres, apellidos = v_apellidos
   where id = p_cuenta_id and (nombres, apellidos) is distinct from (v_nombres, v_apellidos);
  v_resultado := app.resumen_personal(p_cuenta_id);

  if v_antes is distinct from v_resultado then
    perform app.auditar('personal.actualizar_datos', 'cuenta', p_cuenta_id::text, v_antes, v_resultado);
  end if;

  perform app.idempotencia_registrar(p_operation_id, 'personal.actualizar_datos', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Instalación: primer administrador. Solo desde la consola de base de datos
-- (rol postgres), cuando todavía no existe ningún administrador.
-- -----------------------------------------------------------------------------
create function app.crear_primer_administrador(
  p_usuario_id uuid,
  p_nombres text,
  p_apellidos text
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_resultado jsonb;
begin
  perform app.bloquear_guardia_administradores();
  if exists (select 1 from app.cuenta_rol where rol = 'ADMIN') then
    perform app.lanzar('administrador_ya_existe',
      'Ya existe un administrador: usa la administración del personal.', 409);
  end if;
  if not exists (select 1 from auth.users where id = p_usuario_id) then
    perform app.lanzar('usuario_no_encontrado', 'No existe el usuario indicado en Auth.', 404);
  end if;

  perform app.iniciar_proceso_sistema('instalacion:primer_administrador');

  insert into app.cuenta (id, tipo, nombres, apellidos)
  values (p_usuario_id, 'PERSONAL', app.normalizar_nombre(p_nombres), app.normalizar_nombre(p_apellidos));
  insert into app.cuenta_rol (cuenta_id, rol) values (p_usuario_id, 'ADMIN');

  v_resultado := app.resumen_personal(p_usuario_id);
  perform app.auditar('personal.primer_administrador', 'cuenta', p_usuario_id::text, null, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.normalizar_nombre(text) from public, anon, authenticated, service_role;
revoke all on function app.normalizar_correo(text) from public, anon, authenticated, service_role;
revoke all on function app.normalizar_roles(text[]) from public, anon, authenticated, service_role;
revoke all on function app.exigir_motivo(text) from public, anon, authenticated, service_role;
revoke all on function app.bloquear_guardia_administradores() from public, anon, authenticated, service_role;
revoke all on function app.exigir_administrador_restante() from public, anon, authenticated, service_role;
revoke all on function app.resumen_personal(uuid) from public, anon, authenticated, service_role;
revoke all on function app.cuenta_personal_o_error(uuid) from public, anon, authenticated, service_role;
revoke all on function app.crear_primer_administrador(uuid, text, text) from public, anon, authenticated, service_role;

revoke all on function api.personal_validar_invitacion(text, text, text, text[]) from public, anon, authenticated, service_role;
revoke all on function api.personal_registrar(uuid, uuid, text, text, text[]) from public, anon, authenticated, service_role;
revoke all on function api.personal_listar(text, text, integer, integer) from public, anon, authenticated, service_role;
revoke all on function api.personal_cambiar_estado(uuid, uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function api.personal_actualizar_roles(uuid, uuid, text[], text) from public, anon, authenticated, service_role;
revoke all on function api.personal_actualizar_datos(uuid, uuid, text, text) from public, anon, authenticated, service_role;

grant execute on function api.personal_validar_invitacion(text, text, text, text[]) to authenticated;
grant execute on function api.personal_registrar(uuid, uuid, text, text, text[]) to authenticated;
grant execute on function api.personal_listar(text, text, integer, integer) to authenticated;
grant execute on function api.personal_cambiar_estado(uuid, uuid, text, text) to authenticated;
grant execute on function api.personal_actualizar_roles(uuid, uuid, text[], text) to authenticated;
grant execute on function api.personal_actualizar_datos(uuid, uuid, text, text) to authenticated;
