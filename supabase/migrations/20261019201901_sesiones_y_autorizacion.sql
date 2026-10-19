-- =============================================================================
-- Sesiones y autorización
-- Requisitos: RF-ACC-05, RF-ACC-06, RF-ACC-07, RNF-03 · Base Maestra §5, §6.1
-- Qué hace:
--   - Controla en el servidor la inactividad humana de una hora por sesión
--     (session_id del JWT). Las consultas automáticas no la prolongan; solo
--     las acciones humanas y los comandos.
--   - Si la sesión se cerró en Auth (auth.sessions), el acceso se corta en la
--     siguiente solicitud aunque el token aún no haya expirado.
--   - app.exigir_personal(): punto único de autorización que toda RPC del
--     personal invoca al empezar.
--   - RPC de sesión para la interfaz: iniciar, registrar actividad, consultar
--     mi cuenta y cerrar.
-- Reversión:  no aplica (estructura nueva).
-- =============================================================================

create table app.sesion_actividad (
  session_id               uuid primary key,
  cuenta_id                uuid not null references app.cuenta (id) on delete restrict,
  iniciada_en              timestamptz not null default now(),
  ultima_actividad_humana  timestamptz not null default now(),
  cerrada_en               timestamptz,
  constraint sesion_actividad_cierre_coherente check (cerrada_en is null or cerrada_en >= iniciada_en)
);

comment on table app.sesion_actividad is
  'Actividad humana por sesión de Auth. Una sesión con más de app.inactividad_maxima() '
  'sin actividad humana se rechaza en el servidor (RF-ACC-05).';

alter table app.sesion_actividad enable row level security;
create index sesion_actividad_cuenta_idx on app.sesion_actividad (cuenta_id);

create function app.inactividad_maxima()
returns interval
language sql
immutable
set search_path = ''
as $$
  select interval '1 hour';
$$;

-- -----------------------------------------------------------------------------
-- Comprueba la sesión del JWT actual. Con p_registrar_actividad = true, cuenta
-- como actividad humana y renueva el plazo. Devuelve la fila de la sesión.
-- -----------------------------------------------------------------------------
create function app.exigir_sesion(p_registrar_actividad boolean default false)
returns app.sesion_actividad
language plpgsql
set search_path = ''
as $$
declare
  v_usuario uuid := auth.uid();
  v_sesion_id uuid;
  v_sesion app.sesion_actividad;
begin
  begin
    v_sesion_id := (auth.jwt() ->> 'session_id')::uuid;
  exception when invalid_text_representation then
    v_sesion_id := null;
  end;

  if v_usuario is null or v_sesion_id is null then
    perform app.lanzar('sesion_invalida', 'La sesión no es válida. Inicia sesión nuevamente.', 401);
  end if;

  -- Cerrar sesión en Auth elimina la fila de auth.sessions: el acceso se corta ya.
  if not exists (select 1 from auth.sessions where id = v_sesion_id and user_id = v_usuario) then
    perform app.lanzar('sesion_cerrada', 'La sesión se cerró. Inicia sesión nuevamente.', 401);
  end if;

  select * into v_sesion from app.sesion_actividad where session_id = v_sesion_id for update;

  if not found then
    -- Primer uso de la sesión: requiere una cuenta existente (la FK lo exige).
    perform app.cuenta_actual();
    insert into app.sesion_actividad (session_id, cuenta_id)
    values (v_sesion_id, v_usuario)
    returning * into v_sesion;
    return v_sesion;
  end if;

  if v_sesion.cuenta_id <> v_usuario then
    perform app.lanzar('sesion_invalida', 'La sesión no es válida. Inicia sesión nuevamente.', 401);
  end if;
  if v_sesion.cerrada_en is not null then
    perform app.lanzar('sesion_cerrada', 'La sesión se cerró. Inicia sesión nuevamente.', 401);
  end if;
  if now() - v_sesion.ultima_actividad_humana > app.inactividad_maxima() then
    perform app.lanzar(
      'sesion_inactiva',
      'La sesión venció por inactividad. Inicia sesión nuevamente.',
      401
    );
  end if;

  if p_registrar_actividad then
    update app.sesion_actividad
       set ultima_actividad_humana = now()
     where session_id = v_sesion_id
    returning * into v_sesion;
  end if;

  return v_sesion;
end;
$$;

