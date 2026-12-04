-- Asistente: «¿mañana hay clases?» con el calendario de las aulas de quien pregunta (F17, Base §6.17).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(14);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('curso@prueba.local', array['DOCENTE']) as curso \gset
select pg_temp.crear_sesion(:'curso') as s_curso \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'A') ->> 'id' as a5a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'B') ->> 'id' as a5b \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'curso', :'a5b', 'CURSO') is not null as ok1 \gset
-- Primer lunes de junio del año: lunes normal, martes feriado, miércoles sin clases solo en 5.º B,
-- jueves jornada especial del grado y sábado.
select d::date as lunes from generate_series(make_date(:y, 6, 1), make_date(:y, 6, 7), interval '1 day') d
 where extract(isodow from d) = 1 \gset
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', :'lunes'::date + 1, 'INSTITUCION', null, null, 'NO_LECTIVO', null, 'Feriado de prueba') is not null as e1 \gset
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', :'lunes'::date + 2, 'AULA', null, :'a5b', 'NO_LECTIVO', null, 'Visita de estudios') is not null as e2 \gset
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', :'lunes'::date + 3, 'GRADO', 5, null, 'JORNADA_ESPECIAL', null, 'Día del logro') is not null as e3 \gset

select ok(has_function_privilege('authenticated', 'api.asistente_calendario(date, date)', 'EXECUTE')
          and not has_function_privilege('anon', 'api.asistente_calendario(date, date)', 'EXECUTE'),
  'lo pide la persona con su sesión');

select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistente_calendario(:'lunes', :'lunes'::date + 5) as cal \gset
create temp table cal as select (:'cal')::jsonb as j;
create function pg_temp.dia(p_n int) returns jsonb language sql as $$
  select d from cal, jsonb_array_elements(j -> 'dias') d
   where (d ->> 'fecha')::date = (select (j -> 'dias' -> 0 ->> 'fecha')::date from cal) + p_n $$;

select is(((:'cal')::jsonb ->> 'aulas')::int, 2, 'el auxiliar: todas las aulas del año activo');
select is(jsonb_array_length((:'cal')::jsonb -> 'dias'), 6, 'un elemento por día del periodo');
select is(pg_temp.dia(0) - 'fecha', '{"lectivas": 2, "excepciones": []}'::jsonb, 'lunes normal: clases en las dos');
select is((pg_temp.dia(1) ->> 'lectivas')::int, 0, 'feriado: ninguna tiene clases');
select is((select array_agg(e ->> 'motivo' || '/' || (e ->> 'origen')) from jsonb_array_elements(pg_temp.dia(1) -> 'excepciones') e),
  array['Feriado de prueba/EXCEPCION_INSTITUCION', 'Feriado de prueba/EXCEPCION_INSTITUCION'], '…con su motivo, en cada aula');
select is((pg_temp.dia(2) ->> 'lectivas')::int, 1, 'una sola aula sin clases');
select is(pg_temp.dia(2) -> 'excepciones' -> 0 ->> 'aula', '5.º B', '…y se dice cuál');
select is((pg_temp.dia(3) ->> 'lectivas')::int, 2, 'jornada especial: sí hay clases');
select is(pg_temp.dia(3) -> 'excepciones' -> 0 ->> 'tipo', 'JORNADA_ESPECIAL', '…pero se avisa');
select is(pg_temp.dia(5) - 'fecha', '{"lectivas": 0, "excepciones": []}'::jsonb, 'sábado: sin clases y sin excepción');

select pg_temp.actuar_como(:'curso', :'s_curso');
select api.asistente_calendario(:'lunes'::date + 2, :'lunes'::date + 2) as cal_doc \gset
select is(((:'cal_doc')::jsonb ->> 'aulas')::int, 1, 'el docente: solo sus aulas');
select is((:'cal_doc')::jsonb -> 'dias' -> 0 ->> 'lectivas', '0', 'su aula (5.º B) no tiene clases ese día');

select throws_ok(format($$ select api.asistente_calendario(%L, %L::date + 40) $$, :'lunes', :'lunes'),
  'PT422', 'Indica un periodo de hasta un mes.', 'un periodo largo se rechaza');

select * from finish();
rollback;
