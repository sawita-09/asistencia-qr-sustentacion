-- Lo que hay que mirar hoy, en Inicio: suspensiones vigentes de la institución y justificaciones
-- recientes con filtros (F13c-2; N-180).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(23);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.registrar(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;
create function pg_temp.suspender(p_est uuid, p_desde date, p_hasta date) returns uuid language sql as $$
  select (api.suspension_registrar(gen_random_uuid(), p_est, p_desde, p_hasta, 'Resolución 12-2026', 'Falta grave') -> 'suspension' ->> 'id')::uuid; $$;
create function pg_temp.justificar(p_est uuid, p_fecha date, p_alcance text) returns uuid language sql as $$
  select (api.justificacion_registrar(gen_random_uuid(), p_est, array[p_fecha], p_alcance, 'Certificado') -> 'justificacion' ->> 'id')::uuid; $$;
create function pg_temp.apellidos(p jsonb) returns text language sql as $$
  select string_agg(f -> 'estudiante' ->> 'apellidos', ',' order by f -> 'estudiante' ->> 'apellidos') from jsonb_array_elements(p -> 'filas') f; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio') is not null;
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'B') ->> 'id' as a2b \gset
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');
select pg_temp.actuar_como(:'admin', :'s_admin');
-- Hoy y ayer son lectivos aunque caigan en fin de semana (jornada especial).
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba') is not null;
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy() - 1, 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba') is not null
 where pg_temp.hoy() - 1 >= :'inicio'::date;

select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.registrar('Aguilar', '73000001', :'a1a', :'inicio') as e1 \gset
select pg_temp.registrar('Benites', '73000002', :'a1a', :'inicio') as e2 \gset
select pg_temp.registrar('Cruz', '73000003', :'a2b', :'inicio') as e3 \gset
select pg_temp.registrar('Díaz', '73000004', :'a2b', :'inicio') as e4 \gset
-- Suspensiones: vigente hoy (e1), programada (e2), terminada (e3) y levantada entera (e4).
select pg_temp.suspender(:'e1', pg_temp.hoy(), pg_temp.hoy() + 3) as s1 \gset
select pg_temp.suspender(:'e2', pg_temp.hoy() + 2, pg_temp.hoy() + 6) as s2 \gset
select pg_temp.suspender(:'e3', :'inicio', :'inicio') as s3 \gset
select pg_temp.suspender(:'e4', pg_temp.hoy(), pg_temp.hoy() + 1) as s4 \gset
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.suspension_levantar(gen_random_uuid(), :'s4', pg_temp.hoy(), 'Registrada por error') is not null;
-- Justificaciones: tres vigentes (dos hoy, una ayer) y una anulada.
select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.justificar(:'e1', pg_temp.hoy(), 'FALTA') as j1 \gset
select pg_temp.justificar(:'e3', pg_temp.hoy(), 'TARDANZA') as j2 \gset
select pg_temp.justificar(:'e4', pg_temp.hoy() - 1, 'AMBAS') as j3 \gset
select pg_temp.justificar(:'e2', pg_temp.hoy(), 'FALTA') as j4 \gset
select api.justificacion_anular(gen_random_uuid(), :'j4', 'Duplicada') is not null;
-- Que j1 parezca registrada antes que las demás (orden por registro, la más reciente primero).
select pg_temp.actuar_como_postgres();
update app.justificacion set creada_en = creada_en - interval '1 hour' where id = :'j1';

-- Privilegios --------------------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'api.suspensiones_vigentes(date)', 'EXECUTE')
          and not has_function_privilege('anon', 'api.suspensiones_vigentes(date)', 'EXECUTE')
          and has_function_privilege('authenticated', 'api.justificaciones_listar(text, date, date, uuid, integer, integer)', 'EXECUTE')
          and not has_function_privilege('anon', 'api.justificaciones_listar(text, date, date, uuid, integer, integer)', 'EXECUTE'),
  'solo authenticated ejecuta las consultas nuevas');

