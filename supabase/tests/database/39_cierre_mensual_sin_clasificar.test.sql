-- Cierre mensual con casillas sin clasificar (N-61): un estudiante incorporado
-- con fecha de días ya cerrados queda «sin ingreso» y el mes no se cierra hasta
-- regularizarlo. Usa el mes anterior al actual como «mes terminado».
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(11);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.registrar(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;
create function pg_temp.lectivo(p_mes date, n int) returns date language sql as $$
  select d::date from generate_series(p_mes, (p_mes + interval '1 month - 1 day')::date, interval '1 day') d
   where extract(isodow from d) <= 5 order by d offset n - 1 limit 1; $$;
create function pg_temp.cerrar_dias(p_aula uuid, p_mes date) returns void language plpgsql as $$
declare d date;
begin
  for d in select g::date from generate_series(p_mes, (p_mes + interval '1 month - 1 day')::date, interval '1 day') g
            where extract(isodow from g) <= 5 loop
    perform api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', d, p_aula);
  end loop;
end; $$;
create function pg_temp.vp(p_mes date, p_aula uuid) returns jsonb language sql as $$
  select api.cierre_mensual_vista_previa(p_mes, 'AULA', p_aula) -> 'aulas' -> 0; $$;
create function pg_temp.dias_desde(p_desde date) returns int language sql as $$
  select count(*)::int from generate_series(p_desde, (date_trunc('month', p_desde) + interval '1 month - 1 day')::date, interval '1 day') d
   where extract(isodow from d) <= 5; $$;

select (date_trunc('month', pg_temp.hoy()) - interval '1 month')::date as mes \gset
select pg_temp.lectivo(:'mes', 5) as d5 \gset

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');

-- e1 está desde el inicio del mes; se cierran todos los días.
select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.registrar('Benites', '77000001', :'a1a', :'mes') as e1 \gset
select pg_temp.cerrar_dias(:'a1a', :'mes');
select is(pg_temp.vp(:'mes', :'a1a') ->> 'estado', 'LISTO', 'con todos clasificados, el mes está listo');

-- e2 se incorpora después, con fecha de días ya cerrados (N-61).
select pg_temp.registrar('Zapata', '77000002', :'a1a', :'d5') as e2 \gset
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.estado_diario where estudiante_id = :'e2'), 0,
  'el incorporado en días ya cerrados queda «sin ingreso»: no se le pone falta automática (N-61)');
select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.vp(:'mes', :'a1a') as vp \gset
select is((:'vp'::jsonb) ->> 'estado', 'SIN_CLASIFICAR', 'con casillas sin clasificar en días cerrados, el mes no está listo');
select is(jsonb_array_length((:'vp'::jsonb) -> 'sin_clasificar'), pg_temp.dias_desde(:'d5'),
  'la vista previa lista cada día cerrado sin clasificar');
select is((:'vp'::jsonb) -> 'sin_clasificar' -> 0 ->> 'fecha', :'d5', '…desde su fecha de incorporación');
select is((select count(*)::int from jsonb_array_elements((:'vp'::jsonb) -> 'sin_clasificar') x where x ->> 'estudiante_id' = :'e2'),
  pg_temp.dias_desde(:'d5'), '…y todos son del estudiante incorporado (no del que ya estaba)');
select is(api.cierre_mensual_ejecutar(gen_random_uuid(), :'mes', 'AULA', :'a1a') -> 'aulas' -> 0 ->> 'estado', 'SIN_CLASIFICAR',
  'cerrar el mes se rechaza para esa aula');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.cierre_mensual where aula_id = :'a1a'), 0, 'no se congela ninguna versión');

-- Se regularizan sus días (aquí, como faltas) y el mes ya se puede cerrar.
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_regularizar(gen_random_uuid(), :'e2', (x ->> 'fecha')::date, 'FALTA', 'Incorporado tarde', 'Lista de clase')
  from jsonb_array_elements((:'vp'::jsonb) -> 'sin_clasificar') x;
select is(pg_temp.vp(:'mes', :'a1a') ->> 'estado', 'LISTO', 'regularizados sus días, el mes está listo');
select is(api.cierre_mensual_ejecutar(gen_random_uuid(), :'mes', 'AULA', :'a1a') -> 'aulas' -> 0 ->> 'estado', 'CERRADO',
  'y se cierra');
select pg_temp.actuar_como_postgres();
select is((select celdas -> (extract(day from :'d5'::date)::int - 1) ->> 's'
             from app.cierre_mensual_fila f join app.cierre_mensual c on c.id = f.cierre_id
            where c.aula_id = :'a1a' and f.estudiante_id = :'e2'), 'F',
  'el reporte definitivo muestra la falta regularizada, no un blanco');

select * from finish();
rollback;
