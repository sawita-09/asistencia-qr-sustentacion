-- Alertas tempranas de asistencia: modelo (F14, §6.16, N-203 a N-208, ADR-17). Configuración de
-- una sola fila con los valores de N-204, una alerta abierta por tipo y sujeto, coherencia de los
-- estados y limpieza del año (N-208 precisa N-191). El año de la limpieza va del primer día del
-- mes anterior hasta ayer (como la prueba 65).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(45);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.n(p_sql text) returns int language plpgsql security definer set search_path = '' as $$
declare r int; begin execute p_sql into r; return r; end; $$;
create function pg_temp.cerrar_dias(p_aula uuid, p_desde date, p_hasta date) returns void language plpgsql as $$
declare d date;
begin
  for d in select g::date from generate_series(p_desde, p_hasta, interval '1 day') g where extract(isodow from g) <= 5 loop
    perform api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', d, p_aula);
  end loop;
end; $$;
create function pg_temp.cerrar_mes(p_mes date, p_aula uuid) returns text language sql as $$
  select api.cierre_mensual_ejecutar(gen_random_uuid(), p_mes, 'AULA', p_aula) -> 'aulas' -> 0 ->> 'estado'; $$;

-- Estructura y configuración (N-204) ---------------------------------------------------------------
select has_table('app', 'alerta_configuracion', 'existe la configuración de las alertas');
select has_table('app', 'alerta_asistencia', 'existe la tabla de alertas');
select has_table('app', 'alerta_ejecucion', 'existe el registro de ejecuciones');
select is(pg_temp.n('select count(*) from app.alerta_configuracion'), 1, 'la configuración tiene una sola fila');
select throws_ok('insert into app.alerta_configuracion default values', '23505', null, 'no admite una segunda fila');
select is((select activa from app.alerta_configuracion), true, 'las alertas están activas por defecto (N-207)');
select is((select array[ventana_reciente, ventana_reciente_minima, ventana_base, minimo_base_propia, minimo_base_aula_dias,
                        pseudo_dias, minimo_eventos, eventos_nivel_alta, racha_minima, vigencia_dias]
             from app.alerta_configuracion),
          array[10, 5, 40, 20, 15, 10, 3, 5, 3, 14], 'ventanas, mínimos y racha de N-204 y N-203');
select is((select array[umbral_probabilidad, umbral_probabilidad_alta, probabilidad_minima, factor_minimo]
             from app.alerta_configuracion),
          array[0.02, 0.002, 0.02, 2]::numeric[], 'umbral, umbral alto, piso de p y factor mínimo de N-204');
select is((select array[aula_ventana_reciente, aula_ventana_base, aula_minimo_estudiantes, ejecuciones_dias] from app.alerta_configuracion),
          array[5, 30, 5, 90], 'ventanas del aula, mínimo de estudiantes y conservación de ejecuciones');
select is((select array[aula_dia_atipico_pct, aula_desviacion_minima, aula_z, aula_diferencia_puntos] from app.alerta_configuracion),
          array[40, 2, 2.5, 5]::numeric[], 'día atípico, desviación mínima, z y diferencia del aula');
select throws_ok('update app.alerta_configuracion set ventana_reciente = 0', '23514', null, 'la ventana reciente debe ser positiva');
select throws_ok('update app.alerta_configuracion set umbral_probabilidad = 1.5', '23514', null, 'el umbral es una probabilidad');
select throws_ok('update app.alerta_configuracion set ventana_reciente_minima = 11', '23514', null,
  'la ventana mínima no supera a la ventana reciente');

-- Año con un aula y dos estudiantes, como en la prueba 65 --------------------------------------------
select (date_trunc('month', pg_temp.hoy() - 1) - interval '1 month')::date as mes1 \gset
select date_trunc('month', pg_temp.hoy() - 1)::date as mes2 \gset
select (pg_temp.hoy() - 1) as fin \gset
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
select pg_temp.cerrar_dias(:'a1a', :'mes1', :'fin');

-- Alertas: una abierta por tipo y sujeto; coherencia de estados -------------------------------------
select pg_temp.actuar_como_postgres();
insert into app.alerta_ejecucion (id, fecha, origen, estado) values ('aaaaaaaa-0000-0000-0000-000000000001', pg_temp.hoy(), 'MANUAL', 'HECHA');
select throws_ok($$ insert into app.alerta_ejecucion (fecha, origen, estado) values (pg_temp.hoy(), 'PG_CRON', 'FALLO') $$, '23514', null,
  'una ejecución fallida lleva su error');
