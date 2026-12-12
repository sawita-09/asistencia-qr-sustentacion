-- Limpieza autorizada de años cerrados (RF-DAT-01, §11.4, N-191) y aviso del límite (N-192).
-- El año de prueba va del primer día del mes anterior hasta ayer (como la prueba 29); se le
-- agregan dos años cerrados posteriores para que sea elegible según N-09.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(63);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('admin2@prueba.local', array['ADMIN']) as admin2 \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.cerrar_dias(p_aula uuid, p_desde date, p_hasta date) returns void language plpgsql as $$
declare d date;
begin
  for d in select g::date from generate_series(p_desde, p_hasta, interval '1 day') g where extract(isodow from g) <= 5 loop
    perform api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', d, p_aula);
  end loop;
end; $$;
create function pg_temp.cerrar_mes(p_mes date, p_aula uuid) returns text language sql as $$
  select api.cierre_mensual_ejecutar(gen_random_uuid(), p_mes, 'AULA', p_aula) -> 'aulas' -> 0 ->> 'estado'; $$;
create function pg_temp.n(p_sql text) returns int language plpgsql security definer set search_path = '' as $$
declare r int; begin execute p_sql into r; return r; end; $$;

select (date_trunc('month', pg_temp.hoy() - 1) - interval '1 month')::date as mes1 \gset
select date_trunc('month', pg_temp.hoy() - 1)::date as mes2 \gset
select (pg_temp.hoy() - 1) as fin \gset
select (select d::date from generate_series(:'mes1'::date, :'mes1'::date + 6, interval '1 day') d where extract(isodow from d) <= 5 limit 1) as d1 \gset
select (select d::date from generate_series(:'mes1'::date + 7, :'mes1'::date + 13, interval '1 day') d where extract(isodow from d) <= 5 limit 1) as d2 \gset

-- Un año con un aula, dos estudiantes, días cerrados, una justificación, una suspensión y
-- movimientos; después, sus dos meses y el año cerrados.
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from :'mes1'::date)::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, :'mes1', :'fin') ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');

select pg_temp.actuar_como(:'aux', :'s_aux');
select (api.estudiante_registrar(gen_random_uuid(), 'Aguilar', 'Prueba', '2012-05-01', 'DNI', '77000001', :'a1a', :'mes1')
        -> 'estudiante' ->> 'id') as e1 \gset
select (api.estudiante_registrar(gen_random_uuid(), 'Benites', 'Prueba', '2012-06-01', 'DNI', '77000002', :'a1a', :'mes1')
        -> 'estudiante' ->> 'id') as e2 \gset
-- Una excepción de horario para el día del ingreso: el ingreso y su día quedan apuntando a ella.
select api.horario_excepcion_crear(gen_random_uuid(), :'anio', :'d1', 'INSTITUCION', null, null,
  '00:00', '00:00', 0, '23:58', '23:58', '23:59', 'Jornada especial') ->> 'id' as exc \gset
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', :'d1', 'PUNTUAL');
select pg_temp.cerrar_dias(:'a1a', :'mes1', :'fin');
-- Datos que tiene cualquier año real y que hacían fallar la limpieza (revisión del 12-12-2026):
-- una regularización (el estado del día apunta a ella), una salida con su autorización (el
-- hecho apunta a la autorización) y una incidencia con historial (protegido por un disparador).
select api.asistencia_regularizar(gen_random_uuid(), :'e1', :'d2', 'PUNTUAL', 'Sí asistió', 'Parte del aula') is not null;
select api.justificacion_registrar(gen_random_uuid(), :'e2', array[:'d1'::date], 'FALTA', 'Oficio 001') -> 'justificacion' ->> 'id' as j1 \gset
select api.suspension_registrar(gen_random_uuid(), :'e2', :'d2', :'d2', 'Acta 7', 'Prueba de suspensión') -> 'suspension' ->> 'id' as s1 \gset
select pg_temp.actuar_como_postgres();
insert into app.autorizacion_movimiento (id, tipo, fecha, motivo, autoriza, registrada_por)
values ('cccccccc-0000-0000-0000-000000000001', 'SALIDA_ANTICIPADA', :'d1', 'Cita médica', 'Madre', :'aux');
insert into app.autorizacion_movimiento_estudiante (autorizacion_id, estudiante_id)
values ('cccccccc-0000-0000-0000-000000000001', :'e1');
insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, actor_id, operation_id, asignacion_id, aula_id, autorizacion_id)
select s.estudiante_id, :'d1', 'SALIDA_ANTICIPADA', 'MANUAL', :'aux', gen_random_uuid(), s.id, s.aula_id,
       'cccccccc-0000-0000-0000-000000000001'
  from app.asignacion_estudiante s where s.estudiante_id = :'e1';
