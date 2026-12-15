-- Seguridad base (ADR-05, Base Maestra §11.1). Estas comprobaciones recorren
-- TODOS los objetos de `app` y `api`: protegen también las migraciones futuras.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- Esquemas -------------------------------------------------------------------
select has_schema('app');
select has_schema('api');
select ok(not has_schema_privilege('anon', 'app', 'USAGE'), 'anon no usa el esquema app');
select ok(not has_schema_privilege('authenticated', 'app', 'USAGE'), 'authenticated no usa el esquema app');
select ok(not has_schema_privilege('anon', 'api', 'USAGE'), 'anon no usa el esquema api');
select ok(has_schema_privilege('authenticated', 'api', 'USAGE'), 'authenticated usa el esquema api');

-- Tablas -----------------------------------------------------------------------
select is(
  (select count(*)::int from information_schema.role_table_grants
    where table_schema in ('app', 'api')
      and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')),
  0,
  'ninguna tabla de app/api concede privilegios a PUBLIC, anon, authenticated ni service_role'
);
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'app' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  0,
  'todas las tablas de app tienen RLS activado'
);
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'api' and c.relkind in ('r', 'p', 'v', 'm')),
  0,
  'el esquema api no contiene tablas ni vistas'
);

-- Privilegios por defecto: una tabla nueva en app nace sin privilegios ajenos.
create table app._prueba_privilegios_defecto (x integer);
select is(
  (select count(*)::int from information_schema.role_table_grants
    where table_schema = 'app' and table_name = '_prueba_privilegios_defecto'
      and grantee <> current_user),
  0,
  'una tabla nueva en app no hereda privilegios para otros roles'
);

-- Funciones --------------------------------------------------------------------
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app'
      and (has_function_privilege('anon', p.oid, 'EXECUTE')
        or has_function_privilege('authenticated', p.oid, 'EXECUTE')
        or has_function_privilege('service_role', p.oid, 'EXECUTE'))),
  0,
  'ninguna función de app es ejecutable por anon, authenticated ni service_role'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'api' and has_function_privilege('anon', p.oid, 'EXECUTE')),
  0,
  'ninguna función de api es ejecutable por anon'
);
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname), '{}') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'api' and has_function_privilege('service_role', p.oid, 'EXECUTE')),
  array['asistente_ejemplos', 'asistente_nombres', 'asistente_nombres_personas', 'entrega_registrar', 'familia_aviso_privacidad', 'familia_registro_confirmar', 'familia_registro_reservar', 'outbox_reclamar'],
  'service_role (la clave secreta) solo ejecuta el registro público de familias, su aviso, el despacho de avisos (N-155) , los nombres para el filtro del asistente (RF-ASE-02; estudiantes y cuentas) y sus frases corregidas (RF-ASE-15)'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'api' and not p.prosecdef),
  0,
  'todas las funciones de api son SECURITY DEFINER'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('app', 'api')
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg
                       where cfg like 'search_path=%')),
  0,
  'todas las funciones de app y api fijan search_path'
);

-- Errores de negocio -------------------------------------------------------------
select throws_ok(
  $$ select app.lanzar('periodo_cerrado', 'El mes ya está cerrado.', 409) $$,
  'PT409',
  'El mes ya está cerrado.',
  'app.lanzar usa SQLSTATE PTnnn y el mensaje indicado'
);
create function pg_temp.hint_de(p_sql text) returns text
language plpgsql as $f$
declare v_hint text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return v_hint;
end;
$f$;
select is(
  pg_temp.hint_de($$ select app.lanzar('periodo_cerrado', 'El mes ya está cerrado.', 409) $$),
  'periodo_cerrado',
  'app.lanzar envía el código estable en HINT'
);
select throws_ok(
  $$ select app.lanzar('codigo_valido', 'x', 500) $$,
  'P0001',
  null,
  'app.lanzar rechaza estados HTTP que no son de negocio'
);

select * from finish();
rollback;
