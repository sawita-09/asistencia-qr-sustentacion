-- Estudiantes sin asignación vigente (RF-EST-10, N-36) y preparación del año (RF-EST-09, N-37).
-- Años lejanos y fechas explícitas: no depende del día en que corre.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(22);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.fila(p jsonb, p_codigo text) returns jsonb language sql as $$
  select f from jsonb_array_elements(p -> 'filas') f where f ->> 'codigo' = p_codigo; $$;
create function pg_temp.codigos(p jsonb) returns text[] language sql as $$
  select coalesce(array_agg(f ->> 'codigo' order by f ->> 'codigo'), '{}') from jsonb_array_elements(p -> 'filas') f; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select api.anio_crear(gen_random_uuid(), 2038, '2038-03-01', '2038-12-17') ->> 'id' as a38 \gset
select api.anio_crear(gen_random_uuid(), 2040, '2040-03-01', '2040-12-18') ->> 'id' as a40 \gset
select api.anio_crear(gen_random_uuid(), 2041, '2041-03-01', '2041-12-17') ->> 'id' as a41 \gset
select api.aula_crear(gen_random_uuid(), :'a38', 5, 'A') ->> 'id' as x38 \gset
select api.aula_crear(gen_random_uuid(), :'a40', 1, 'A') ->> 'id' as x40 \gset
select api.aula_crear(gen_random_uuid(), :'a41', 2, 'A') ->> 'id' as x41 \gset
select api.aula_crear(gen_random_uuid(), :'a41', 3, 'B') ->> 'id' as x41b \gset

select pg_temp.actuar_como(:'aux', :'s_aux');
-- Egresado de un año antiguo: fuera del alcance.
select api.estudiante_registrar(gen_random_uuid(), 'Antiguo', 'Uno', '2020-01-01', 'DNI', '82000001', :'x38', '2038-03-01') -> 'estudiante' ->> 'codigo' as c_antiguo \gset
-- Del año anterior, todavía sin aula en el año nuevo.
select api.estudiante_registrar(gen_random_uuid(), 'Benites', 'Prev', '2020-01-01', 'DNI', '82000002', :'x40', '2040-03-01') -> 'estudiante' as e_prev \gset
select (:'e_prev'::jsonb) ->> 'codigo' as c_prev \gset
select (:'e_prev'::jsonb) ->> 'id' as id_prev \gset
-- Retirado durante el año consultado.
select api.estudiante_registrar(gen_random_uuid(), 'Cruz', 'Retiro', '2020-01-01', 'DNI', '82000003', :'x41', '2041-03-01') -> 'estudiante' as e_ret \gset
select (:'e_ret'::jsonb) ->> 'codigo' as c_ret \gset
select api.estudiante_terminar_asignacion(gen_random_uuid(), ((:'e_ret'::jsonb) ->> 'id')::uuid, '2041-05-03', 'RETIRO', 'Se retiró') is not null;
-- Con aula vigente, y con aula futura dentro del año: no figuran.
select api.estudiante_registrar(gen_random_uuid(), 'Díaz', 'Vigente', '2020-01-01', 'DNI', '82000004', :'x41', '2041-03-01') -> 'estudiante' ->> 'codigo' as c_vig \gset
select api.estudiante_registrar(gen_random_uuid(), 'Espinoza', 'Futuro', '2020-01-01', 'DNI', '82000005', :'x41', '2041-09-01') -> 'estudiante' ->> 'codigo' as c_fut \gset
-- Sin ninguna aula registrada (por ejemplo, tras compensar un lote).
select pg_temp.actuar_como_postgres();
insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por) values ('Flores', 'Sinaula', '2020-01-01', :'admin')
returning codigo as c_none, id as id_none \gset
insert into app.documento_estudiante (estudiante_id, tipo, numero, registrado_por) values (:'id_none', 'DNI', '82000006', :'admin');

select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiantes_sin_asignacion(:'a41', '2041-06-01') as r \gset
select is(pg_temp.codigos(:'r'), (select array_agg(c order by c) from unnest(array[:'c_prev', :'c_ret', :'c_none']) c),
  'figuran el del año anterior, el retirado del año y el que no tiene aula; no el antiguo, el vigente ni el futuro');
