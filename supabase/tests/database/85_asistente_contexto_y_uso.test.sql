-- Asistente: contexto, nombres para el filtro, uso, frecuentes y ranking (Base §6.17, N-231, ADR-18).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(30);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutora1a@prueba.local', array['DOCENTE']) as tutora \gset
select pg_temp.crear_sesion(:'tutora') as s_tutora \gset
select pg_temp.crear_personal('curso@prueba.local', array['DOCENTE']) as curso \gset
select pg_temp.crear_sesion(:'curso') as s_curso \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.habil(p_n int) returns date language sql security definer set search_path = '' as $$
  select d::date from generate_series(app.fecha_escolar() - 1, app.fecha_escolar() - 40, interval '-1 day') d
   where extract(isodow from d) < 6 offset p_n - 1 limit 1; $$;
create function pg_temp.usos(p_cuenta uuid) returns bigint language sql security definer set search_path = '' as $$
  select count(*) from app.asistente_uso where cuenta_id = p_cuenta; $$;
-- Falta cerrada de un estudiante en un día (cierre del aula y recálculo).
create function pg_temp.falta(p_estudiante uuid, p_aula uuid, p_fecha date, p_responsable uuid)
returns void language plpgsql as $$
begin
  insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id)
  values (p_aula, p_fecha, 'MANUAL', p_responsable) on conflict do nothing;
  perform app.recalcular_estado_diario(p_estudiante, p_fecha);
end; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'A') ->> 'id' as a5a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'B') ->> 'id' as a5b \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tutora', :'a5a', 'TUTORIA') is not null as ok1 \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'curso', :'a5a', 'CURSO') is not null as ok2 \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe Rojas', 'Ana', '2010-05-01', 'DNI', '70000011', :'a5a', :'inicio') -> 'estudiante' ->> 'id' as ana \gset
select api.estudiante_registrar(gen_random_uuid(), 'Mamani', 'Luis', '2010-06-01', 'DNI', '70000012', :'a5a', :'inicio') -> 'estudiante' ->> 'id' as luis \gset
select api.estudiante_registrar(gen_random_uuid(), 'Garcia', 'Rosa', '2010-07-01', 'DNI', '70000013', :'a5b', :'inicio') -> 'estudiante' ->> 'id' as rosa \gset

-- Faltas cerradas: Ana 3, Rosa 2 (en 5.º B), Luis 1.
select pg_temp.actuar_como_postgres();
select pg_temp.falta(:'ana', :'a5a', pg_temp.habil(n), :'aux') from generate_series(1, 3) n;
select pg_temp.falta(:'luis', :'a5a', pg_temp.habil(1), :'aux');
select pg_temp.falta(:'rosa', :'a5b', pg_temp.habil(n), :'aux') from generate_series(1, 2) n;

-- Permisos -------------------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'api.asistente_contexto()', 'EXECUTE')
          and not has_function_privilege('anon', 'api.asistente_contexto()', 'EXECUTE'),
  'el contexto lo pide la persona con su sesión');
select ok(has_function_privilege('service_role', 'api.asistente_nombres()', 'EXECUTE')
          and not has_function_privilege('authenticated', 'api.asistente_nombres()', 'EXECUTE')
          and not has_function_privilege('anon', 'api.asistente_nombres()', 'EXECUTE'),
  'los nombres de todos los estudiantes solo los pide el backend con su clave secreta (RF-ASE-02)');
select ok(not has_table_privilege('authenticated', 'app.asistente_uso', 'SELECT'),
  'el registro de uso no se lee directamente');

-- Contexto ---------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistente_contexto() as ctx_aux \gset
select is(((:'ctx_aux'::jsonb) ->> 'hoy')::date, pg_temp.hoy(), 'trae la fecha escolar');
select is((:'ctx_aux'::jsonb) ->> 'todos_visibles', 'true', 'el auxiliar ve a todos los estudiantes');
select is(jsonb_array_length((:'ctx_aux'::jsonb) -> 'aulas'), 2, '…y todas las aulas del año activo');
select is((:'ctx_aux'::jsonb) -> 'estudiantes', '[]'::jsonb, 'sin repetir la lista de todos');
select pg_temp.actuar_como(:'curso', :'s_curso');
select api.asistente_contexto() as ctx_doc \gset
select is((:'ctx_doc'::jsonb) ->> 'todos_visibles', 'false', 'el docente no ve a todos');
select is((:'ctx_doc'::jsonb) -> 'aulas' -> 0 ->> 'nombre', '5.º A', 'solo sus aulas');
select is(jsonb_array_length((:'ctx_doc'::jsonb) -> 'aulas'), 1, 'solo una');
select is((select array_agg(e ->> 'apellidos' order by e ->> 'apellidos')
             from jsonb_array_elements((:'ctx_doc'::jsonb) -> 'estudiantes') e),
  array['Mamani', 'Quispe Rojas'], 'y solo los estudiantes de sus aulas (no Rosa, de 5.º B)');
