-- Asistencia: ingreso QR y manual, salida, recálculo del estado diario
-- (RF-ASI-03 a RF-ASI-07, §7.5; E-09, E-11, E-12).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(36);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.codigo(p uuid) returns text language sql security definer set search_path = '' as $$ select codigo from app.estudiante where id = p; $$;
create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.hora() returns time language sql security definer set search_path = '' as $$ select app.hora_escolar(); $$;
create function pg_temp.h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex'); $$;
create function pg_temp.estado(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select coalesce((select origen || '/' || clasificacion_final from app.estado_diario where estudiante_id = p and fecha = f), 'SIN_ESTADO'); $$;
-- Horario que abarca «ahora» (apertura hace 2 h, límite QR dentro de 2 h; salida dentro de 3 h).
create function pg_temp.horario_ahora() returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
  values (time '00:00', time '00:00', 0, time '23:59', time '23:58', time '23:59', 'Prueba: todo el día es ventana de ingreso');
end; $$;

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
select api.estudiante_registrar(gen_random_uuid(), 'Soto', 'Mía', '2012-07-01', 'DNI', '70000003', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset
select api.credenciales_emitir(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('estudiante_id', :'e1', 'token_hash', pg_temp.h('TOKENE1QQQQQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e2', 'token_hash', pg_temp.h('TOKENE2QQQQQQQQQQQQQQQQQQ'))), false, null, repeat('0', 64));
-- Hoy es lectivo para el aula aunque sea fin de semana (jornada especial institucional).
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba de asistencia');

-- Sin horario ----------------------------------------------------------------------------------------
select throws_ok($$ select api.asistencia_ingreso_qr(gen_random_uuid(), 'TOKENE1QQQQQQQQQQQQQQQQQQ') $$, 'PT409',
  'No hay horario configurado: configúralo en Horarios antes de registrar asistencia.', 'sin horario no se registra asistencia');
select pg_temp.horario_ahora();

-- Autorización -----------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok($$ select api.asistencia_ingreso_qr(gen_random_uuid(), 'TOKENE1QQQQQQQQQQQQQQQQQQ') $$, 'PT403', null, 'un docente no registra ingresos');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.asistencia_ingreso_qr(gen_random_uuid(), 'NOEXISTE1234567890ABCDEF') $$, 'PT404',
  'El código QR no corresponde a ningún carnet.', 'un token desconocido se rechaza');

-- Ingreso QR -----------------------------------------------------------------------------------------------
select api.asistencia_ingreso_qr('aaaaaaaa-0000-0000-0000-000000000701', 'tokene1qqqqqqqqqqqqqqqqqq') as r1 \gset
select is((:'r1'::jsonb) ->> 'resultado', 'CONFIRMADO', 'el primer escaneo confirma el ingreso');
select is((:'r1'::jsonb) -> 'estudiante' ->> 'codigo', pg_temp.codigo(:'e1'), 'la respuesta identifica al estudiante');
select is((:'r1'::jsonb) -> 'hecho' ->> 'clasificacion', 'TARDANZA', 'con tolerancia 0 y entrada a las 00:00, el QR de ahora es tardanza (según el horario)');
select ok(((:'r1'::jsonb) -> 'hecho' ->> 'hora_observada')::time between pg_temp.hora() - interval '1 minute' and pg_temp.hora() + interval '1 minute',
  'la hora observada es la del servidor');
select is((:'r1'::jsonb) -> 'estado' ->> 'clasificacion_final', 'TARDANZA', 'el estado diario se recalcula con el ingreso');
select is(api.asistencia_ingreso_qr('aaaaaaaa-0000-0000-0000-000000000701', 'TOKENE1QQQQQQQQQQQQQQQQQQ'), :'r1'::jsonb,
  'el reintento con la misma clave devuelve el mismo resultado (E-11)');
select throws_ok($$ select api.asistencia_ingreso_qr('aaaaaaaa-0000-0000-0000-000000000701', 'TOKENE2QQQQQQQQQQQQQQQQQQ') $$, 'PT409',
  'El identificador de la operación ya se usó con otros datos.', 'la misma clave con otro token es conflicto (E-12)');
select api.asistencia_ingreso_qr(gen_random_uuid(), 'TOKENE1QQQQQQQQQQQQQQQQQQ') as r1b \gset
select is((:'r1b'::jsonb) ->> 'resultado', 'DUPLICADO', 'un segundo escaneo informa el duplicado');
select is((:'r1b'::jsonb) -> 'hecho' ->> 'id', (:'r1'::jsonb) -> 'hecho' ->> 'id', 'el duplicado no crea otro hecho (invariante 4)');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.hecho_asistencia where estudiante_id = :'e1' and tipo = 'INGRESO'), 1, 'hay un solo ingreso');
select is((select count(*)::int from app.auditoria where accion = 'asistencia.ingreso'), 1, 'el ingreso queda auditado una vez');
select throws_ok(
  format($$ insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, clasificacion, operation_id, asignacion_id, aula_id)
            select %L, pg_temp.hoy(), 'INGRESO', 'MANUAL', 'PUNTUAL', gen_random_uuid(), s.id, s.aula_id
              from app.asignacion_estudiante s where s.estudiante_id = %L $$, :'e1', :'e1'),
  '23505', null, 'el índice único impide dos ingresos aunque se evite la RPC (invariante 3)');

-- Ingreso manual (RF-ASI-04) ---------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.asistencia_ingreso_manual(gen_random_uuid(), %L, null, null) $$, :'e2'), 'PT422',
  'Elige la clasificación del ingreso: puntual o tardanza.', 'el manual exige elegir la clasificación (sin opción preseleccionada)');
