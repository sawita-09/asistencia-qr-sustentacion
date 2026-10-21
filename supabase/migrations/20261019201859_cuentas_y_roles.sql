-- =============================================================================
-- Cuentas y roles
-- Requisitos: RF-ACC-01, RF-ACC-02 · Base Maestra §5, §10 · ADR-12
-- Qué hace:   crea la cuenta del sistema (enlazada 1:1 con auth.users), de tipo
--             PERSONAL o FAMILIA, y los roles de personal con historial
--             (otorgado/revocado). Define cómo se obtiene la cuenta del usuario
--             actual y sus roles vigentes.
-- Reversión:  no aplica (estructura nueva).
-- =============================================================================

create table app.cuenta (
  id              uuid primary key references auth.users (id) on delete restrict,
  tipo            text not null,
  nombres         text not null,
  apellidos       text not null,
  estado          text not null default 'ACTIVA',
  creada_en       timestamptz not null default now(),
  actualizada_en  timestamptz not null default now(),
  constraint cuenta_tipo_valido check (tipo in ('PERSONAL', 'FAMILIA')),
  constraint cuenta_estado_valido check (estado in ('ACTIVA', 'INACTIVA')),
  constraint cuenta_nombres_validos check (
    nombres = btrim(nombres) and char_length(nombres) between 1 and 100 and nombres !~ '[[:cntrl:]]'
  ),
  constraint cuenta_apellidos_validos check (
    apellidos = btrim(apellidos) and char_length(apellidos) between 1 and 100 and apellidos !~ '[[:cntrl:]]'
  )
);

comment on table app.cuenta is
  'Cuenta del sistema, una por usuario de Auth. No se elimina: se desactiva (estado '
  'INACTIVA) para conservar la autoría histórica. El correo vive solo en auth.users.';

alter table app.cuenta enable row level security;

create table app.cuenta_rol (
  id            bigint generated always as identity primary key,
  cuenta_id     uuid not null references app.cuenta (id) on delete restrict,
  rol           text not null,
  otorgado_en   timestamptz not null default now(),
  otorgado_por  uuid,
  revocado_en   timestamptz,
  revocado_por  uuid,
  constraint cuenta_rol_valido check (rol in ('ADMIN', 'AUXILIAR', 'DOCENTE')),
  constraint cuenta_rol_revocacion_coherente check (
    (revocado_en is null and revocado_por is null) or (revocado_en is not null)
  )
);

comment on table app.cuenta_rol is
  'Roles de personal con historial. Vigente = revocado_en IS NULL. La tutoría no es un '
  'rol: es un tipo de asignación docente (F3). otorgado_por es nulo solo en la instalación.';

alter table app.cuenta_rol enable row level security;

-- Un mismo rol vigente una sola vez por cuenta.
create unique index cuenta_rol_vigente_unico on app.cuenta_rol (cuenta_id, rol)
  where revocado_en is null;

-- Solo las cuentas de personal tienen roles (ADR-12).
create function app.validar_rol_de_personal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from app.cuenta where id = new.cuenta_id and tipo = 'PERSONAL') then
    perform app.lanzar('rol_solo_personal', 'Solo las cuentas de personal pueden tener roles.', 422);
  end if;
  return new;
end;
$$;

create trigger cuenta_rol_solo_personal
  before insert or update of cuenta_id on app.cuenta_rol
  for each row execute function app.validar_rol_de_personal();

create function app.marcar_actualizacion_cuenta()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.actualizada_en := now();
  return new;
end;
$$;

create trigger cuenta_marcar_actualizacion
  before update on app.cuenta
  for each row execute function app.marcar_actualizacion_cuenta();

-- -----------------------------------------------------------------------------
-- Cuenta y roles del usuario actual
-- -----------------------------------------------------------------------------
create function app.roles_vigentes(p_cuenta_id uuid)
returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(rol order by rol), '{}')
    from app.cuenta_rol
   where cuenta_id = p_cuenta_id and revocado_en is null;
$$;

-- Devuelve la cuenta ACTIVA del usuario del JWT o rechaza la operación.
create function app.cuenta_actual()
returns app.cuenta
language plpgsql
set search_path = ''
as $$
declare
  v_cuenta app.cuenta;
begin
  select * into v_cuenta from app.cuenta where id = auth.uid();
  if not found then
    perform app.lanzar(
      'cuenta_no_registrada',
      'Tu usuario no tiene una cuenta habilitada en el sistema.',
      403
    );
  end if;
  if v_cuenta.estado <> 'ACTIVA' then
    perform app.lanzar(
      'cuenta_inactiva',
      'Tu cuenta está desactivada. Comunícate con el administrador.',
      403
    );
  end if;
  return v_cuenta;
end;
$$;

revoke all on function app.validar_rol_de_personal() from public, anon, authenticated, service_role;
revoke all on function app.marcar_actualizacion_cuenta() from public, anon, authenticated, service_role;
revoke all on function app.roles_vigentes(uuid) from public, anon, authenticated, service_role;
revoke all on function app.cuenta_actual() from public, anon, authenticated, service_role;