select ok((:'ctx_doc'::text) !~ '7000001', 'sin documentos');

-- Nombres para el filtro: solo service_role ----------------------------------------------------------------
select pg_temp.actuar_como_postgres();
set local role service_role;
select api.asistente_nombres() as nombres \gset
reset role;
select is(jsonb_array_length(:'nombres'::jsonb), 3, 'el backend recibe los nombres de todos');
select ok((:'nombres'::text) !~ '7000001', 'sin documentos');
select pg_temp.actuar_como(:'curso', :'s_curso');
select throws_ok($$ select api.asistente_nombres() $$, '42501', null,
  'un docente no puede pedir los nombres de otras aulas');

-- Registro de uso y frecuentes -------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistente_registrar('faltas_cuantas', '{"cuando": "hoy", "aula": "5A"}', true, 950) as u1 \gset
select api.asistente_registrar('faltas_cuantas', '{"cuando": "hoy", "aula": "5A"}', true, 900) is not null as _x \gset
select api.asistente_registrar('alertas', '{}', true, 800) is not null as _x \gset
select api.asistente_registrar('no_entendida', '{}', false, 700) is not null as _x \gset
select is(pg_temp.usos(:'aux'), 4::bigint, 'cada pregunta queda registrada');
select throws_ok($$ select api.asistente_registrar('estudiante_dia', '{"estudiante": "x"}', true, 1) $$,
  'PT422', 'Solo se registran cuándo, aula, grado, indicador y tema.', 'nunca se registra al estudiante');
select throws_ok($$ select api.asistente_registrar('faltas_cuantas', '{"frase": "cuantos faltaron"}', true, 1) $$,
  'PT422', null, 'ni la frase');
select throws_ok($$ select api.asistente_registrar('Faltas; drop', '{}', true, 1) $$,
  'PT422', 'La intención no es válida.', 'la intención tiene formato fijo');
select api.asistente_frecuentes() as frec \gset
select is((:'frec'::jsonb) -> 0 ->> 'intencion', 'faltas_cuantas', 'la más usada va primero');
select is(((:'frec'::jsonb) -> 0 ->> 'veces')::int, 2, 'con sus veces');
select is(jsonb_array_length(:'frec'::jsonb), 2, 'sin las no entendidas');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.asistente_frecuentes(), '[]'::jsonb, 'cada persona ve solo las suyas');
select throws_ok(format($$ select api.asistente_valorar(%L, true) $$, :'u1'),
  'PT404', null, 'nadie valora la pregunta de otra persona');
select pg_temp.actuar_como(:'aux', :'s_aux');
select lives_ok(format($$ select api.asistente_valorar(%L, true) $$, :'u1'), 'la propia sí');

-- Ranking de faltas sin justificar ---------------------------------------------------------------------------
select api.ranking_faltas(pg_temp.habil(10), pg_temp.hoy()) as rk \gset
select is((select array_agg((f ->> 'apellidos') || ':' || (f ->> 'faltas'))
             from jsonb_array_elements((:'rk'::jsonb) -> 'filas') f),
  array['Quispe Rojas:3', 'Garcia:2', 'Mamani:1'], 'el auxiliar ve a todos, de más a menos faltas');
select is(jsonb_array_length(api.ranking_faltas(pg_temp.habil(10), pg_temp.hoy(), :'a5a', null, 5) -> 'filas'),
  2, 'filtra por aula');
select pg_temp.actuar_como(:'tutora', :'s_tutora');
select is((select array_agg(f ->> 'apellidos')
             from jsonb_array_elements(api.ranking_faltas(pg_temp.habil(10), pg_temp.hoy()) -> 'filas') f),
  array['Quispe Rojas', 'Mamani'], 'la tutora solo ve sus tutorías');
select throws_ok(format($$ select api.ranking_faltas(%L, %L, %L) $$, pg_temp.habil(10), pg_temp.hoy(), :'a5b'),
  'PT403', 'Solo puedes consultar tus aulas de tutoría.', 'ni pide otra aula');
select pg_temp.actuar_como(:'curso', :'s_curso');
select throws_ok(format($$ select api.ranking_faltas(%L, %L) $$, pg_temp.habil(10), pg_temp.hoy()),
  'PT403', 'El ranking de faltas lo ven el administrador, el auxiliar y el tutor de sus aulas.',
  'el docente de curso no ve el ranking');

select * from finish();
rollback;