select is((:'r'::jsonb) ->> 'total', '3', 'el total cuenta todas las filas');
select is(pg_temp.fila(:'r', :'c_prev') ->> 'situacion', 'AUN_NO_ASIGNADO', 'del año anterior: aún no asignado');
select is(pg_temp.fila(:'r', :'c_prev') -> 'ultima_aula' ->> 'nombre', '1.º A', 'con su última aula');
select is(pg_temp.fila(:'r', :'c_prev') -> 'ultima_aula' ->> 'anio', '2040', '… y su año');
select is(pg_temp.fila(:'r', :'c_ret') ->> 'situacion', 'ASIGNACION_TERMINADA', 'el retirado: asignación terminada');
select is(pg_temp.fila(:'r', :'c_ret') ->> 'causa', 'RETIRO', '… con su causa');
select is(pg_temp.fila(:'r', :'c_ret') -> 'ultima_aula' ->> 'hasta', '2041-05-02', '… y hasta cuándo estuvo (D-1)');
select ok(pg_temp.fila(:'r', :'c_none') -> 'ultima_aula' = 'null'::jsonb, 'sin aula registrada: última aula nula («Sin aula anterior registrada»)');
select is(pg_temp.fila(:'r', :'c_none') -> 'documento' ->> 'numero', '82000006', 'el auxiliar ve el documento');

-- Filtros y paginación ------------------------------------------------------------------------------
select is(pg_temp.codigos(api.estudiantes_sin_asignacion(:'a41', '2041-06-01', null, 'ASIGNACION_TERMINADA')), array[:'c_ret'],
  'filtro por situación');
select is(pg_temp.codigos(api.estudiantes_sin_asignacion(:'a41', '2041-06-01', null, null, 1)), array[:'c_prev'],
  'filtro por grado de la última aula');
select is(pg_temp.codigos(api.estudiantes_sin_asignacion(:'a41', '2041-06-01', '82000006')), array[:'c_none'],
  'búsqueda por documento');
select is(jsonb_array_length(api.estudiantes_sin_asignacion(:'a41', '2041-06-01', null, null, null, 1, 1) -> 'filas'), 1,
  'paginación (una fila por página)');
select is(api.estudiantes_sin_asignacion(:'a41', '2041-04-01') ->> 'total', '2',
  'antes del retiro, el retirado todavía tiene aula vigente');
select is(api.estudiantes_sin_asignacion(:'a41') ->> 'fecha', '2041-03-01',
  'sin fecha, un año que todavía no empieza se consulta en su inicio');

-- RF-EST-09: incorporar al estudiante del año anterior en el año nuevo lo saca de la lista ---------------
select api.estudiante_incorporar(gen_random_uuid(), :'id_prev', :'x41b', '2041-03-01') is not null;
select ok(not (pg_temp.codigos(api.estudiantes_sin_asignacion(:'a41', '2041-06-01')) @> array[:'c_prev']),
  'incorporado en el año nuevo, ya no figura');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.asignacion_estudiante where estudiante_id = :'id_prev' and anio_id = :'a40'), 1,
  'su asignación del año anterior se conserva (sin promoción automática)');

-- Errores y autorización -----------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.estudiantes_sin_asignacion(%L, '2040-06-01') $$, :'a41'), 'PT422',
  'La fecha debe estar dentro del año escolar.', 'la fecha debe estar dentro del año');
select throws_ok($$ select api.estudiantes_sin_asignacion(null) $$, 'PT422', 'Indica el año escolar.', 'el año es obligatorio');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.estudiantes_sin_asignacion(%L) $$, :'a41'), 'PT403', null, 'el docente no consulta la lista');
select pg_temp.actuar_como_postgres();
update app.anio_escolar set estado = 'CERRADO' where id = :'a38';
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.estudiantes_sin_asignacion(%L) $$, :'a38'), 'PT403',
  'Solo el administrador consulta años cerrados.', 'el auxiliar no consulta años cerrados');

select * from finish();
rollback;
