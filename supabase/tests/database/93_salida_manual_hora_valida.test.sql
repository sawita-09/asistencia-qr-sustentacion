-- Salida manual con una hora futura o anterior al ingreso (hallazgo 33 de la revisión del
-- 11/12-12-2026). El horario de prueba abre la salida a las 00:02, así que cualquier hora ya
-- pasada de hoy cae en la ventana. Requiere que en Lima sean entre las 00:10 y las 23:20.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(11);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.registrar(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;
create function pg_temp.salidas(p uuid) returns int language sql security definer set search_path = '' as $$
  select count(*)::int from app.hecho_asistencia where estudiante_id = p and tipo like 'SALIDA%'; $$;

select app.fecha_escolar() as hoy \gset
select app.hora_escolar() as ahora \gset
-- 30 minutos después de ahora: la salida que todavía no llega.
select (:'ahora'::time + interval '30 minutes')::time as futura \gset
-- 3 minutos después: dentro del margen de 5 minutos.
select (:'ahora'::time + interval '3 minutes')::time as margen \gset
-- Ingreso de hoy a las 00:05 (en papel); la salida «antes» es a las 00:04.

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from :'hoy'::date)::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 1), make_date(:y, 12, 31)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
-- Hoy hay clases aunque sea sábado o domingo.
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', :'hoy', 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '00:01', time '00:02', time '23:59', 'Prueba de la salida manual');

select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.registrar('Quispe', '70930001', :'a1a', make_date(:y, 1, 1)) as e1 \gset
select pg_temp.registrar('Rojas', '70930002', :'a1a', make_date(:y, 1, 1)) as e2 \gset
select pg_temp.registrar('Soto', '70930003', :'a1a', make_date(:y, 1, 1)) as e3 \gset
select pg_temp.registrar('Torres', '70930004', :'a1a', make_date(:y, 1, 1)) as e4 \gset
select api.asistencia_ingreso_manual(gen_random_uuid(), e, null, 'TARDANZA', time '00:05')
  from unnest(array[:'e1', :'e2', :'e3', :'e4']::uuid[]) e;

-- Hora futura ------------------------------------------------------------------------------------------
select throws_like(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, null, %L, null) $$, :'e1', :'futura'),
  '%(' || to_char(:'futura'::time, 'HH24:MI') || ') todavía no llega: ahora son las%',
  'una salida de hoy con una hora que todavía no llega se rechaza');
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, %L, %L, null) $$, :'e1', :'hoy', :'futura'),
  'PT422', null, '…también con la fecha de hoy escrita (422)');
select is(pg_temp.salidas(:'e1'), 0, 'y no se guarda nada');
select is(api.asistencia_salida_manual(gen_random_uuid(), :'e2', null, :'margen', null) -> 'hecho' ->> 'tipo', 'SALIDA_REGULAR',
  'con hasta 5 minutos de adelanto (relojes que no coinciden) se acepta');

-- Hora anterior al ingreso -----------------------------------------------------------------------------
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, null, '00:04', null) $$, :'e3'),
  'PT422', 'La hora de salida (00:04) es anterior a la hora en que llegó ese día (00:05). Revisa la hora.',
  'una salida anterior a la hora en que llegó se rechaza');
select is(api.asistencia_salida_manual(gen_random_uuid(), :'e3', null, '00:05', null) -> 'hecho' ->> 'hora_observada', '00:05:00',
  'a la misma hora del ingreso sí se acepta');
select is(api.asistencia_salida_manual('eeeeeeee-0000-0000-0000-000000000933', :'e4', null, '00:20', null) -> 'hecho' ->> 'tipo',
  'SALIDA_REGULAR', 'una hora pasada y posterior al ingreso sigue como antes');
select is(api.asistencia_salida_manual('eeeeeeee-0000-0000-0000-000000000933', :'e4', null, '00:20', null) -> 'hecho' ->> 'hora_observada',
  '00:20:00', 'el reintento devuelve la misma salida');
select is(pg_temp.salidas(:'e4'), 1, '…sin duplicarla');

-- Sin hora (= ahora) sigue funcionando; un error de hora no queda auditado --------------------------------
select is(api.asistencia_salida_manual(gen_random_uuid(), :'e1', null, null, 'Sin hora anotada') -> 'hecho' ->> 'tipo', 'SALIDA_MANUAL',
  'sin hora no hay nada que revisar: sigue como antes (manual, con motivo)');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion = 'asistencia.salida'
                 and entidad_id in (select id::text from app.hecho_asistencia where estudiante_id = :'e3')), 1,
  'solo la salida aceptada queda auditada');

select * from finish();
rollback;