select throws_ok($$ insert into app.alerta_ejecucion (fecha, origen, estado, error) values (pg_temp.hoy(), 'PG_CRON', 'HECHA', 'x') $$, '23514', null,
  'una ejecución hecha no lleva error');

create function pg_temp.alerta(p_tipo text, p_estudiante uuid, p_estado text default 'ABIERTA') returns uuid language sql as $$
  insert into app.alerta_asistencia (tipo, anio_id, aula_id, estudiante_id, estado, nivel, desde, hasta, cifras, explicacion, ejecucion_id,
                                     cerrada_en, cerrada_por, nota, motivo, motivo_caducidad)
  select p_tipo, x.anio_id, x.id, p_estudiante, p_estado, 'MEDIA', pg_temp.hoy() - 10, pg_temp.hoy() - 1, '{}', 'Prueba',
         'aaaaaaaa-0000-0000-0000-000000000001',
         case when p_estado <> 'ABIERTA' then clock_timestamp() end,
         case when p_estado in ('REVISADA', 'DESCARTADA') then (select id from app.cuenta where tipo = 'PERSONAL' limit 1) end,
         null,
         case when p_estado = 'DESCARTADA' then 'Motivo de prueba' end,
         case when p_estado = 'CADUCADA' then 'YA_NO_SE_CUMPLE' end
    from app.aula x where x.grado = 1 and x.seccion = 'A'
  returning id; $$;

select pg_temp.alerta('FALTAS', :'e1') as al1 \gset
select throws_ok(format($$ select pg_temp.alerta('FALTAS', %L) $$, :'e1'), '23505', null, 'no hay dos alertas abiertas del mismo tipo para la misma persona (N-206)');
select lives_ok(format($$ select pg_temp.alerta('TARDANZAS', %L) $$, :'e1'), 'otro tipo para la misma persona sí');
select lives_ok(format($$ select pg_temp.alerta('FALTAS', %L) $$, :'e2'), 'el mismo tipo para otra persona sí');
select lives_ok(format($$ select pg_temp.alerta('FALTAS', %L, 'REVISADA') $$, :'e1'), 'una revisada convive con la abierta (historial)');
select lives_ok(format($$ select pg_temp.alerta('FALTAS', %L, 'DESCARTADA') $$, :'e1'), 'una descartada también');
select lives_ok(format($$ select pg_temp.alerta('FALTAS', %L, 'CADUCADA') $$, :'e1'), 'y una caducada');
select lives_ok($$ select pg_temp.alerta('AULA_FALTAS', null) $$, 'la alerta del aula no lleva estudiante');
select throws_ok($$ select pg_temp.alerta('AULA_FALTAS', null) $$, '23505', null, 'no hay dos alertas abiertas del aula del mismo tipo');
select throws_ok(format($$ select pg_temp.alerta('AULA_FALTAS', %L) $$, :'e2'), '23514', null, 'una alerta del aula con estudiante es incoherente');
select throws_ok($$ select pg_temp.alerta('FALTAS', null) $$, '23514', null, 'una alerta de estudiante sin estudiante es incoherente');
select throws_ok(format($$ select pg_temp.alerta('OTRO', %L) $$, :'e2'), '23514', null, 'solo los tipos de N-203');
select throws_ok(format($$ update app.alerta_asistencia set nivel = 'BAJA' where id = %L $$, :'al1'), '23514', null, 'solo los niveles ALTA y MEDIA');
select throws_ok(format($$ update app.alerta_asistencia set desde = hasta + 1 where id = %L $$, :'al1'), '23514', null, 'el periodo es coherente');
select throws_ok(format($$ update app.alerta_asistencia set estado = 'REVISADA' where id = %L $$, :'al1'), '23514', null,
  'una revisada exige quién y cuándo');
select throws_ok(format($$ update app.alerta_asistencia set estado = 'DESCARTADA', cerrada_en = clock_timestamp(), cerrada_por = %L where id = %L $$, :'aux', :'al1'),
  '23514', null, 'una descartada exige motivo');
