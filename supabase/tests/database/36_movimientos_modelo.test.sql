-- Movimientos: autorizaciones, coherencia de los hechos y permanencia
-- (§7.10, §10, RF-SAL-01 a RF-SAL-05, N-48, N-52).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(27);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select pg_temp.actuar_como_postgres();

-- Inserta un hecho directamente (como lo harían las RPC) y devuelve su id.
create function pg_temp.hecho(p_est uuid, p_tipo text, p_rel uuid default null, p_aut uuid default null,
                              p_fecha date default null, p_retraso integer default null)
returns uuid language sql as $$
  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, clasificacion, motivo, operation_id,
    asignacion_id, aula_id, relacionado_id, autorizacion_id, minutos_retraso)
  select p_est, coalesce(p_fecha, pg_temp.hoy()), p_tipo, 'MANUAL', case when p_tipo = 'INGRESO' then 'PUNTUAL' end,
         'Prueba', gen_random_uuid(), s.id, s.aula_id, p_rel, p_aut, p_retraso
    from app.asignacion_estudiante s where s.estudiante_id = p_est
  returning id;
$$;
create function pg_temp.autorizacion(p_tipo text) returns uuid language sql as $$
  insert into app.autorizacion_movimiento (tipo, fecha, motivo, autoriza, hora_prevista_retorno, registrada_por)
  values (p_tipo, pg_temp.hoy(), 'Cita médica', 'Subdirectora', case when p_tipo = 'SALIDA_TEMPORAL' then time '11:00' end,
          gen_random_uuid())
  returning id;
$$;

-- Estructura y privilegios ------------------------------------------------------------------------------
select has_table('app', 'autorizacion_movimiento', 'existe la tabla de autorizaciones');
select has_table('app', 'autorizacion_movimiento_estudiante', 'existe la tabla de estudiantes de una autorización');
select has_column('app', 'hecho_asistencia', 'autorizacion_id', 'el hecho guarda su autorización');
select has_column('app', 'hecho_asistencia', 'minutos_retraso', 'el retorno guarda sus minutos de retraso (N-52)');
select ok(not has_table_privilege('authenticated', 'app.autorizacion_movimiento', 'SELECT'),
  'authenticated no lee las autorizaciones directamente');
select ok(not has_function_privilege('authenticated', 'app.permanencia(uuid, date)', 'EXECUTE'),
  'la permanencia es interna');
select throws_ok($$ insert into app.autorizacion_movimiento (tipo, fecha, motivo, autoriza, registrada_por)
                    values ('SALIDA_TEMPORAL', current_date, 'x', 'Subdirectora', gen_random_uuid()) $$,
  '23514', null, 'una salida temporal exige la hora prevista de retorno');
select throws_ok($$ insert into app.autorizacion_movimiento (tipo, fecha, motivo, autoriza, hora_prevista_retorno, registrada_por)
                    values ('SALIDA_ANTICIPADA', current_date, 'x', 'Subdirectora', '11:00', gen_random_uuid()) $$,
  '23514', null, 'solo la salida temporal lleva hora prevista');

-- Permanencia (§7.10) ------------------------------------------------------------------------------------
select is(app.permanencia(:'e1', pg_temp.hoy()), 'SIN_INGRESO', 'sin hechos: sin ingreso');
select pg_temp.hecho(:'e1', 'INGRESO') as ing \gset
select is(app.permanencia(:'e1', pg_temp.hoy()), 'DENTRO', 'con ingreso: dentro');
select throws_ok(format($$ select pg_temp.hecho(%L, 'SALIDA_TEMPORAL', %L) $$, :'e1', :'ing'), '23514', null,
  'una salida temporal exige autorización');
select pg_temp.hecho(:'e1', 'SALIDA_TEMPORAL', :'ing', pg_temp.autorizacion('SALIDA_TEMPORAL')) as tmp \gset
select is(app.permanencia(:'e1', pg_temp.hoy()), 'FUERA_TEMPORAL', 'salida temporal: fuera');
select throws_ok(format($$ select pg_temp.hecho(%L, 'RETORNO') $$, :'e1'), '23514', null,
  'un retorno sin salida relacionada se rechaza');
select throws_ok(format($$ select pg_temp.hecho(%L, 'RETORNO', %L) $$, :'e1', :'ing'), '23514', null,
  'un retorno solo se liga a una salida temporal');
select throws_ok(format($$ select pg_temp.hecho(%L, 'SALIDA_REGULAR', %L, null, null, 5) $$, :'e1', :'ing'), '23514', null,
  'solo un retorno lleva minutos de retraso');
select pg_temp.hecho(:'e1', 'INGRESO', null, null, pg_temp.hoy() - 1) as ing_ayer \gset
select throws_ok(format($$ select pg_temp.hecho(%L, 'SALIDA_REGULAR', %L) $$, :'e1', :'ing_ayer'), '23514', null,
  'el hecho relacionado debe ser del mismo día');
select is(app.permanencia(:'e1', pg_temp.hoy() - 1), 'DENTRO',
  'cada fecha tiene su permanencia: la salida temporal de hoy no afecta otro día (RF-SAL-04)');
select pg_temp.hecho(:'e1', 'RETORNO', :'tmp', null, null, 12) as ret \gset
select is(app.permanencia(:'e1', pg_temp.hoy()), 'DENTRO', 'retorno vinculado: dentro otra vez');
select pg_temp.hecho(:'e1', 'SALIDA_ANTICIPADA', :'ing', pg_temp.autorizacion('SALIDA_ANTICIPADA')) as ant \gset
select is(app.permanencia(:'e1', pg_temp.hoy()), 'SALIDA_DEFINITIVA', 'salida anticipada: definitiva');
select throws_ok(format($$ select pg_temp.hecho(%L, 'REINGRESO', %L) $$, :'e1', :'ant'), '23514', null,
  'un reingreso exige autorización');
select pg_temp.hecho(:'e1', 'REINGRESO', :'ant', pg_temp.autorizacion('REINGRESO')) as rei \gset
select is(app.permanencia(:'e1', pg_temp.hoy()), 'DENTRO', 'reingreso excepcional: dentro (RF-SAL-05)');
update app.hecho_asistencia set anulado_en = clock_timestamp(), motivo_anulacion = 'Prueba' where id = :'rei';
select is(app.permanencia(:'e1', pg_temp.hoy()), 'SALIDA_DEFINITIVA', 'anular el último hecho vuelve al estado anterior');

-- Presencia regularizada sin hecho -------------------------------------------------------------------------
insert into app.regularizacion (estudiante_id, fecha, clasificacion, resultado_base, motivo, fundamento, actor_id)
values (:'e2', pg_temp.hoy(), 'PUNTUAL', 'PUNTUAL', 'Prueba', 'Prueba', gen_random_uuid());
select is(app.permanencia(:'e2', pg_temp.hoy()), 'DENTRO', 'una presencia regularizada cuenta como dentro');

-- Resumen del hecho -------------------------------------------------------------------------------------------
select is(app.resumen_hecho(:'tmp') -> 'autorizacion' ->> 'hora_prevista_retorno', '11:00:00',
  'el resumen incluye la hora prevista de la autorización');
select is(app.resumen_hecho(:'ret') ->> 'relacionado_id', :'tmp', 'el resumen del retorno indica su salida');
select is((app.resumen_hecho(:'ret') ->> 'minutos_retraso')::int, 12, 'el resumen del retorno indica el retraso');
select is(app.resumen_hecho(:'ing') -> 'autorizacion', 'null'::jsonb, 'un ingreso no tiene autorización');

select * from finish();
rollback;
