-- Cierre diario, relación diaria, avisos y N-16 (RF-ASI-08 a RF-ASI-12; E-14).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(27);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.codigo(p uuid) returns text language sql security definer set search_path = '' as $$ select codigo from app.estudiante where id = p; $$;
create function pg_temp.hora() returns time language sql security definer set search_path = '' as $$ select app.hora_escolar(); $$;
create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.estado(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select coalesce((select origen || '/' || clasificacion_final from app.estado_diario where estudiante_id = p and fecha = f), 'SIN_ESTADO'); $$;
create function pg_temp.horario(p_entrada time, p_tol int) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
  values (time '00:00', p_entrada, p_tol, time '23:58', time '23:58', time '23:59', 'Prueba');
end; $$;
create function pg_temp.registros(a uuid, d date, h date) returns boolean language sql security definer set search_path = '' as $$
  select app.aula_tiene_registros_entre(a, d, h); $$;
create function pg_temp.aulas(j jsonb) returns text language sql as $$
  select string_agg((e ->> 'aula') || ':' || (e ->> 'estado'), ' ' order by e ->> 'aula') from jsonb_array_elements(j -> 'aulas') e; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'doc', :'a1a', 'CURSO');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Soto', 'Mía', '2012-07-01', 'DNI', '70000003', :'a1b', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'AULA', null, :'a2a', 'NO_LECTIVO', null, 'Prueba 2.º A sin clases');
-- Un día pasado lectivo (el último lunes anterior a hoy).
select (pg_temp.hoy() - ((extract(isodow from pg_temp.hoy())::int + 6) % 7) - case when extract(isodow from pg_temp.hoy()) = 1 then 7 else 0 end)::date as lunes \gset

-- Antes de la hora (E-14): entrada ahora + 1 min, tolerancia 0 ---------------------------------------------
select pg_temp.horario((pg_temp.hora() + interval '1 minute')::time, 0) \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(pg_temp.aulas(api.cierre_diario_vista_previa('AULA', pg_temp.hoy(), :'a1a')), '1.º A:ANTES_DE_HORA',
  'hoy, antes de entrada + tolerancia, el aula no se puede cerrar');
