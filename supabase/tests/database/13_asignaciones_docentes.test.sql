-- Asignaciones docentes (RF-ACC-03, RF-ORG-02, Base §4 y §5).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(25);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset
select pg_temp.crear_personal('doc2@prueba.local', array['DOCENTE', 'AUXILIAR']) as doc2 \gset

create function pg_temp.asignadas(p_cuenta uuid, p_fecha date) returns int
language sql security definer set search_path = '' as $$
  select count(*)::int from app.aulas_asignadas(p_cuenta, p_fecha);
$$;

create function pg_temp.hoy() returns date
language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
-- El año de prueba cubre la fecha escolar actual para poder comprobar «vigente».
select api.anio_crear(gen_random_uuid(), extract(year from pg_temp.hoy())::int,
  make_date(extract(year from pg_temp.hoy())::int, 1, 2),
  make_date(extract(year from pg_temp.hoy())::int, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select ((:'anio_json'::jsonb) ->> 'fin')::date as fin \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset

-- Validaciones -----------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(
  format($$ select api.asignacion_docente_crear(gen_random_uuid(), %L, %L, 'CURSO') $$, :'doc', :'a1a'),
  'PT403', 'No tienes permiso para realizar esta operación.', 'un auxiliar no asigna docentes');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(
  format($$ select api.asignacion_docente_crear(gen_random_uuid(), %L, %L, 'CURSO') $$, :'aux', :'a1a'),
  'PT422', 'La cuenta no tiene el rol de docente.', 'solo se asignan cuentas con rol DOCENTE');
select throws_ok(
  format($$ select api.asignacion_docente_crear(gen_random_uuid(), %L, %L, 'JEFATURA') $$, :'doc', :'a1a'),
  'PT422', 'El tipo debe ser CURSO o TUTORIA.', 'el tipo se valida');
select throws_ok(
  format($$ select api.asignacion_docente_crear(gen_random_uuid(), %L, %L, 'CURSO', %L, %L) $$, :'doc', :'a1a', (:'inicio'::date - 1), :'fin'),
  'PT422', 'La vigencia debe estar dentro del año escolar.', 'la vigencia no sale del año');
select throws_ok(
  format($$ select api.asignacion_docente_crear(gen_random_uuid(), %L, %L, 'CURSO', %L, %L) $$, :'doc', :'a1a', :'fin', :'inicio'),
  'PT422', 'La fecha de inicio debe ser anterior o igual a la de fin.', 'inicio ≤ fin');

-- Crear ----------------------------------------------------------------------------------------------
select api.asignacion_docente_crear('dddddddd-0000-0000-0000-000000000201', :'doc', :'a1a', 'CURSO') as curso \gset
select is(((:'curso'::jsonb) ->> 'inicio') || '..' || ((:'curso'::jsonb) ->> 'fin'), :'inicio' || '..' || :'fin',
  'sin fechas, la asignación cubre todo el año (RF-ACC-03)');
select is((:'curso'::jsonb) ->> 'vigente', 'true', 'una asignación que cubre hoy está vigente');
select is((:'curso'::jsonb) -> 'aula' ->> 'nombre', '1.º A', 'el resumen incluye el aula');
select is(
  api.asignacion_docente_crear('dddddddd-0000-0000-0000-000000000201', :'doc', :'a1a', 'CURSO'),
  :'curso'::jsonb, 'el reintento devuelve la misma asignación');
select throws_ok(
  format($$ select api.asignacion_docente_crear(gen_random_uuid(), %L, %L, 'CURSO', %L, %L) $$, :'doc', :'a1a', (:'inicio'::date + 30), (:'inicio'::date + 60)),
  'PT409', 'El docente ya tiene una asignación de ese tipo en esa aula durante esas fechas.', 'no se solapan asignaciones del mismo tipo');
select lives_ok(
  format($$ select api.asignacion_docente_crear(gen_random_uuid(), %L, %L, 'TUTORIA') $$, :'doc', :'a1a'),
  'el mismo docente puede ser además tutor de la misma aula');
select lives_ok(
  format($$ select api.asignacion_docente_crear(gen_random_uuid(), %L, %L, 'CURSO') $$, :'doc2', :'a1a'),
  'una cuenta con varios roles se asigna si uno de ellos es DOCENTE');
select is(pg_temp.asignadas(:'doc', pg_temp.hoy()), 1, 'aulas_asignadas devuelve el aula vigente (sin repetir por tipo)');
select is(pg_temp.asignadas(:'doc', (:'inicio'::date - 1)), 0, 'fuera de la vigencia no hay aulas asignadas');

-- Terminar -------------------------------------------------------------------------------------------
select (:'curso'::jsonb) ->> 'id' as curso_id \gset
select throws_ok(
  format($$ select api.asignacion_docente_terminar(gen_random_uuid(), %L, %L, '') $$, :'curso_id', (:'inicio'::date + 10)),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'terminar exige motivo');
select throws_ok(
  format($$ select api.asignacion_docente_terminar(gen_random_uuid(), %L, %L, 'Prueba') $$, :'curso_id', (:'inicio'::date - 1)),
  'PT422', 'La fecha de fin no puede ser anterior al inicio.', 'el fin no precede al inicio');
select throws_ok(
  format($$ select api.asignacion_docente_terminar(gen_random_uuid(), %L, %L, 'Prueba') $$, :'curso_id', :'fin'),
  'PT422', 'La nueva fecha de fin debe ser anterior a la actual.', 'terminar siempre acorta');
select api.asignacion_docente_terminar(gen_random_uuid(), :'curso_id', (:'inicio'::date + 10), 'Cambio de carga horaria') as terminada \gset
select is(((:'terminada'::jsonb) ->> 'fin')::date, (:'inicio'::date + 10), 'la vigencia se acorta a la fecha indicada');
select lives_ok(
  format($$ select api.asignacion_docente_crear(gen_random_uuid(), %L, %L, 'CURSO', %L, null) $$, :'doc', :'a1a', (:'inicio'::date + 11)),
  'tras terminarla, se puede crear otra desde el día siguiente');

-- Listados -----------------------------------------------------------------------------------------
select is(jsonb_array_length(api.asignaciones_docentes_listar(:'anio', :'a1a')), 4, 'el administrador lista por aula');
select is(jsonb_array_length(api.asignaciones_docentes_listar(:'anio', null, :'doc2')), 1, 'el administrador lista por docente');
select pg_temp.actuar_como(:'doc', :'s_doc');
select is(jsonb_array_length(api.mis_asignaciones_docentes()), 3, 'el docente ve sus propias asignaciones');
select throws_ok(format($$ select api.asignaciones_docentes_listar(%L) $$, :'anio'), 'PT403', null,
  'el docente no lista las asignaciones de los demás');

-- Inhabilitar un aula exige resolver sus asignaciones (RF-ORG-02) --------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(
  format($$ select api.aula_cambiar_estado(gen_random_uuid(), %L, 'INHABILITADA', 'Prueba') $$, :'a1a'),
  'PT409', 'El aula tiene asignaciones docentes vigentes o futuras. Termínalas antes de inhabilitarla.',
  'no se inhabilita un aula con asignaciones vigentes');
select is(
  api.aula_cambiar_estado(gen_random_uuid(), :'a1b', 'INHABILITADA', 'Sin asignaciones') ->> 'estado',
  'INHABILITADA', 'un aula sin asignaciones sí se inhabilita');

select * from finish();
rollback;
