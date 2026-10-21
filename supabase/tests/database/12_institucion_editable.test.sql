-- Información institucional editable (RF-ORG-05, invariante 10).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(10);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.institucion_consultar() ->> 'nombre_ie', 'ALFONSO UGARTE', 'cualquier personal consulta la institución');
select throws_ok(
  $$ select api.institucion_actualizar(gen_random_uuid(), '{"turno": "Tarde"}', 'Cambio de turno') $$,
  'PT403', 'No tienes permiso para realizar esta operación.', 'un auxiliar no edita la institución');

select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(
  $$ select api.institucion_actualizar(gen_random_uuid(), '{"turno": "Tarde"}', '') $$,
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'editar exige motivo');
select throws_ok(
  $$ select api.institucion_actualizar(gen_random_uuid(), '{}', 'Nada') $$,
  'PT422', 'Indica al menos un campo para actualizar.', 'se exige al menos un campo');
select throws_ok(
  $$ select api.institucion_actualizar(gen_random_uuid(), '{"zona_horaria": "UTC"}', 'Intento') $$,
  'PT422', 'Uno de los campos no se puede editar desde la aplicación.', 'la zona horaria no se edita desde la aplicación');
select throws_ok(
  $$ select api.institucion_actualizar(gen_random_uuid(), '{"turno": "  "}', 'Vacío') $$,
  'PT422', 'Cada campo es obligatorio y admite hasta 120 caracteres.', 'no se admiten valores vacíos');

select api.institucion_actualizar('ffffffff-0000-0000-0000-000000000001', '{"turno": " Tarde ", "ugel_nombre": "UGEL  Santa"}', 'Actualización de la UGEL') as res \gset
select is((:'res'::jsonb) ->> 'turno' || '|' || ((:'res'::jsonb) ->> 'ugel_nombre'), 'Tarde|UGEL Santa',
  'los campos se actualizan normalizados y los demás se conservan');
select is((:'res'::jsonb) ->> 'codigo_modular', '1002096-0', 'los campos no enviados se conservan');
select is(
  api.institucion_actualizar('ffffffff-0000-0000-0000-000000000001', '{"turno": " Tarde ", "ugel_nombre": "UGEL  Santa"}', 'Actualización de la UGEL'),
  :'res'::jsonb, 'el reintento devuelve el mismo resultado');
select pg_temp.actuar_como_postgres();
select is(
  (select (antes ->> 'turno') || '→' || (despues ->> 'turno') || '/' || motivo
     from app.auditoria where accion = 'institucion.actualizar'),
  'Mañana→Tarde/Actualización de la UGEL', 'el cambio queda auditado con antes, después y motivo');

select * from finish();
rollback;
