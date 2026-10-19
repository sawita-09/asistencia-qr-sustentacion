-- =============================================================================
-- Esquemas y privilegios base
-- Requisitos: RNF-02, RNF-04 · Base Maestra §9.2, §11.1 · ADR-03, ADR-05
-- Qué hace:   crea el esquema privado `app` (tablas y funciones internas) y el
--             esquema `api` (única superficie expuesta, solo funciones), fija
--             los privilegios mínimos y define la forma única de lanzar
--             errores de negocio con código estable.
-- Reversión:  no aplica (estructura inicial vacía).
-- =============================================================================

create schema app;
comment on schema app is
  'Esquema privado: tablas y funciones internas. No se expone por la API de datos '
  'y ningún rol de la aplicación tiene USAGE sobre él (ADR-05).';

create schema api;
comment on schema api is
  'Única superficie expuesta por la API de datos: solo funciones RPC '
  'SECURITY DEFINER que validan permisos y reglas (ADR-03, ADR-05).';

-- Ningún rol de la aplicación usa `app` directamente.
revoke all on schema app from public, anon, authenticated, service_role;

-- Solo usuarios autenticados invocan RPC. `anon` no tiene nada (ADR-05).
revoke all on schema api from public, anon, service_role;
grant usage on schema api to authenticated;

-- Objetos futuros: ninguna tabla ni secuencia nace con privilegios para los
-- roles de la aplicación. Las funciones requieren REVOKE explícito en cada
-- migración, porque PostgreSQL concede EXECUTE a PUBLIC de forma global y un
-- privilegio por defecto por esquema no puede quitarlo (lección de la
-- migración 032 del proyecto anterior). Las pruebas pgTAP lo verifican.
alter default privileges in schema app
  revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema app
  revoke all on sequences from public, anon, authenticated, service_role;
alter default privileges in schema api
  revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema api
  revoke all on sequences from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Errores de negocio
--
-- Toda regla incumplida se informa con app.lanzar(). El SQLSTATE 'PTnnn' hace
-- que la API de datos responda con el estado HTTP nnn; el HINT lleva el código
-- estable que usan el backend y el frontend; el mensaje va en español y no
-- incluye identificadores internos ni datos personales (Base Maestra §9.7).
-- -----------------------------------------------------------------------------
create function app.lanzar(
  p_codigo text,
  p_mensaje text,
  p_estado_http integer default 400
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_estado_http not in (400, 401, 403, 404, 409, 422) then
    raise exception 'Estado HTTP no permitido para errores de negocio: %', p_estado_http;
  end if;
  if p_codigo !~ '^[a-z][a-z0-9_]{2,62}$' then
    raise exception 'Código de error inválido: %', p_codigo;
  end if;

  raise exception using
    errcode = 'PT' || p_estado_http::text,
    message = p_mensaje,
    hint = p_codigo;
end;
$$;

comment on function app.lanzar(text, text, integer) is
  'Lanza un error de negocio: SQLSTATE PTnnn (estado HTTP), HINT = código estable, '
  'mensaje en español sin datos internos.';

revoke all on function app.lanzar(text, text, integer) from public, anon, authenticated, service_role;
