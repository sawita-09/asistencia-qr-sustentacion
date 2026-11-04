-- Pendientes de salida (RF-SAL-08, N-66, N-69).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(17);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.categoria(p jsonb, p_est uuid) returns text language sql as $$
  select coalesce((select f ->> 'categoria' from jsonb_array_elements(p -> 'filas') f where f ->> 'estudiante_id' = p_est::text), 'NINGUNA'); $$;
create function pg_temp.fila(p jsonb, p_est uuid) returns jsonb language sql as $$
  select f from jsonb_array_elements(p -> 'filas') f where f ->> 'estudiante_id' = p_est::text; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
create function pg_temp.alumno(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;
select pg_temp.alumno('Sinsalida', '71000001', :'a1a', :'inicio') as e1 \gset
select pg_temp.alumno('Temporal', '71000002', :'a1a', :'inicio') as e2 \gset
select pg_temp.alumno('Permanece', '71000003', :'a1a', :'inicio') as e3 \gset
select pg_temp.alumno('Vencida', '71000004', :'a1a', :'inicio') as e4 \gset
select pg_temp.alumno('Salio', '71000005', :'a1a', :'inicio') as e5 \gset
select pg_temp.alumno('Ausente', '71000006', :'a1a', :'inicio') as e6 \gset
select pg_temp.alumno('Segundo', '71000007', :'a2a', :'inicio') as e7 \gset
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy() - 1, 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select pg_temp.actuar_como_postgres();
-- Salida 00:02–00:03: «ahora» ya pasó el fin de la salida.
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '00:01', time '00:02', time '00:03', 'Prueba');
-- N-202: con el fin de la salida ya pasado, el ingreso manual de hoy necesita una habilitación.
insert into app.habilitacion (operacion, medio, alcance, desde, hasta, motivo, creada_por)
values ('INGRESO', 'MANUAL', 'INSTITUCION', clock_timestamp(), clock_timestamp() + interval '1 hour', 'Prueba (N-202)', :'admin');
select pg_temp.actuar_como(:'aux', :'s_aux');

select api.asistencia_ingreso_manual(gen_random_uuid(), e, null, 'PUNTUAL')
  from unnest(array[:'e1', :'e2', :'e3', :'e4', :'e5', :'e7']::uuid[]) e;
select api.movimiento_salida_temporal(gen_random_uuid(), :'e2', null, 'Cita', 'Director', '00:01:30', '00:01');
select api.permanencia_crear(gen_random_uuid(), array[:'e3']::uuid[], pg_temp.hoy(), null, '23:59', 'Ensayo', 'Director', 'Prof. Rivas');
select api.permanencia_crear(gen_random_uuid(), array[:'e4']::uuid[], pg_temp.hoy(), null, '23:59', 'Taller', 'Director', 'Prof. Vega') ->> 'id' as p4 \gset
select pg_temp.actuar_como_postgres();
update app.autorizacion_movimiento set hora_limite = '00:02:30' where id = :'p4';
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_salida_manual(gen_random_uuid(), :'e5', null, null, 'Se fue tarde');

-- Hoy, después del fin de la salida ------------------------------------------------------------------------
select api.pendientes_salida(pg_temp.hoy(), :'a1a') as p \gset
select is(pg_temp.categoria(:'p', :'e1'), 'SIN_SALIDA', 'dentro, sin permanencia y pasado el fin de la salida: sin salida');
select is(pg_temp.categoria(:'p', :'e2'), 'TEMPORAL_SIN_RETORNO', 'salida temporal sin retorno');
select ok((pg_temp.fila(:'p', :'e2') ->> 'minutos_retraso')::int > 0, '…con su retraso hasta ahora');
select is(pg_temp.categoria(:'p', :'e3'), 'NINGUNA', 'con permanencia vigente no está pendiente');
select is(pg_temp.categoria(:'p', :'e4'), 'PERMANENCIA_VENCIDA', 'pasada la hora límite, permanencia vencida (N-66)');
select is(pg_temp.fila(:'p', :'e4') -> 'permanencia' ->> 'responsable', 'Prof. Vega', '…con su responsable');
select is(pg_temp.categoria(:'p', :'e5'), 'NINGUNA', 'quien salió no está pendiente');
select is(pg_temp.categoria(:'p', :'e6'), 'NINGUNA', 'quien no ingresó no está pendiente');
select is((:'p'::jsonb) -> 'conteos', '{"SIN_SALIDA": 1, "TEMPORAL_SIN_RETORNO": 1, "PERMANENCIA_VENCIDA": 1, "AUTOMATICA_SIN_CONFIRMAR": 0}'::jsonb,
  'los conteos por categoría');

-- Alcance --------------------------------------------------------------------------------------------------
select is(pg_temp.categoria(api.pendientes_salida(pg_temp.hoy()), :'e7'), 'SIN_SALIDA', 'toda la secundaria incluye otras aulas');
select is(pg_temp.categoria(api.pendientes_salida(pg_temp.hoy(), null, 1), :'e7'), 'NINGUNA', 'el filtro por grado deja fuera a 2.º');
select is(pg_temp.categoria(api.pendientes_salida(pg_temp.hoy(), null, 2), :'e7'), 'SIN_SALIDA', '…y lo incluye al pedir 2.º');

-- Hoy antes del fin de la salida: estar dentro es normal (N-69) ------------------------------------------------
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '00:01', time '23:58', time '23:59', 'Prueba: aún no termina la salida');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(pg_temp.categoria(api.pendientes_salida(pg_temp.hoy(), :'a1a'), :'e1'), 'NINGUNA',
  'hoy, antes del fin de la salida, quien está dentro no está pendiente');

-- Un día pasado: todo el que no terminó con una salida --------------------------------------------------------------
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e6', pg_temp.hoy() - 1, 'PUNTUAL', time '07:30');
select is(pg_temp.categoria(api.pendientes_salida(pg_temp.hoy() - 1, :'a1a'), :'e6'), 'SIN_SALIDA',
  'en una fecha pasada, quien ingresó y no salió está pendiente');

-- Permisos ---------------------------------------------------------------------------------------------------------
select throws_ok($$ select api.pendientes_salida(pg_temp.hoy() + 1) $$, 'PT422', 'No se consultan fechas futuras.', 'no hay pendientes futuros');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok($$ select api.pendientes_salida(pg_temp.hoy()) $$, 'PT403', null, 'el docente no consulta pendientes');
select ok(not has_function_privilege('anon', 'api.pendientes_salida(date, uuid, integer)', 'EXECUTE'), 'anon tampoco');

select * from finish();
rollback;
