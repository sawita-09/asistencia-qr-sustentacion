-- Categoría de los días no lectivos (N-28).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(6);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset

select is(api.calendario_excepcion_crear(gen_random_uuid(), :'anio', make_date(:y, 7, 28), 'INSTITUCION', null, null,
  'NO_LECTIVO', null, 'Fiestas Patrias', 'FERIADO') ->> 'categoria', 'FERIADO', 'un no lectivo admite la categoría feriado');
select is(api.calendario_excepcion_crear(gen_random_uuid(), :'anio', make_date(:y, 7, 29), 'INSTITUCION', null, null,
  'NO_LECTIVO', null, 'Vacaciones de medio año') ->> 'categoria', null, 'la categoría es opcional');
select throws_ok(format($$ select api.calendario_excepcion_crear(gen_random_uuid(), %L, make_date(%s, 8, 1), 'INSTITUCION', null, null,
  'JORNADA_ESPECIAL', null, 'Recuperación', 'FERIADO') $$, :'anio', :y),
  'PT422', 'La categoría (FERIADO, VACACIONES o SIN_CLASES) solo se indica en un día no lectivo.', 'una jornada especial no lleva categoría');
select throws_ok(format($$ select api.calendario_excepcion_crear(gen_random_uuid(), %L, make_date(%s, 8, 2), 'INSTITUCION', null, null,
  'NO_LECTIVO', null, 'Motivo', 'PUENTE') $$, :'anio', :y),
  'PT422', null, 'la categoría se valida');
select pg_temp.actuar_como_postgres();
select is((select lectivo from app.dia_escolar(:'a1a', make_date(:y, 7, 28))), false, 'el feriado sigue siendo un día no lectivo');
select hasnt_function('api', 'calendario_excepcion_crear',
  array['uuid', 'uuid', 'date', 'text', 'integer', 'uuid', 'text', 'time without time zone', 'text'],
  'la firma anterior (sin categoría) ya no existe');

select * from finish();
rollback;
