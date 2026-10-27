-- Cierre del día con una lista de aulas (F13e-2; N-185, RF-ASI-08). Cada aula por separado, mismo informe.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(14);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.aulas(j jsonb) returns text language sql as $$
  select string_agg((e ->> 'aula') || ':' || (e ->> 'estado'), ' ' order by e ->> 'aula') from jsonb_array_elements(j -> 'aulas') e; $$;
create function pg_temp.cierres(a uuid) returns int language sql security definer set search_path = '' as $$
  select count(*)::int from app.cierre_diario where aula_id = a and deshecho_en is null; $$;

select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio') is not null;
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba') is not null;
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'AULA', null, :'a2a', 'NO_LECTIVO', null, 'Sin clases') is not null;
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a1b', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset

-- Privilegios ------------------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'api.cierre_diario_ejecutar_aulas(uuid, date, uuid[])', 'EXECUTE')
          and not has_function_privilege('anon', 'api.cierre_diario_ejecutar_aulas(uuid, date, uuid[])', 'EXECUTE'),
  'solo authenticated cierra por lista de aulas');

-- Validaciones -------------------------------------------------------------------------------------------------
select throws_ok(format($$ select api.cierre_diario_ejecutar_aulas(gen_random_uuid(), %L, '{}'::uuid[]) $$, pg_temp.hoy()),
  'PT422', 'Elige al menos un aula.', 'al menos un aula');
select throws_ok(format($$ select api.cierre_diario_ejecutar_aulas(gen_random_uuid(), %L, array[%L]::uuid[]) $$, pg_temp.hoy() + 1, :'a1a'),
  'PT422', 'No se cierran días futuros.', 'no se cierran días futuros');
select throws_ok(format($$ select api.cierre_diario_ejecutar_aulas(gen_random_uuid(), %L, array[%L, %L]::uuid[]) $$, pg_temp.hoy(), :'a1a', gen_random_uuid()),
  'PT404', null, 'un aula que no existe: no se cierra ninguna');
select is(pg_temp.cierres(:'a1a'), 0, 'y 1.º A sigue sin cierre');
select throws_ok(format($$ select api.cierre_diario_ejecutar_aulas(gen_random_uuid(), %L, array(select gen_random_uuid() from generate_series(1, 61))) $$, pg_temp.hoy()),
  'PT422', 'Elige como máximo 60 aulas a la vez.', 'con un límite');

-- Cada aula por separado, con su informe ---------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', pg_temp.hoy(), :'a1b') is not null;
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.cierre_diario_ejecutar_aulas('bbbbbbbb-0000-0000-0000-000000000641', pg_temp.hoy(), array[:'a2a', :'a1b', :'a1a', :'a1a']::uuid[]) as r \gset
select is(pg_temp.aulas(:'r'::jsonb), '1.º A:CERRADA 1.º B:YA_CERRADA 2.º A:NO_LECTIVO',
  'cada aula se informa por separado: cerrada, ya cerrada o no cerrable (una no impide las demás)');
select is(jsonb_array_length(:'r'::jsonb -> 'aulas'), 3, 'un aula repetida cuenta una vez');
select is(:'r'::jsonb ->> 'fecha', pg_temp.hoy()::text, 'con la fecha');
select ok((:'r'::jsonb -> 'aulas' -> 0) ?& array['aula_id', 'aula', 'estado', 'con_ingreso', 'sin_ingreso', 'cierre'],
  'con el mismo informe por aula que el cierre por alcance');
select is(pg_temp.cierres(:'a1a') + pg_temp.cierres(:'a1b'), 2, 'cada aula tiene un solo cierre vigente');
select is(api.cierre_diario_ejecutar_aulas('bbbbbbbb-0000-0000-0000-000000000641', pg_temp.hoy(), array[:'a2a', :'a1b', :'a1a', :'a1a']::uuid[]),
  :'r'::jsonb, 'el reintento devuelve lo mismo');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion = 'cierre_diario.ejecutar'
            and entidad_id in (select id::text from app.cierre_diario where aula_id = :'a1a')), 1,
  'el cierre queda auditado por aula, como siempre');

-- Permisos (§5) ---------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.cierre_diario_ejecutar_aulas(gen_random_uuid(), %L, array[%L]::uuid[]) $$, pg_temp.hoy(), :'a1a'),
  'PT403', null, 'el docente no cierra');

select * from finish();
rollback;