-- Suspendidos hoy --------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.suspensiones_vigentes(pg_temp.hoy()) as hoy \gset
select is((:'hoy'::jsonb ->> 'total')::int, 1, 'hoy solo rige una suspensión (ni la programada, ni la terminada, ni la levantada)');
select is(pg_temp.apellidos(:'hoy'::jsonb), 'Aguilar', 'y es la de Aguilar');
select is(:'hoy'::jsonb -> 'filas' -> 0 -> 'estudiante' ->> 'aula', '1.º A', 'con el aula del estudiante');
select is(:'hoy'::jsonb -> 'filas' -> 0 ->> 'hasta_efectivo', (pg_temp.hoy() + 3)::text, 'y hasta cuándo rige');
select ok(:'hoy'::jsonb -> 'filas' -> 0 ?& array['id', 'desde', 'hasta', 'referencia', 'motivo', 'creada_en'], 'con los datos de la suspensión');
select is((api.suspensiones_vigentes(pg_temp.hoy() + 3) ->> 'total')::int, 2, 'en otra fecha, las que rijan ese día');
select is((api.suspensiones_vigentes(null) ->> 'total')::int, 1, 'sin fecha, hoy');
select is(pg_temp.apellidos(api.suspensiones_vigentes(pg_temp.hoy() + 3)), 'Aguilar,Benites', 'ordenadas por apellido');

-- Justificaciones recientes con filtros ------------------------------------------------------------------------------
select api.justificaciones_listar() as todas \gset
select is((:'todas'::jsonb ->> 'total')::int, 3, 'por defecto, solo las vigentes');
select is((select string_agg(f ->> 'id', ',') from jsonb_array_elements(:'todas'::jsonb -> 'filas') f),
          :'j3' || ',' || :'j2' || ',' || :'j1', 'la registrada más recientemente primero');
select ok(:'todas'::jsonb -> 'filas' -> 0 ?& array['alcance', 'referencia', 'estado', 'fechas', 'creada_en', 'creada_por']
          and :'todas'::jsonb -> 'filas' -> 0 -> 'estudiante' ?& array['id', 'codigo', 'apellidos', 'nombres', 'aula'],
  'cada fila trae la justificación y el estudiante con su aula');
select is((api.justificaciones_listar('ANULADA') ->> 'total')::int, 1, 'filtro por estado: anuladas');
select is((api.justificaciones_listar('TODAS') ->> 'total')::int, 4, 'o todas');
select is((api.justificaciones_listar('ACTIVA', pg_temp.hoy(), pg_temp.hoy()) ->> 'total')::int, 2,
  'filtro por fecha justificada (no por fecha de registro)');
select is((api.justificaciones_listar('ACTIVA', pg_temp.hoy() - 1, pg_temp.hoy() - 1) ->> 'total')::int, 1,
  'y «hasta» también limita (solo la de ayer)');
select is((api.justificaciones_listar('ACTIVA', null, null, :'a2b') ->> 'total')::int, 2, 'filtro por aula del estudiante');
select is(jsonb_array_length(api.justificaciones_listar('ACTIVA', null, null, null, 2, 0) -> 'filas'), 2, 'paginada');
select is((api.justificaciones_listar('ACTIVA', null, null, null, 2, 2) -> 'filas' -> 0 ->> 'id'), :'j1', 'con desplazamiento');
select throws_ok($$ select api.justificaciones_listar('VIGENTE') $$, 'PT422', null, 'el estado se valida');
select throws_ok(format($$ select api.justificaciones_listar('ACTIVA', %L, %L) $$, pg_temp.hoy(), pg_temp.hoy() - 1), 'PT422', null,
  'el rango de fechas se valida');

-- Permisos (§5) ---------------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok($$ select api.suspensiones_vigentes(null) $$, 'PT403', null, 'el docente no ve los suspendidos');
select throws_ok($$ select api.justificaciones_listar() $$, 'PT403', null, 'ni las justificaciones');

select * from finish();
rollback;
