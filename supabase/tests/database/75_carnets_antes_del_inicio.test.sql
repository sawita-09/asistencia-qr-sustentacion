-- Carnets antes del primer día (N-214): el listado del aula incluye a los estudiantes cuya
-- asignación todavía no empieza, para imprimir los carnets con anticipación; los retirados no.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(10);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date
language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.h(p text) returns text
language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex'); $$;
create function pg_temp.fila(p_listado jsonb, p_estudiante uuid) returns jsonb
language sql as $$ select f from jsonb_array_elements(p_listado -> 'filas') f where f ->> 'estudiante_id' = p_estudiante::text; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 31)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'A') ->> 'id' as a5a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'B') ->> 'id' as a5b \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2010-05-01', 'DNI', '70200001', :'a5a', :'inicio') -> 'estudiante' ->> 'id' as e_hoy \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2010-06-01', 'DNI', '70200002', :'a5a', :'inicio') -> 'estudiante' ->> 'id' as e_prox \gset
select api.estudiante_registrar(gen_random_uuid(), 'Soto', 'Mía', '2010-07-01', 'DNI', '70200003', :'a5a', :'inicio') -> 'estudiante' ->> 'id' as e_retirado \gset
select api.estudiante_registrar(gen_random_uuid(), 'Vega', 'Iván', '2010-08-01', 'DNI', '70200004', :'a5b', :'inicio') -> 'estudiante' ->> 'id' as e_otra \gset

-- Luis y Iván empiezan mañana (como una nómina cargada para el primer día); Mía se retiró ayer.
select pg_temp.actuar_como_postgres();
update app.asignacion_estudiante set vigencia = daterange(pg_temp.hoy() + 1, upper(vigencia), '[)')
 where estudiante_id in (:'e_prox', :'e_otra');
update app.asignacion_estudiante set vigencia = daterange(lower(vigencia), pg_temp.hoy(), '[)')
 where estudiante_id = :'e_retirado';

select pg_temp.actuar_como(:'aux', :'s_aux');
select api.credenciales_listar(:'a5a') as l1 \gset
select is(jsonb_array_length(:'l1'::jsonb -> 'filas'), 2, 'el aula lista al estudiante de hoy y al que empieza mañana');
select ok(pg_temp.fila(:'l1', :'e_prox') is not null, 'el que todavía no empieza aparece');
select is((pg_temp.fila(:'l1', :'e_prox') ->> 'desde')::date, pg_temp.hoy() + 1, 'con la fecha en que empieza');
select is(pg_temp.fila(:'l1', :'e_hoy') -> 'desde', 'null'::jsonb, 'el que ya está en el aula no lleva fecha');
select ok(pg_temp.fila(:'l1', :'e_retirado') is null, 'el retirado no aparece');
select ok(pg_temp.fila(:'l1', :'e_otra') is null, 'ni el que empezará en otra aula');
select is(jsonb_array_length(api.credenciales_listar(:'a5b') -> 'filas'), 1, 'que sale en la suya');

-- Se le emite el carnet antes de empezar y el listado lo muestra.
select is(
  jsonb_array_length(api.credenciales_emitir(gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('estudiante_id', :'e_prox', 'token_hash', pg_temp.h('TP1'))),
    false, null, repeat('0', 64)) -> 'emitidas'),
  1, 'se emite el carnet del que todavía no empieza');
select is(pg_temp.fila(api.credenciales_listar(:'a5a'), :'e_prox') -> 'credencial' ->> 'estado', 'ACTIVA',
  'y el listado muestra su carnet activo');
select is((pg_temp.fila(api.credenciales_listar(:'a5a'), :'e_prox') ->> 'total_emitidas')::int, 1,
  'con una sola emisión');

select * from finish();
rollback;
