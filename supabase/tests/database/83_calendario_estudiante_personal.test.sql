-- Calendario de asistencia del estudiante para el personal (RF-REP-09, N-230, matriz §5).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(23);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutora1a@prueba.local', array['DOCENTE']) as tutora \gset
select pg_temp.crear_sesion(:'tutora') as s_tutora \gset
select pg_temp.crear_personal('tutor1b@prueba.local', array['DOCENTE']) as tutor_b \gset
select pg_temp.crear_sesion(:'tutor_b') as s_tutor_b \gset
select pg_temp.crear_personal('curso@prueba.local', array['DOCENTE']) as curso \gset
select pg_temp.crear_sesion(:'curso') as s_curso \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
-- Día hábil n-ésimo antes de hoy.
create function pg_temp.habil(p_n int) returns date language sql as $$
  select d::date from generate_series(app.fecha_escolar() - 1, app.fecha_escolar() - 40, interval '-1 day') d
   where extract(isodow from d) < 6 offset p_n - 1 limit 1; $$;
-- El día pedido dentro del calendario del mes que lo contiene.
create function pg_temp.dia(p_estudiante uuid, p_fecha date) returns jsonb language sql as $$
  select d from jsonb_array_elements(api.estudiante_mes(p_estudiante, p_fecha) -> 'dias') d
   where d ->> 'fecha' = p_fecha::text; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tutora', :'a1a', 'TUTORIA') is not null as ok1 \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tutor_b', :'a1b', 'TUTORIA') is not null as ok2 \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'curso', :'a1a', 'CURSO') is not null as ok3 \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a1b', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select pg_temp.actuar_como_postgres();

-- Luis estuvo en 1.º B hasta d2 y desde d2 está en 1.º A. En 1.º B tuvo una falta (d3, con cierre);
-- en 1.º A llegó puntual (d1).
select pg_temp.habil(1) as d1 \gset
select pg_temp.habil(2) as d2 \gset
select pg_temp.habil(3) as d3 \gset
select id as asig_b, upper(vigencia) as fin_b from app.asignacion_estudiante where estudiante_id = :'e2' \gset
update app.asignacion_estudiante
   set vigencia = daterange(lower(vigencia), :'d2'::date), causa_termino = 'CAMBIO_AULA', motivo_termino = 'Prueba'
 where id = :'asig_b';
insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, asignacion_anterior_id)
values (:'e2', :'a1a', :'anio', daterange(:'d2'::date, :'fin_b'::date), 'CAMBIO_AULA', :'asig_b');
insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id) values (:'a1b', :'d3', 'MANUAL', :'aux');
select app.recalcular_estado_diario(:'e2', :'d3');
insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, clasificacion, actor_id,
                                  operation_id, asignacion_id, aula_id)
select :'e2', :'d1', 'INGRESO', 'MANUAL', '07:40', 'PUNTUAL', :'aux', gen_random_uuid(), s.id, s.aula_id
  from app.asignacion_estudiante s where s.estudiante_id = :'e2' and s.vigencia @> :'d1'::date;
select app.recalcular_estado_diario(:'e2', :'d1');

-- El auxiliar y el administrador ven todos los días ------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_mes(:'e2', :'d1') as mes \gset
select is((:'mes'::jsonb) ->> 'mes', date_trunc('month', :'d1'::date)::date::text, 'devuelve el mes pedido');
select is(jsonb_array_length((:'mes'::jsonb) -> 'dias'),
  -- Hasta el fin del mes o del año de la prueba (30-12): en diciembre son 30 días.
  extract(day from least(date_trunc('month', :'d1'::date) + interval '1 month - 1 day',
                         make_date(:y, 12, 30)))::int, 'con todos sus días');
select is(pg_temp.dia(:'e2', :'d1') ->> 'estado', 'PUNTUAL', 'el auxiliar ve el día en el aula actual…');
select is(pg_temp.dia(:'e2', :'d1') ->> 'hora_ingreso', '07:40', '…con la hora de ingreso');
select is(pg_temp.dia(:'e2', :'d3') ->> 'estado', 'FALTA', '…y el día en el aula anterior');
select is(((:'mes'::jsonb) -> 'resumen_anio' ->> 'faltas')::int, 1, 'el resumen del año cuenta las dos aulas');
select ok((:'mes'::text) !~ '70000002', 'sin el documento del estudiante');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(pg_temp.dia(:'e2', :'d3') ->> 'estado', 'FALTA', 'el administrador también lo ve');

-- La tutora de 1.º A ve solo los días en su aula (matriz §5: tutoría) ---------------------------------------------
select pg_temp.actuar_como(:'tutora', :'s_tutora');
select is(pg_temp.dia(:'e2', :'d1') ->> 'estado', 'PUNTUAL', 'la tutora ve el día en su aula');
select is(pg_temp.dia(:'e2', :'d3') ->> 'estado', 'OTRA_AULA', 'el día en otra aula sale como OTRA_AULA…');
select is(pg_temp.dia(:'e2', :'d3') - 'fecha' - 'estado', '{}'::jsonb, '…sin ningún detalle');
select is((api.estudiante_mes(:'e2', :'d1') -> 'resumen_anio' ->> 'faltas')::int, 0,
  'la falta de la otra aula no entra en su resumen');
select is((api.estudiante_mes(:'e2', :'d1') -> 'resumen_anio' ->> 'puntuales')::int, 1, '…la puntualidad de su aula sí');
select lives_ok(format($$ select api.estudiante_mes(%L) $$, :'e1'), 'la tutora consulta a una estudiante de su aula');

-- El tutor de 1.º B ve lo de su aula: el pasado de Luis, no su presente -------------------------------------------
select pg_temp.actuar_como(:'tutor_b', :'s_tutor_b');
select is(pg_temp.dia(:'e2', :'d3') ->> 'estado', 'FALTA', 'el tutor del aula anterior ve los días en su aula');
select is(pg_temp.dia(:'e2', :'d1') ->> 'estado', 'OTRA_AULA', '…y no los del aula nueva');
select throws_ok(format($$ select api.estudiante_mes(%L) $$, :'e1'), 'PT404', null,
  'una estudiante que nunca estuvo en sus aulas «no existe»');

-- El docente de curso no tiene el calendario --------------------------------------------------------------------
select pg_temp.actuar_como(:'curso', :'s_curso');
select throws_ok(format($$ select api.estudiante_mes(%L) $$, :'e1'), 'PT403', null,
  'el docente de curso ve a la estudiante en su aula, pero no su calendario');

-- Límites -------------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.estudiante_mes(%L, %L) $$, :'e1', make_date(:y - 1, 6, 1)), 'PT422', null,
  'solo el año escolar actual');
select throws_ok(format($$ select api.estudiante_mes(%L) $$, gen_random_uuid()), 'PT404', null,
  'un estudiante que no existe');
select pg_temp.actuar_como_postgres();

-- Privilegios ---------------------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'api.estudiante_mes(uuid, date)', 'execute'), 'anon no ejecuta la consulta');
select ok(has_function_privilege('authenticated', 'api.estudiante_mes(uuid, date)', 'execute'),
  'authenticated sí (la RPC decide el ámbito)');
select ok(not has_function_privilege('authenticated', 'app.conteo_estudiante_aulas(uuid, date, date, uuid[])', 'execute'),
  'el ayudante interno no se expone');

select * from finish();
rollback;