select throws_ok(format($$ select api.asistencia_ingreso_manual(gen_random_uuid(), %L, null, 'PUNTUAL', null, 'INVENTADO') $$, :'e2'), 'PT422',
  'El motivo indicado no existe en el catálogo.', 'el motivo manual debe ser del catálogo');
select throws_ok(format($$ select api.asistencia_ingreso_manual(gen_random_uuid(), %L, pg_temp.hoy() + 1, 'PUNTUAL') $$, :'e2'), 'PT422',
  'No se registra asistencia de fechas futuras.', 'no se registran fechas futuras');
select throws_ok(format($$ select api.asistencia_ingreso_manual(gen_random_uuid(), %L, null, 'PUNTUAL') $$, :'e1'), 'PT409',
  'El estudiante ya tiene un ingreso registrado ese día.', 'no hay ingreso manual sobre un ingreso existente');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e2', null, 'PUNTUAL', null, 'OLVIDO_CARNET', 'Vino sin carnet') as r2 \gset
select is((:'r2'::jsonb) -> 'hecho' ->> 'hora_observada', null, 'sin hora conocida, la hora observada queda nula (nunca se inventa)');
select is((:'r2'::jsonb) -> 'estado' ->> 'clasificacion_final', 'PUNTUAL', 'el manual clasifica según lo que eligió el auxiliar');
select is(api.asistencia_ingreso_qr(gen_random_uuid(), 'TOKENE2QQQQQQQQQQQQQQQQQQ') ->> 'resultado', 'YA_REGISTRADO_MANUALMENTE',
  'un QR posterior a un manual informa «ya registrado manualmente» (§7.5)');
select is(pg_temp.estado(:'e2', pg_temp.hoy()), 'MANUAL/PUNTUAL', 'el estado conserva el origen manual');

-- Día no lectivo y sin asignación ------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
update app.calendario_excepcion set tipo = 'NO_LECTIVO' where fecha = pg_temp.hoy();
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.asistencia_ingreso_manual(gen_random_uuid(), %L, null, 'PUNTUAL') $$, :'e3'), 'PT409',
  'Ese día no es lectivo para el aula del estudiante.', 'en un día no lectivo no se registra (invariante 8)');
select pg_temp.actuar_como_postgres();
update app.calendario_excepcion set tipo = 'JORNADA_ESPECIAL' where fecha = pg_temp.hoy();
update app.asignacion_estudiante set vigencia = daterange(lower(vigencia), pg_temp.hoy() - 1, '[]') where estudiante_id = :'e3';
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.asistencia_ingreso_manual(gen_random_uuid(), %L, null, 'PUNTUAL') $$, :'e3'), 'PT409',
  'El estudiante no tiene aula asignada en esa fecha: no se le exige asistencia.', 'sin asignación no se registra (invariante 8)');

-- Salida (RF-ASI-07) -------------------------------------------------------------------------------------------
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, null, null, 'Prueba') $$, :'e3'), 'PT409',
  'El estudiante no tiene aula asignada en esa fecha: no se le exige asistencia.', 'la salida también exige asignación');
select pg_temp.actuar_como_postgres();
update app.asignacion_estudiante set vigencia = daterange(lower(vigencia), make_date(:y, 12, 30), '[]') where estudiante_id = :'e3';
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, null, null, 'Prueba') $$, :'e3'), 'PT409',
  'El estudiante no tiene ingreso registrado ese día: no se puede registrar su salida.', 'sin ingreso no hay salida');
-- La ventana de salida de prueba es 23:58–23:59: ahora es «antes de salida».
select throws_ok($$ select api.asistencia_salida_qr(gen_random_uuid(), 'TOKENE1QQQQQQQQQQQQQQQQQQ') $$, 'PT409',
  'Todavía no es hora de salida (23:58): registra una salida anticipada o temporal en Movimientos.',
  'la salida QR antes de la ventana se rechaza (use salida anticipada)');
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, null, null, 'Cita médica') $$, :'e1'), 'PT409',
  'Todavía no es hora de salida (23:58): registra una salida anticipada o temporal en Movimientos.',
  'desde F10b la salida manual antes de la ventana también se rechaza (N-50)');
select api.movimiento_salida_anticipada('aaaaaaaa-0000-0000-0000-000000000702', :'e1', null, 'Cita médica', 'Subdirectora') as s1 \gset
select is((:'s1'::jsonb) -> 'hecho' ->> 'tipo', 'SALIDA_ANTICIPADA', 'antes de la ventana se registra una salida anticipada');
select ok((:'s1'::jsonb) -> 'hecho' ->> 'hora_observada' is not null, 'la salida anticipada toma la hora del servidor');
select is(api.asistencia_salida_qr(gen_random_uuid(), 'TOKENE1QQQQQQQQQQQQQQQQQQ') ->> 'resultado', 'DUPLICADO',
  'una segunda salida por QR se informa como duplicado');
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, null, null, 'Otra vez') $$, :'e1'), 'PT409',
  'El estudiante ya tiene una salida registrada ese día.', 'una segunda salida manual se rechaza');
select is(pg_temp.estado(:'e1', pg_temp.hoy()), 'QR/TARDANZA', 'la salida no cambia la clasificación del ingreso (RF-REP-04)');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.estado_diario_historial where estudiante_id = :'e1'), 1, 'el historial del estado guarda cada recálculo');
select ok(not has_function_privilege('anon', 'api.asistencia_ingreso_qr(uuid, text, timestamptz)', 'EXECUTE'), 'anon no registra asistencia');

select * from finish();
rollback;
