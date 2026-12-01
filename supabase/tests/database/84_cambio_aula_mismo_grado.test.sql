-- Cambio de aula solo dentro del mismo grado; el administrador corrige un grado mal registrado (N-232, RF-EST-06).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(16);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date
language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.aula_en(p_estudiante uuid, p_fecha date) returns uuid
language sql security definer set search_path = '' as $$
  select (app.asignacion_en_fecha(p_estudiante, p_fecha)).aula_id;
$$;
create function pg_temp.auditorias(p_accion text, p_estudiante uuid) returns bigint
language sql security definer set search_path = '' as $$
  select count(*) from app.auditoria where accion = p_accion and entidad_id = p_estudiante::text;
$$;
create function pg_temp.ultimo_motivo(p_accion text, p_estudiante uuid) returns text
language sql security definer set search_path = '' as $$
  select motivo from app.auditoria where accion = p_accion and entidad_id = p_estudiante::text
   order by id desc limit 1;
$$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'A') ->> 'id' as a5a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'B') ->> 'id' as a5b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 4, 'A') ->> 'id' as a4a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset

select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Ficticio Uno', 'Estudiante', '2010-03-01',
  'DNI', '70000001', :'a5a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset

-- Firma ----------------------------------------------------------------------------------------------
select hasnt_function('api', 'estudiante_cambiar_aula', array['uuid', 'uuid', 'uuid', 'date', 'text'],
  'la firma anterior de cinco parámetros ya no existe');
select ok(has_function_privilege('authenticated',
    'api.estudiante_cambiar_aula(uuid, uuid, uuid, date, text, boolean)', 'execute')
  and not has_function_privilege('anon',
    'api.estudiante_cambiar_aula(uuid, uuid, uuid, date, text, boolean)', 'execute'),
  'la firma nueva solo la ejecuta authenticated');

-- Cambio de sección dentro del grado -------------------------------------------------------------------
select api.estudiante_cambiar_aula(gen_random_uuid(), :'e1', :'a5b', :'inicio'::date + 10, 'Cambio de sección')
  -> 'estudiante' ->> 'id' as _x \gset
select is(pg_temp.aula_en(:'e1', :'inicio'::date + 10), :'a5b'::uuid,
  'el auxiliar cambia de sección dentro del mismo grado (5.º A → 5.º B)');
select is(pg_temp.auditorias('estudiante.cambiar_aula', :'e1'), 1::bigint,
  'el cambio de sección se audita como cambio de aula');

-- Otro grado sin corrección: rechazado para todos -----------------------------------------------------------
select throws_ok(format($$ select api.estudiante_cambiar_aula(gen_random_uuid(), %L, %L, %L, 'Reubicación') $$,
    :'e1', :'a4a', :'inicio'::date + 20),
  'PT422', 'Durante el año solo se cambia de sección dentro del mismo grado. Si el grado se registró por error, el administrador puede corregirlo.',
  'el auxiliar no puede bajar a un estudiante de 5.º a 4.º');
select throws_ok(format($$ select api.estudiante_cambiar_aula(gen_random_uuid(), %L, %L, %L, 'Reubicación') $$,
    :'e1', :'a1a', :'inicio'::date + 20),
  'PT422', null, 'ni pasarlo de 5.º a 1.º');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.estudiante_cambiar_aula(gen_random_uuid(), %L, %L, %L, 'Reubicación', false) $$,
    :'e1', :'a4a', :'inicio'::date + 20),
  'PT422', null, 'el administrador tampoco cambia de grado sin marcar la corrección');

-- Corrección de grado: solo el administrador y solo si cambia el grado ---------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.estudiante_cambiar_aula(gen_random_uuid(), %L, %L, %L, 'Error de registro', true) $$,
    :'e1', :'a4a', :'inicio'::date + 20),
  'PT403', 'Solo el administrador puede corregir el grado de un estudiante.',
  'el auxiliar no puede corregir el grado');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.estudiante_cambiar_aula(gen_random_uuid(), %L, %L, %L, 'Error de registro', true) $$,
    :'e1', :'a4a', :'inicio'::date + 20),
  'PT403', null, 'el docente no puede cambiar de aula ni corregir el grado');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.estudiante_cambiar_aula(gen_random_uuid(), %L, %L, %L, 'Error de registro', true) $$,
    :'e1', :'a5a', :'inicio'::date + 20),
  'PT422', 'La nueva aula es del mismo grado: es un cambio de sección, no una corrección de grado.',
  'marcar la corrección con un aula del mismo grado se rechaza');

select api.estudiante_cambiar_aula('cccccccc-0000-0000-0000-000000000084', :'e1', :'a4a', :'inicio'::date + 20,
  'Se registró en 5.º por error; es de 4.º', true) as corr \gset
select is(pg_temp.aula_en(:'e1', :'inicio'::date + 20), :'a4a'::uuid,
  'el administrador corrige el grado registrado por error');
select is(pg_temp.aula_en(:'e1', :'inicio'::date + 19), :'a5b'::uuid,
  'el aula anterior sigue hasta el día previo');
select is(pg_temp.auditorias('estudiante.corregir_grado', :'e1'), 1::bigint,
  'la corrección se audita como corrección de grado');
select is(pg_temp.ultimo_motivo('estudiante.corregir_grado', :'e1'),
  'Se registró en 5.º por error; es de 4.º', 'con su motivo');
select is(api.estudiante_cambiar_aula('cccccccc-0000-0000-0000-000000000084', :'e1', :'a4a', :'inicio'::date + 20,
    'Se registró en 5.º por error; es de 4.º', true),
  :'corr'::jsonb, 'reintentar la corrección devuelve el mismo resultado (idempotencia)');
select throws_ok(format($$ select api.estudiante_cambiar_aula('cccccccc-0000-0000-0000-000000000084', %L, %L, %L,
    'Se registró en 5.º por error; es de 4.º', false) $$, :'e1', :'a4a', :'inicio'::date + 20),
  'PT409', null, 'la misma clave sin la marca de corrección es un conflicto');

select * from finish();
rollback;
