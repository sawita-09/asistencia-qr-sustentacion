-- Búsqueda de estudiantes por grado (RF-EST-04).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(7);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset
create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.registrar(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select pg_temp.registrar('Aguilar', '75000001', :'a1a', :'inicio');
select pg_temp.registrar('Benites', '75000002', :'a1b', :'inicio');
select pg_temp.registrar('Cruz', '75000003', :'a2a', :'inicio');
-- Incorporado mañana en 2.º A: aparece por su aula próxima, como con el filtro de aula.
select pg_temp.registrar('Díaz', '75000004', :'a2a', pg_temp.hoy() + 1);
select api.asignacion_docente_crear(gen_random_uuid(), :'doc', :'a1a', 'CURSO');

select is((api.estudiantes_buscar(p_grado => 1) ->> 'total')::int, 2, 'el filtro por grado reúne todas sus secciones');
select is((select string_agg(f ->> 'apellidos', ' ' order by f ->> 'apellidos')
             from jsonb_array_elements(api.estudiantes_buscar(p_grado => 2, p_anio_id => :'anio'::uuid) -> 'filas') f),
  'Cruz Díaz', 'incluye a quien empieza en una fecha próxima, como el filtro por aula');
select is((api.estudiantes_buscar(p_grado => 1, p_aula_id => :'a1b'::uuid) ->> 'total')::int, 1, 'grado y aula se combinan');
select is((api.estudiantes_buscar(p_grado => 3) ->> 'total')::int, 0, 'un grado sin estudiantes no devuelve nada');
select is((api.estudiantes_buscar() ->> 'total')::int, 4, 'sin filtro se ven todos');
select pg_temp.actuar_como(:'doc', :'s_doc');
select is((api.estudiantes_buscar(p_grado => 1) ->> 'total')::int, 1, 'el docente sigue viendo solo sus aulas');

select pg_temp.actuar_como_postgres();
select hasnt_function('api', 'estudiantes_buscar', array['text', 'uuid', 'uuid', 'date', 'integer', 'integer'],
  'la firma anterior (sin grado) ya no existe');

select * from finish();
rollback;
