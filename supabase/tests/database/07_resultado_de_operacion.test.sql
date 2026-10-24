-- Consultar el resultado de una operación (RF-ASI-05, RNF-04; cualquier cuenta, N-170).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(7);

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

-- Una cuenta de familia consulta sus propias operaciones inciertas (N-170, hallazgo R4).
select pg_temp.crear_usuario('familia@prueba.local') as fam \gset
insert into app.cuenta (id, tipo, nombres, apellidos) values (:'fam', 'FAMILIA', 'Rosa', 'Quispe');
insert into app.apoderado values (:'fam', 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
select pg_temp.crear_sesion(:'fam') as s_fam \gset
select pg_temp.actuar_como(:'fam', :'s_fam');
select api.familia_avisos_activar('cccccccc-0000-0000-0000-000000000002', 'https://fcm.googleapis.com/fcm/send/r4',
  'B' || repeat('x', 86), repeat('a', 22)) as res_fam \gset
select is(api.operacion_resultado('cccccccc-0000-0000-0000-000000000002'), :'res_fam'::jsonb,
  'una cuenta de familia ve el resultado de su propia operación');
select is(api.operacion_resultado('cccccccc-0000-0000-0000-000000000001'), null,
  'y no el de una operación del personal');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.operacion_resultado('cccccccc-0000-0000-0000-000000000002'), null,
  'el personal no ve el resultado de una operación de la familia');
select pg_temp.actuar_como_postgres();

select * from finish();
rollback;