insert into app.incidencia (id, aula_id, autor_id, curso, fecha, hora, observacion)
values ('bbbbbbbb-0000-0000-0000-000000000001', :'a1a', :'aux', 'Matemática', :'d1', '09:00', 'Prueba de incidencia');
insert into app.incidencia_evento (incidencia_id, tipo, actor_id) values ('bbbbbbbb-0000-0000-0000-000000000001', 'CREADA', :'aux');
insert into app.incidencia_estudiante (incidencia_id, estudiante_id) values ('bbbbbbbb-0000-0000-0000-000000000001', :'e1');
insert into app.caso_revision (tipo, estado, estudiante_id, aula_id, desde, hasta, referencias)
values ('CONFLICTO_CIERRE', 'ABIERTO', :'e1', :'a1a', :'d1', :'d1', '{}');
select pg_temp.actuar_como(:'aux', :'s_aux');
-- Una excepción de horario ya usada no se elimina: error de negocio, no un fallo (antes, 502).
select throws_ok(format($$ select api.horario_excepcion_eliminar(gen_random_uuid(), %L, 'Ya no aplica') $$, :'exc'), 'PT409',
  'Este horario especial ya se usó para registrar asistencia y no se puede eliminar.', 'una excepción de horario ya usada no se elimina');
select is(pg_temp.cerrar_mes(:'mes1', :'a1a'), 'CERRADO', 'el primer mes se cierra');
select is(pg_temp.cerrar_mes(:'mes2', :'a1a'), 'CERRADO', 'el segundo mes se cierra');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.anio_cerrar(gen_random_uuid(), :'anio') ->> 'estado', 'CERRADO', 'el año se cierra');

