-- =============================================================================
-- Institución y tiempo escolar
-- Requisitos: RF-ORG-05, RF-REP-01 · Base Maestra §7.1, §6.10.1, §10
-- Qué hace:   crea la configuración institucional (fila única) con los datos
--             del encabezado de reportes y la zona horaria, y las funciones que
--             calculan la fecha y la hora escolares. El frontend nunca calcula
--             la fecha oficial: la obtiene de api.reloj_escolar().
-- Reversión:  no aplica (estructura inicial).
-- =============================================================================

create table app.institucion (
  id               boolean primary key default true,
  zona_horaria     text not null default 'America/Lima',
  numero_ie        text not null,
  nombre_ie        text not null,
  codigo_modular   text not null,
  dre_codigo       text not null,
  dre_nombre       text not null,
  ugel_codigo      text not null,
  ugel_nombre      text not null,
  gestion          text not null,
  nivel            text not null,
  turno            text not null,
  departamento     text not null,
  provincia        text not null,
  distrito         text not null,
  actualizado_en   timestamptz not null default now(),
  constraint institucion_fila_unica check (id)
);

comment on table app.institucion is
  'Fila única con la identidad institucional (encabezado de reportes) y la zona '
  'horaria oficial. Solo el administrador la edita (RF-ORG-05, desde F3).';

alter table app.institucion enable row level security;

-- La zona horaria debe existir en PostgreSQL (un CHECK no puede consultar catálogos).
create function app.validar_zona_horaria_institucion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.zona_horaria) then
    perform app.lanzar('zona_horaria_invalida', 'La zona horaria indicada no existe.', 422);
  end if;
  new.actualizado_en := now();
  return new;
end;
$$;

revoke all on function app.validar_zona_horaria_institucion() from public, anon, authenticated, service_role;

create trigger institucion_validar_zona_horaria
  before insert or update on app.institucion
  for each row execute function app.validar_zona_horaria_institucion();

-- Datos institucionales públicos tomados del encabezado de la nómina SIAGIE y
-- de la plantilla de reporte (Base Maestra §6.4.1 y §6.10.1).
insert into app.institucion (
  numero_ie, nombre_ie, codigo_modular,
  dre_codigo, dre_nombre, ugel_codigo, ugel_nombre,
  gestion, nivel, turno, departamento, provincia, distrito
) values (
  '88021', 'ALFONSO UGARTE', '1002096-0',
  '0200', 'DRE Ancash', '020018', 'UGEL Santa',
  'Pública - Sector Educación', 'Secundaria', 'Mañana',
  'Áncash', 'Santa', 'Nuevo Chimbote'
);

-- -----------------------------------------------------------------------------
-- Tiempo escolar
-- -----------------------------------------------------------------------------
create function app.zona_horaria()
returns text
language sql
stable
set search_path = ''
as $$
  select zona_horaria from app.institucion where id;
$$;

create function app.fecha_escolar(p_instante timestamptz default now())
returns date
language sql
stable
set search_path = ''
as $$
  select (p_instante at time zone app.zona_horaria())::date;
$$;

create function app.hora_escolar(p_instante timestamptz default now())
returns time
language sql
stable
set search_path = ''
as $$
  select (p_instante at time zone app.zona_horaria())::time;
$$;

comment on function app.fecha_escolar(timestamptz) is
  'Fecha escolar (zona horaria institucional) de un instante; por defecto, ahora.';
comment on function app.hora_escolar(timestamptz) is
  'Hora escolar (zona horaria institucional) de un instante; por defecto, ahora.';

revoke all on function app.zona_horaria() from public, anon, authenticated, service_role;
revoke all on function app.fecha_escolar(timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.hora_escolar(timestamptz) from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- RPC: reloj oficial para la interfaz
-- -----------------------------------------------------------------------------
create function api.reloj_escolar()
returns table (fecha_escolar date, hora_escolar time, instante timestamptz, zona_horaria text)
language sql
stable
security definer
set search_path = ''
as $$
  select app.fecha_escolar(now()), app.hora_escolar(now()), now(), app.zona_horaria();
$$;

comment on function api.reloj_escolar() is
  'Fecha y hora oficiales del servidor en la zona institucional. La interfaz las '
  'muestra; nunca calcula la fecha escolar por su cuenta (Base Maestra §7.1).';

revoke all on function api.reloj_escolar() from public, anon, authenticated, service_role;
grant execute on function api.reloj_escolar() to authenticated;