-- -----------------------------------------------------------------------------
-- Punto único de autorización del personal.
--   p_roles: roles admitidos (cualquiera de ellos). NULL = cualquier personal.
--   p_registrar_actividad: true en comandos y acciones humanas.
-- Orden: sesión (401) → cuenta activa (403) → tipo personal (403) → rol (403).
-- -----------------------------------------------------------------------------
create function app.exigir_personal(
  p_roles text[] default null,
  p_registrar_actividad boolean default false
)
returns app.cuenta
language plpgsql
set search_path = ''
as $$
declare
  v_cuenta app.cuenta;
begin
  perform app.exigir_sesion(p_registrar_actividad);
  v_cuenta := app.cuenta_actual();

  if v_cuenta.tipo <> 'PERSONAL' then
    perform app.lanzar('permiso_denegado', 'No tienes permiso para realizar esta operación.', 403);
  end if;

  if p_roles is not null and not (app.roles_vigentes(v_cuenta.id) && p_roles) then
    perform app.lanzar('permiso_denegado', 'No tienes permiso para realizar esta operación.', 403);
  end if;

  return v_cuenta;
end;
$$;

comment on function app.exigir_personal(text[], boolean) is
  'Toda RPC del personal empieza con esta llamada. Devuelve la cuenta del actor.';

-- -----------------------------------------------------------------------------
-- Datos de la cuenta actual para la interfaz.
-- -----------------------------------------------------------------------------
create function app.resumen_cuenta(p_cuenta app.cuenta, p_sesion app.sesion_actividad)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_cuenta.id,
    'tipo', p_cuenta.tipo,
    'nombres', p_cuenta.nombres,
    'apellidos', p_cuenta.apellidos,
    'correo', (select u.email from auth.users u where u.id = p_cuenta.id),
    'roles', to_jsonb(app.roles_vigentes(p_cuenta.id)),
    'sesion_vence_en', p_sesion.ultima_actividad_humana + app.inactividad_maxima()
  );
$$;

-- -----------------------------------------------------------------------------
-- RPC de sesión
-- -----------------------------------------------------------------------------

-- Se llama justo después de iniciar sesión en Auth. Registra la sesión y la
-- deja auditada.
create function api.sesion_iniciar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sesion app.sesion_actividad;
  v_cuenta app.cuenta;
begin
  v_cuenta := app.exigir_personal(null, true);
  v_sesion := app.exigir_sesion(false);
  perform app.auditar('sesion.inicio', 'sesion', v_sesion.session_id::text);
  return app.resumen_cuenta(v_cuenta, v_sesion);
end;
$$;

-- La interfaz la llama ante actividad humana (clic, tecla, escaneo), como
-- máximo una vez por minuto. Las consultas automáticas no la llaman.
create function api.sesion_registrar_actividad()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sesion app.sesion_actividad;
begin
  perform app.exigir_personal(null, false);
  v_sesion := app.exigir_sesion(true);
  return jsonb_build_object('sesion_vence_en', v_sesion.ultima_actividad_humana + app.inactividad_maxima());
end;
$$;

-- Consulta de la cuenta actual. No cuenta como actividad humana.
create function api.mi_cuenta()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cuenta app.cuenta;
begin
  v_cuenta := app.exigir_personal(null, false);
  return app.resumen_cuenta(v_cuenta, app.exigir_sesion(false));
end;
$$;

-- Cierre explícito (botón «Cerrar sesión» o «Cambiar operador»). La interfaz
-- luego cierra la sesión en Auth, que borra la fila de auth.sessions.
create function api.sesion_cerrar()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sesion app.sesion_actividad;
begin
  v_sesion := app.exigir_sesion(false);
  update app.sesion_actividad set cerrada_en = now() where session_id = v_sesion.session_id;
  perform app.auditar('sesion.cierre', 'sesion', v_sesion.session_id::text);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.inactividad_maxima() from public, anon, authenticated, service_role;
revoke all on function app.exigir_sesion(boolean) from public, anon, authenticated, service_role;
revoke all on function app.exigir_personal(text[], boolean) from public, anon, authenticated, service_role;
revoke all on function app.resumen_cuenta(app.cuenta, app.sesion_actividad)
  from public, anon, authenticated, service_role;

revoke all on function api.sesion_iniciar() from public, anon, authenticated, service_role;
revoke all on function api.sesion_registrar_actividad() from public, anon, authenticated, service_role;
revoke all on function api.mi_cuenta() from public, anon, authenticated, service_role;
revoke all on function api.sesion_cerrar() from public, anon, authenticated, service_role;

grant execute on function api.sesion_iniciar() to authenticated;
grant execute on function api.sesion_registrar_actividad() to authenticated;
grant execute on function api.mi_cuenta() to authenticated;
grant execute on function api.sesion_cerrar() to authenticated;