-- Conteos de partida (como postgres).
select pg_temp.actuar_como_postgres();
select cmp_ok(pg_temp.n(format('select count(*) from app.hecho_asistencia where aula_id = %L', :'a1a')), '>', 0, 'hay hechos del año');
select cmp_ok(pg_temp.n(format('select count(*) from app.cierre_mensual_fila f join app.cierre_mensual c on c.id = f.cierre_id where c.aula_id = %L and f.apellidos <> ''''', :'a1a')), '>', 0,
  'las instantáneas tienen nombres antes de limpiar');

select pg_temp.actuar_como_postgres();
select throws_ok($$ delete from app.incidencia_evento where incidencia_id = 'bbbbbbbb-0000-0000-0000-000000000001' $$, 'PT403', null,
  'el historial de una incidencia sigue sin poder borrarse a mano');

-- Permisos ------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.anio_limpieza_vista_previa(%L) $$, :'anio'), 'PT403', null, 'el auxiliar no ve la vista previa');
select throws_ok(format($$ select api.anio_limpiar(gen_random_uuid(), %L, gen_random_uuid(), 'Motivo válido') $$, :'anio'), 'PT403', null, 'el auxiliar no limpia');
select throws_ok(format($$ select api.exportacion_anio_registrar(gen_random_uuid(), %L, repeat('a', 64), 10, '[]') $$, :'anio'), 'PT403', null, 'el auxiliar no registra exportaciones');

-- Elegibilidad (N-09): hacen falta dos años cerrados posteriores ------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.anio_limpieza_vista_previa(:'anio') as vp0 \gset
select is((:'vp0'::jsonb) ->> 'elegible', 'false', 'sin años cerrados posteriores no es elegible');
select is((:'vp0'::jsonb) ->> 'motivo_no_elegible', 'conservacion', 'el motivo es la conservación de los dos últimos años');
select is(((:'vp0'::jsonb) -> 'por_borrar' ->> 'hechos')::int, pg_temp.n(format('select count(*) from app.hecho_asistencia where aula_id = %L', :'a1a')),
  'la vista previa cuenta los hechos por borrar');
select is(((:'vp0'::jsonb) -> 'se_conservan' ->> 'estudiantes')::int, 2, 'la vista previa cuenta los estudiantes que se conservan');
select throws_ok(format($$ select api.anio_limpiar(gen_random_uuid(), %L, gen_random_uuid(), 'Motivo válido') $$, :'anio'), 'PT409',
  'Este año todavía no se puede limpiar: la política de conservación de la institución pide más años cerrados después de él.', 'no se limpia un año no elegible');

select pg_temp.actuar_como_postgres();
insert into app.anio_escolar (id, anio, inicio, fin, estado)
values ('dddddddd-0000-0000-0000-000000000001', :y + 1, make_date(:y + 1, 3, 1), make_date(:y + 1, 12, 15), 'CERRADO');
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.anio_limpieza_vista_previa(:'anio') as vp_uno \gset
select is((:'vp_uno'::jsonb) ->> 'cerrados_posteriores', '1', 'con un cerrado posterior se cuenta uno');
select is((:'vp_uno'::jsonb) ->> 'elegible', 'false', 'con un solo cerrado posterior sigue sin ser elegible (N-09: dos)');
select pg_temp.actuar_como_postgres();
insert into app.anio_escolar (id, anio, inicio, fin, estado)
values ('dddddddd-0000-0000-0000-000000000002', :y + 2, make_date(:y + 2, 3, 1), make_date(:y + 2, 12, 15), 'CERRADO');
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.anio_limpieza_vista_previa(:'anio') as vp1 \gset
select is((:'vp1'::jsonb) ->> 'elegible', 'true', 'con dos años cerrados posteriores es elegible');
select is((:'vp1'::jsonb) ->> 'cerrados_posteriores', '2', 'se informan los cerrados posteriores');
select is(api.anio_limpieza_vista_previa('dddddddd-0000-0000-0000-000000000002') ->> 'motivo_no_elegible', 'conservacion',
  'uno de los dos últimos cerrados no es elegible');

-- Exportación verificada -----------------------------------------------------------------------
select throws_ok(format($$ select api.anio_limpiar(gen_random_uuid(), %L, gen_random_uuid(), 'Motivo válido') $$, :'anio'), 'PT409',
  'Antes de limpiar hay que exportar el año y archivar la exportación.', 'sin exportación no se limpia');
select throws_ok(format($$ select api.exportacion_anio_registrar(gen_random_uuid(), %L, 'corta', 10, '[]') $$, :'anio'), 'PT422', null,
  'la huella debe ser SHA-256 en hexadecimal');
select api.exportacion_anio_registrar('eeeeeeee-0000-0000-0000-000000000001', :'anio', repeat('ab', 32), 12345,
  '[{"archivo": "2026-01-1A.xlsx", "huella": "x"}]') as exp \gset
select is((:'exp'::jsonb) ->> 'huella', repeat('ab', 32), 'la exportación queda registrada con su huella');
select is(api.exportacion_anio_registrar('eeeeeeee-0000-0000-0000-000000000001', :'anio', repeat('ab', 32), 12345,
  '[{"archivo": "2026-01-1A.xlsx", "huella": "x"}]'), :'exp'::jsonb, 'el reintento devuelve la misma exportación');
select (:'exp'::jsonb) ->> 'id' as exp_id \gset
select api.exportacion_anio_registrar(gen_random_uuid(), 'dddddddd-0000-0000-0000-000000000002', repeat('cd', 32), 1, '[]') ->> 'id' as exp_otro \gset
select throws_ok(format($$ select api.anio_limpiar(gen_random_uuid(), %L, %L, 'Motivo válido') $$, :'anio', :'exp_otro'), 'PT409',
  'La exportación indicada no corresponde a este año.', 'la exportación debe ser del mismo año');
select is(jsonb_array_length(api.anio_limpieza_vista_previa(:'anio') -> 'exportaciones'), 1, 'la vista previa lista las exportaciones del año');

-- Limpiar ----------------------------------------------------------------------------------------
select throws_ok(format($$ select api.anio_limpiar(gen_random_uuid(), %L, %L, '') $$, :'anio', :'exp_id'), 'PT422', null, 'la limpieza exige motivo');
select api.anio_limpiar('ffffffff-0000-0000-0000-000000000001', :'anio', :'exp_id', 'Política de conservación ratificada') as lim \gset
select is((:'lim'::jsonb) -> 'anio' ->> 'estado', 'CERRADO', 'el año sigue CERRADO (no hay estado nuevo)');
select isnt((:'lim'::jsonb) -> 'anio' ->> 'limpiado_en', null, 'el año queda marcado como limpiado');
select cmp_ok(((:'lim'::jsonb) -> 'borrado' ->> 'hechos')::int, '>', 0, 'el resultado informa cuántos hechos se borraron');
select is(api.anio_limpiar('ffffffff-0000-0000-0000-000000000001', :'anio', :'exp_id', 'Política de conservación ratificada'), :'lim'::jsonb,
  'el reintento devuelve el mismo resultado sin efectos nuevos');
select throws_ok(format($$ select api.anio_limpiar(gen_random_uuid(), %L, %L, 'Otra vez') $$, :'anio', :'exp_id'), 'PT409',
  'Este año ya fue limpiado.', 'no se limpia dos veces');
select throws_ok(format($$ select api.anio_reabrir(gen_random_uuid(), %L, 'Corrección') $$, :'anio'), 'PT409',
  'Un año limpiado no se puede reabrir.', 'un año limpiado no se reabre');
select isnt((select e ->> 'limpiado_en' from jsonb_array_elements(api.anios_listar()) e where e ->> 'id' = :'anio'), null,
  'la lista de años informa la limpieza (para ocultar «Reabrir»)');

select pg_temp.actuar_como_postgres();
select is(pg_temp.n(format('select count(*) from app.hecho_asistencia where aula_id = %L', :'a1a')), 0, 'sin hechos de asistencia del año');
select is(pg_temp.n(format('select count(*) from app.estado_diario where aula_id = %L', :'a1a')), 0, 'sin estados diarios del año');
select is(pg_temp.n(format('select count(*) from app.cierre_diario where aula_id = %L', :'a1a')), 0, 'sin cierres diarios del año');
select is(pg_temp.n(format('select count(*) from app.justificacion where id = %L', :'j1')), 0, 'sin justificaciones del año');
select is(pg_temp.n(format('select count(*) from app.suspension where id = %L', :'s1')), 0, 'sin suspensiones del año');
select is(pg_temp.n('select count(*) from app.autorizacion_movimiento where id = ''cccccccc-0000-0000-0000-000000000001'''), 0, 'sin movimientos del año');
select is(pg_temp.n(format('select count(*) from app.caso_revision where aula_id = %L', :'a1a')), 0, 'sin casos en revisión del año');
select is(pg_temp.n(format('select count(*) from app.regularizacion where estudiante_id = %L', :'e1')), 0, 'sin regularizaciones del año');
select is(pg_temp.n(format('select count(*) from app.incidencia where aula_id = %L', :'a1a')), 0, 'sin incidencias del año');
select is(pg_temp.n('select count(*) from app.incidencia_evento where incidencia_id = ''bbbbbbbb-0000-0000-0000-000000000001'''), 0,
  'ni su historial (solo la limpieza del año puede borrarlo)');
select is(((:'lim'::jsonb) -> 'borrado' ->> 'incidencias')::int, 1, 'el resultado informa las incidencias borradas');
select is(((:'lim'::jsonb) -> 'borrado' ->> 'regularizaciones')::int, 1, 'y las regularizaciones');
select is(((:'lim'::jsonb) -> 'borrado' ->> 'movimientos')::int, 1, 'y las autorizaciones de movimiento');
select is(pg_temp.n(format('select count(*) from app.horario_excepcion where id = %L', :'exc')), 1, 'el horario especial del año se conserva');
select is(pg_temp.n(format('select count(*) from app.cierre_mensual where aula_id = %L', :'a1a')), 2, 'los cierres mensuales se conservan');
select is(pg_temp.n(format('select count(*) from app.cierre_mensual_fila f join app.cierre_mensual c on c.id = f.cierre_id where c.aula_id = %L and (f.apellidos <> '''' or f.nombres <> '''' or f.documento is not null)', :'a1a')), 0,
  'las filas de las instantáneas quedan seudonimizadas');
select cmp_ok(pg_temp.n(format('select count(*) from app.cierre_mensual_fila f join app.cierre_mensual c on c.id = f.cierre_id where c.aula_id = %L and f.celdas is not null', :'a1a')), '>', 0,
  'las celdas de las instantáneas se conservan');
select is(pg_temp.n(format('select count(*) from app.estudiante where id in (%L, %L)', :'e1', :'e2')), 2, 'los estudiantes se conservan');
select is(pg_temp.n(format('select count(*) from app.asignacion_estudiante where aula_id = %L', :'a1a')), 2, 'las asignaciones se conservan');
select is(pg_temp.n(format('select count(*) from app.resumen_anio_aula_mes where aula_id = %L', :'a1a')), 2, 'queda un resumen agregado por aula y mes');
select is(pg_temp.n(format('select sum(puntuales) from app.resumen_anio_aula_mes where aula_id = %L', :'a1a')), 2, 'el resumen agregado conserva los conteos (el ingreso y la regularización)');
select is((select count(*)::int from app.auditoria where accion = 'anio.limpiar' and entidad_id = :'anio' and motivo is not null), 1, 'la limpieza queda auditada con motivo');

-- Aviso del límite (N-192) -------------------------------------------------------------------------
select cmp_ok((app.tamano_base() ->> 'porcentaje')::numeric, '>=', 0::numeric, 'se mide el tamaño de la base');
select is(app.avisar_almacenamiento(1) ->> 'avisados', '2', 'al superar el 70 % se avisa a los administradores activos');
select is(app.avisar_almacenamiento(1) ->> 'avisados', '0', 'mientras siga encima no se repite el aviso');
select is(app.avisar_almacenamiento(9223372036854775807) ->> 'encima', 'false', 'por debajo del 70 % se limpia la marca');
select is(app.avisar_almacenamiento(1) ->> 'avisados', '2', 'si vuelve a superarlo, avisa otra vez');
select is((select count(*)::int from app.aviso_interno where tipo = 'ALMACENAMIENTO' and destinatario_id = :'admin'), 2, 'cada cruce deja un aviso por administrador');
select pg_temp.actuar_como(:'admin', :'s_admin');
select cmp_ok((api.almacenamiento() ->> 'limite_bytes')::bigint, '=', 524288000::bigint, 'el administrador consulta el uso frente al límite del plan');

select * from finish();
rollback;
