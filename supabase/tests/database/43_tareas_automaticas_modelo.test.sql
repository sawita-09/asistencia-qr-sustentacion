-- Tareas automáticas: configuración, estado y coherencia de la salida automática
-- (RF-ORG-09, N-72, N-73, N-80).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(18);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio');
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '07:00', time '07:30', 0, time '08:00', time '14:00', time '14:30', 'Prueba');

-- Configuración por defecto (N-80) --------------------------------------------------------------------------
select is((select count(*)::int from app.tarea_configuracion where not activa), 2, 'ambas tareas nacen desactivadas');
select is((select minutos from app.tarea_configuracion where tarea = 'CIERRE_DIARIO'), 15, 'cierre: 15 minutos después del límite QR (N-72)');
select is((select minutos from app.tarea_configuracion where tarea = 'SALIDA_AUTOMATICA'), 30, 'salida: 30 minutos después del fin de la salida (N-73)');

-- Permisos y validaciones ------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok($$ select api.tareas_automaticas_estado() $$, 'PT403', null, 'el docente no ve las tareas');
select throws_ok($$ select api.tarea_configurar(gen_random_uuid(), 'CIERRE_DIARIO', true, 15, 'Prueba') $$, 'PT403', null, 'ni las configura');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.tarea_configurar(gen_random_uuid(), 'CIERRE_DIARIO', true, 15, '') $$, 'PT422',
  'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'configurar exige motivo');
select throws_ok($$ select api.tarea_configurar(gen_random_uuid(), 'CIERRE_DIARIO', true, 300, 'Prueba') $$, 'PT422',
  'Indica si la tarea está activa y los minutos (de 0 a 240).', 'los minutos van de 0 a 240');
select throws_ok($$ select api.tarea_configurar(gen_random_uuid(), 'OTRA', true, 10, 'Prueba') $$, 'PT404',
  'La tarea no existe.', 'solo existen las dos tareas');

-- Activar y ver el estado ------------------------------------------------------------------------------------
select is(api.tarea_configurar(gen_random_uuid(), 'CIERRE_DIARIO', true, 20, 'Se activa para el piloto') ->> 'activa', 'true',
  'el auxiliar activa el cierre automático (§5)');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion = 'tarea.configurar'), 1, 'el cambio queda auditado');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.tareas_automaticas_estado() as e \gset
select is((select t ->> 'minutos' from jsonb_array_elements((:'e'::jsonb) -> 'tareas') t where t ->> 'tarea' = 'CIERRE_DIARIO'), '20',
  'el estado muestra la configuración');
select is((:'e'::jsonb) -> 'hoy' -> 0 ->> 'cierre_previsto', '08:20:00', 'cierre previsto = límite QR + minutos, del horario efectivo');
select is((:'e'::jsonb) -> 'hoy' -> 0 ->> 'salida_prevista', '15:00:00', 'salida prevista = fin de la salida + minutos');

-- Hora local y coherencia de la salida automática ------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select is(app.hora_escolar(app.instante_escolar(pg_temp.hoy(), '08:20')), '08:20:00'::time, 'el instante escolar respeta la zona horaria');
select is(app.hora_mas_minutos('23:58', 15), '23:59:59'::time, 'pasar de medianoche no da la vuelta a la madrugada');
select is(app.hora_mas_minutos('14:30', 30), '15:00:00'::time, '…y sin pasar, suma normalmente');
select throws_ok(format($$ insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, hora_programada, operation_id, asignacion_id, aula_id)
  select s.estudiante_id, pg_temp.hoy(), 'SALIDA_AUTOMATICA', 'SISTEMA', '15:00', '15:00', gen_random_uuid(), s.id, s.aula_id
    from app.asignacion_estudiante s where s.aula_id = %L $$, :'a1a'), '23514', null,
  'una salida automática nunca lleva hora observada (invariantes 5 y 6)');
select throws_ok(format($$ insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_programada, operation_id, asignacion_id, aula_id)
  select s.estudiante_id, pg_temp.hoy(), 'SALIDA_REGULAR', 'MANUAL', '15:00', gen_random_uuid(), s.id, s.aula_id
    from app.asignacion_estudiante s where s.aula_id = %L $$, :'a1a'), '23514', null,
  'solo la salida automática lleva hora programada');

select * from finish();
rollback;
