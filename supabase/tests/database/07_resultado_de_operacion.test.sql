-- Consultar el resultado de una operación (RF-ASI-05, RNF-04).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(4);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('otro@prueba.local', array['ADMIN']) as otro \gset
select pg_temp.crear_sesion(:'otro') as s_otro \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset

select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.operacion_resultado('cccccccc-0000-0000-0000-000000000001'), null,
  'una operación no confirmada no tiene resultado');
select api.personal_actualizar_datos('cccccccc-0000-0000-0000-000000000001', :'aux', 'Ana', 'Ruiz', 'Corrección de prueba') as res \gset
select is(api.operacion_resultado('cccccccc-0000-0000-0000-000000000001'), :'res'::jsonb,
  'una operación confirmada devuelve su resultado');

select pg_temp.actuar_como(:'otro', :'s_otro');
select is(api.operacion_resultado('cccccccc-0000-0000-0000-000000000001'), null,
  'otro usuario no ve el resultado de una operación ajena');
select pg_temp.actuar_como_postgres();

select ok(not has_function_privilege('anon', 'api.operacion_resultado(uuid)', 'EXECUTE'),
  'anon no consulta operaciones');

select * from finish();
rollback;