select throws_ok(format($$ update app.alerta_asistencia set estado = 'CADUCADA', cerrada_en = clock_timestamp() where id = %L $$, :'al1'),
  '23514', null, 'una caducada exige su causa');
select throws_ok(format($$ update app.alerta_asistencia set estado = 'CADUCADA', cerrada_en = clock_timestamp(), motivo_caducidad = 'OTRA' where id = %L $$, :'al1'),
  '23514', null, 'solo las causas de caducidad de N-206');
select throws_ok(format($$ update app.alerta_asistencia set nota = repeat('a', 501) where id = %L $$, :'al1'), '23514', null, 'la nota tiene un máximo de 500');
select lives_ok(format($$ update app.alerta_asistencia set estado = 'REVISADA', cerrada_en = clock_timestamp(), cerrada_por = %L, nota = 'Hablé con la familia' where id = %L $$, :'aux', :'al1'),
  'una revisada con quién, cuándo y nota es válida');
select lives_ok(format($$ select pg_temp.alerta('FALTAS', %L) $$, :'e1'), 'cerrada la anterior, se puede abrir otra del mismo tipo');
select ok((select relrowsecurity from pg_class where oid = 'app.alerta_asistencia'::regclass)
          and (select relrowsecurity from pg_class where oid = 'app.alerta_ejecucion'::regclass)
          and (select relrowsecurity from pg_class where oid = 'app.alerta_configuracion'::regclass), 'las tres tablas tienen RLS');
select is(pg_temp.n(format('select count(*) from app.alerta_asistencia where anio_id = %L', :'anio')), 8, 'quedan ocho alertas del año');

-- Borrar una ejecución no borra sus alertas: la referencia queda vacía ---------------------------------
insert into app.alerta_ejecucion (id, fecha, origen, estado) values ('aaaaaaaa-0000-0000-0000-000000000002', pg_temp.hoy(), 'PG_CRON', 'HECHA');
update app.alerta_asistencia set ejecucion_id = 'aaaaaaaa-0000-0000-0000-000000000002' where id = :'al1';
delete from app.alerta_ejecucion where id = 'aaaaaaaa-0000-0000-0000-000000000002';
select is((select ejecucion_id from app.alerta_asistencia where id = :'al1'), null, 'al borrar una ejecución vieja la alerta sigue, sin referencia');

-- Limpieza del año (N-208 precisa N-191): se cuentan y se borran ----------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(pg_temp.cerrar_mes(:'mes1', :'a1a'), 'CERRADO', 'el primer mes se cierra');
select is(pg_temp.cerrar_mes(:'mes2', :'a1a'), 'CERRADO', 'el segundo mes se cierra');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.anio_cerrar(gen_random_uuid(), :'anio') ->> 'estado', 'CERRADO', 'el año se cierra');
select pg_temp.actuar_como_postgres();
insert into app.anio_escolar (id, anio, inicio, fin, estado) values
  ('dddddddd-0000-0000-0000-000000000001', :y + 1, make_date(:y + 1, 3, 1), make_date(:y + 1, 12, 15), 'CERRADO'),
  ('dddddddd-0000-0000-0000-000000000002', :y + 2, make_date(:y + 2, 3, 1), make_date(:y + 2, 12, 15), 'CERRADO');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is((api.anio_limpieza_vista_previa(:'anio') -> 'por_borrar' ->> 'alertas')::int, 8, 'la vista previa cuenta las alertas por borrar');
select api.exportacion_anio_registrar(gen_random_uuid(), :'anio', repeat('ab', 32), 12345, '[]') ->> 'id' as exp_id \gset
select api.anio_limpiar(gen_random_uuid(), :'anio', :'exp_id', 'Política de conservación ratificada') as lim \gset
select is(((:'lim'::jsonb) -> 'borrado' ->> 'alertas')::int, 8, 'la limpieza informa las alertas borradas');
select pg_temp.actuar_como_postgres();
select is(pg_temp.n(format('select count(*) from app.alerta_asistencia where anio_id = %L', :'anio')), 0, 'sin alertas del año limpiado');
select is(pg_temp.n('select count(*) from app.alerta_ejecucion'), 1, 'las ejecuciones no dependen del año y se conservan');

select * from finish();
rollback;