select is(pg_temp.aulas(api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', pg_temp.hoy(), :'a1a')), '1.º A:ANTES_DE_HORA',
  'ejecutar antes de hora no cierra nada');
select throws_ok(format($$ select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', pg_temp.hoy() + 1, %L) $$, :'a1a'), 'PT422',
  'No se cierran días futuros.', 'nunca se cierra un día futuro');
select is(jsonb_array_length(api.cierres_pendientes() -> 'aulas'), 0, 'antes del límite QR no hay avisos de cierre pendiente');

-- Después de la hora: entrada hace 2 min, tolerancia 1 (el instante exacto ya pasó) -------------------------
select pg_temp.actuar_como_postgres();
update app.horario_version set entrada = (pg_temp.hora() - interval '2 minutes')::time, tolerancia_minutos = 1, limite_qr = (pg_temp.hora() - interval '30 seconds')::time;
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', null, 'PUNTUAL');
select is((select string_agg(e ->> 'aula', ' ' order by e ->> 'aula') from jsonb_array_elements(api.cierres_pendientes() -> 'aulas') e), '1.º A 1.º B',
  'terminada la ventana de ingreso, las aulas lectivas sin cierre aparecen como pendientes (2.º A no es lectiva)') ;
select is(jsonb_array_length(api.cierres_pendientes() -> 'aulas'), 2, 'dos aulas pendientes de cierre');
select api.cierre_diario_vista_previa('SECUNDARIA', pg_temp.hoy()) as vp \gset
select is(pg_temp.aulas(:'vp'::jsonb), '1.º A:LISTA 1.º B:LISTA 2.º A:NO_LECTIVO', 'la vista previa evalúa cada aula');
select is((select e ->> 'sin_ingreso' from jsonb_array_elements((:'vp'::jsonb) -> 'aulas') e where e ->> 'aula' = '1.º A'), '1',
  'la vista previa cuenta a quienes no tienen ingreso (el mismo conjunto que se cerrará)');

-- Relación antes del cierre --------------------------------------------------------------------------------------
select api.relacion_diaria(pg_temp.hoy(), :'a1a') as rel \gset
select is((select string_agg((f ->> 'codigo') || '=' || (f ->> 'estado'), ' ' order by f ->> 'apellidos') from jsonb_array_elements((:'rel'::jsonb) -> 'filas') f),
  pg_temp.codigo(:'e1') || '=PUNTUAL ' || pg_temp.codigo(:'e2') || '=SIN_INGRESO',
  'antes del cierre, quien no ingresó aparece «sin ingreso registrado»') ;
select ok(((:'rel'::jsonb) -> 'filas' -> 0) ? 'documento' and ((:'rel'::jsonb) -> 'filas' -> 0 -> 'documento') is not null,
  'el auxiliar ve el documento en la relación (N-07)');

-- Cierre --------------------------------------------------------------------------------------------------------
select api.cierre_diario_ejecutar('bbbbbbbb-0000-0000-0000-000000000701', 'SECUNDARIA', pg_temp.hoy()) as c1 \gset
select is(pg_temp.aulas(:'c1'::jsonb), '1.º A:CERRADA 1.º B:CERRADA 2.º A:NO_LECTIVO', 'el cierre de la secundaria procesa aula por aula');
select is(pg_temp.estado(:'e2', pg_temp.hoy()), 'CIERRE/FALTA', 'quien no ingresó recibe F derivada del cierre');
select is(pg_temp.estado(:'e1', pg_temp.hoy()), 'MANUAL/PUNTUAL', 'quien ingresó conserva su clasificación');
select is(api.cierre_diario_ejecutar('bbbbbbbb-0000-0000-0000-000000000701', 'SECUNDARIA', pg_temp.hoy()), :'c1'::jsonb,
  'el reintento del cierre devuelve el mismo resultado');
select is(pg_temp.aulas(api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', pg_temp.hoy(), :'a1a')), '1.º A:YA_CERRADA',
  'cerrar de nuevo no duplica ni altera (§7.7)');
select is(jsonb_array_length(api.cierres_pendientes() -> 'aulas'), 0, 'tras el cierre no quedan avisos');
select pg_temp.actuar_como_postgres();
select is((select faltas || '/' || presentes from app.cierre_diario where aula_id = :'a1a'), '1/1', 'el cierre guarda sus conteos');
select is((select count(*)::int from app.auditoria where accion = 'cierre_diario.ejecutar'), 2, 'cada aula cerrada queda auditada');

-- Ingreso posterior al cierre (RF-ASI-10): reemplaza la F ----------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e2', null, 'TARDANZA', time '08:10', 'CARGA_CONTINGENCIA');
select is(pg_temp.estado(:'e2', pg_temp.hoy()), 'MANUAL/TARDANZA', 'un ingreso posterior al cierre reemplaza la F del cierre');
select is((select f ->> 'estado' from jsonb_array_elements(api.relacion_diaria(pg_temp.hoy(), :'a1a') -> 'filas') f where f ->> 'estudiante_id' = :'e2'),
  'TARDANZA', 'la relación diaria lee la misma fuente');

-- Relación por grado y para el docente -----------------------------------------------------------------------------
select is(jsonb_array_length(api.relacion_diaria(pg_temp.hoy(), null, 1) -> 'filas'), 3, 'la relación por grado incluye todas sus aulas');
select pg_temp.actuar_como(:'doc', :'s_doc');
select api.relacion_diaria(pg_temp.hoy()) as rel_doc \gset
select is(jsonb_array_length((:'rel_doc'::jsonb) -> 'filas'), 2, 'el docente solo ve sus aulas asignadas');
select ok(not (((:'rel_doc'::jsonb) -> 'filas' -> 0) ? 'documento') or ((:'rel_doc'::jsonb) -> 'filas' -> 0 -> 'documento') = 'null'::jsonb,
  'el docente no ve documentos');
select throws_ok($$ select api.relacion_diaria(pg_temp.hoy() - 1) $$, 'PT403', 'El docente solo consulta la asistencia de hoy.',
  'el docente no consulta otros días');
select throws_ok($$ select api.cierre_diario_vista_previa('SECUNDARIA', pg_temp.hoy()) $$, 'PT403', null, 'el docente no cierra');

-- Día pasado: siempre se puede cerrar; N-16 ---------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(pg_temp.aulas(api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', :'lunes', :'a1b')), '1.º B:CERRADA', 'un día pasado del mes abierto se cierra a cualquier hora');
select ok(pg_temp.registros(:'a1b', :'lunes', :'lunes') and not pg_temp.registros(:'a2a', :'inicio', pg_temp.hoy()),
  'aula_tiene_registros_entre ve los cierres y hechos (N-16)');

select * from finish();
rollback;
