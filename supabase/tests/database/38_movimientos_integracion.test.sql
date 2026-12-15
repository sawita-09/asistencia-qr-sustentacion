-- Movimientos integrados con la salida regular, la anulación del ingreso, las
-- consultas y el cierre mensual (RF-ASI-07, RF-SAL-03, N-50, N-51, N-52,
-- N-57, N-58).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(30);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex'); $$;
create function pg_temp.fila(p_relacion jsonb, p_est uuid) returns jsonb language sql as $$
  select f from jsonb_array_elements(p_relacion -> 'filas') f where f ->> 'estudiante_id' = p_est::text; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'doc', :'a1a', 'CURSO');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Soto', 'Mía', '2012-07-01', 'DNI', '70000003', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Torres', 'Iván', '2012-08-01', 'DNI', '70000004', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e4 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Ureta', 'Eva', '2012-09-01', 'DNI', '70000005', :'a1b', :'inicio') -> 'estudiante' ->> 'id' as e5 \gset
select api.credenciales_emitir(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('estudiante_id', :'e1', 'token_hash', pg_temp.h('TOKENMVE1QQQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e2', 'token_hash', pg_temp.h('TOKENMVE2QQQQQQQQQQQQQQQQ'))), false, null, repeat('0', 64));
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy() - 1, 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select pg_temp.actuar_como_postgres();
-- Ventana de salida 23:58–23:59: ahora es «antes de la salida».
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:57', time '23:58', time '23:59', 'Prueba de movimientos');
select pg_temp.actuar_como(:'aux', :'s_aux');

-- Salida regular estando fuera (N-51) y antes de la ventana (N-50) -----------------------------------------------------
select api.asistencia_ingreso_qr(gen_random_uuid(), 'TOKENMVE1QQQQQQQQQQQQQQQQ');
select api.movimiento_salida_temporal(gen_random_uuid(), :'e1', null, 'Cita médica', 'Subdirectora', '23:57') as t1 \gset
-- Sin hora (= ahora): una hora futura ya se rechaza antes por sí sola (hallazgo 33).
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, pg_temp.hoy(), null, null) $$, :'e1'),
  'PT409', 'El estudiante está fuera con una salida temporal: registra primero su retorno o conviértela en definitiva.',
  'estando fuera, la salida manual se rechaza (N-51)');
select throws_ok($$ select api.asistencia_salida_qr(gen_random_uuid(), 'TOKENMVE1QQQQQQQQQQQQQQQQ') $$,
  'PT409', 'El estudiante está fuera con una salida temporal: registra primero su retorno o conviértela en definitiva.',
  'estando fuera, la salida QR también se rechaza (N-51)');
select api.movimiento_retorno(gen_random_uuid(), :'e1', null);
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, null, null, 'Cita médica') $$, :'e1'),
  'PT409', 'Todavía no es hora de salida (23:58): registra una salida anticipada o temporal en Movimientos.',
  'la salida manual antes de la ventana se rechaza (N-50)');
select api.movimiento_salida_anticipada(gen_random_uuid(), :'e1', null, 'Malestar', 'Subdirectora') as a1 \gset
select is(api.asistencia_salida_qr(gen_random_uuid(), 'TOKENMVE1QQQQQQQQQQQQQQQQ') -> 'hecho' ->> 'id', (:'a1'::jsonb) -> 'hecho' ->> 'id',
  'después de una salida anticipada, el QR de salida es «duplicado» de esa salida');
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, null, null, 'Otra') $$, :'e1'),
  'PT409', 'El estudiante ya tiene una salida registrada ese día.', 'y la salida manual se rechaza');

-- Fechas pasadas: ventana, contingencia y reingreso -----------------------------------------------------------------------
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e2', pg_temp.hoy() - 1, 'PUNTUAL', time '07:30');
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, pg_temp.hoy() - 1, '10:00', 'Cita') $$, :'e2'),
  'PT409', null, 'en una fecha pasada, una salida antes de la ventana también es anticipada');
select api.movimiento_salida_anticipada(gen_random_uuid(), :'e2', pg_temp.hoy() - 1, 'Cita', 'Director', '10:00');
select api.movimiento_reingreso(gen_random_uuid(), :'e2', pg_temp.hoy() - 1, 'Volvió para el examen', 'Director', '11:00');
select is(api.asistencia_salida_manual(gen_random_uuid(), :'e2', pg_temp.hoy() - 1, '23:58:30', null) -> 'hecho' ->> 'tipo', 'SALIDA_REGULAR',
  'después de un reingreso se registra la salida regular');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e3', pg_temp.hoy() - 1, 'PUNTUAL');
select api.asistencia_salida_manual(gen_random_uuid(), :'e3', pg_temp.hoy() - 1, null, 'Carga de contingencia') as m3 \gset
select is((:'m3'::jsonb) -> 'hecho' ->> 'tipo', 'SALIDA_MANUAL', 'en una fecha pasada sin hora, la salida queda manual con motivo');
select is(api.movimiento_convertir_definitiva(gen_random_uuid(), ((:'m3'::jsonb) -> 'hecho' ->> 'id')::uuid, 'Fue anticipada', 'Director')
  -> 'hecho' ->> 'tipo', 'SALIDA_ANTICIPADA', 'una salida manual de C1 se convierte en anticipada (N-50)');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e4', pg_temp.hoy() - 1, 'PUNTUAL');
select api.asistencia_salida_manual(gen_random_uuid(), :'e4', pg_temp.hoy() - 1, '23:59:30', 'Se quedó en un taller') as m4 \gset
select throws_ok(format($$ select api.movimiento_convertir_definitiva(gen_random_uuid(), %L, 'Prueba', 'Director') $$, (:'m4'::jsonb) -> 'hecho' ->> 'id'),
  'PT409', 'Esa salida fue en horario de salida: no es una salida anticipada.', 'una salida manual posterior a la ventana no se convierte');

-- Anular el ingreso anula toda la cadena (N-57, RF-COR-04) ------------------------------------------------------------------
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e3', null, 'PUNTUAL') -> 'hecho' ->> 'id' as ing3 \gset
select api.movimiento_salida_temporal(gen_random_uuid(), :'e3', null, 'Trámite', 'Director', '23:57');
select api.movimiento_retorno(gen_random_uuid(), :'e3', null);
select api.movimiento_salida_anticipada(gen_random_uuid(), :'e3', null, 'Malestar', 'Director');
select api.asistencia_anular_ingreso(gen_random_uuid(), :'ing3', 'Se registró al hermano') as an3 \gset
select is(jsonb_array_length((:'an3'::jsonb) -> 'anulado' -> 'dependientes'), 3, 'anular el ingreso anula los tres movimientos del día');
select is((:'an3'::jsonb) ->> 'permanencia', 'SIN_INGRESO', 'el estudiante vuelve a «sin ingreso»');
select is(api.asistencia_dia_estudiante(:'e1', pg_temp.hoy()) ->> 'permanencia', 'SALIDA_DEFINITIVA', 'el día del estudiante informa la permanencia');

-- Relación diaria y «Fuera ahora» ---------------------------------------------------------------------------------------------
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e4', null, 'PUNTUAL');
select api.movimiento_salida_temporal(gen_random_uuid(), :'e4', null, 'Cita', 'Director', '00:00:02', '00:00:01') as t4 \gset
select api.relacion_diaria(pg_temp.hoy(), :'a1a') as rel \gset
select is(pg_temp.fila(:'rel', :'e4') ->> 'permanencia', 'FUERA_TEMPORAL', 'la relación informa quién está fuera');
select is(pg_temp.fila(:'rel', :'e4') -> 'salida', 'null'::jsonb, 'una salida temporal no figura como salida del día');
select is(pg_temp.fila(:'rel', :'e1') -> 'salida' ->> 'tipo', 'SALIDA_ANTICIPADA', 'la salida anticipada figura como salida del día');
select api.movimientos_fuera() as fuera \gset
select is(jsonb_array_length((:'fuera'::jsonb) -> 'filas'), 1, '«Fuera ahora» lista solo a quien no ha vuelto');
select is((:'fuera'::jsonb) -> 'filas' -> 0 ->> 'estudiante_id', :'e4', '…que es el estudiante con la salida temporal');
select ok(((:'fuera'::jsonb) -> 'filas' -> 0 ->> 'minutos_retraso')::int > 0, 'pasada la hora prevista, se informa el retraso (N-52)');
select is((:'fuera'::jsonb) -> 'filas' -> 0 -> 'salida' -> 'autorizacion' ->> 'autoriza', 'Director', 'con quién autorizó');
select is(jsonb_array_length(api.movimientos_fuera(null, :'a1b') -> 'filas'), 0, 'se puede filtrar por aula');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', pg_temp.hoy() - 1, 'PUNTUAL', time '07:30');
select api.movimiento_salida_temporal(gen_random_uuid(), :'e1', pg_temp.hoy() - 1, 'Taller', 'Director', '11:00', '10:00');
select is(api.movimientos_fuera(pg_temp.hoy() - 1) -> 'filas' -> 0 -> 'minutos_retraso', 'null'::jsonb,
  'en una fecha pasada, la salida sin retorno figura sin calcular retraso');
select throws_ok($$ select api.movimientos_fuera(pg_temp.hoy() + 1) $$, 'PT422', 'No se consultan fechas futuras.', 'no se consultan fechas futuras');
select pg_temp.actuar_como(:'doc', :'s_doc');
select is(pg_temp.fila(api.relacion_diaria(pg_temp.hoy(), :'a1a'), :'e4') -> 'permanencia', 'null'::jsonb,
  'el docente no ve la permanencia (N-58)');
select is(pg_temp.fila(api.relacion_diaria(pg_temp.hoy(), :'a1a'), :'e1') -> 'salida', 'null'::jsonb,
  'el docente no recibe la salida ni su motivo (N-95)');
select isnt(pg_temp.fila(api.relacion_diaria(pg_temp.hoy(), :'a1a'), :'e1') -> 'ingreso', 'null'::jsonb,
  '…pero sí el ingreso de hoy');
select throws_ok($$ select api.movimientos_fuera() $$, 'PT403', null, 'el docente no consulta «Fuera ahora» (N-58)');
select pg_temp.actuar_como(:'aux', :'s_aux');

-- Cierre mensual y actividad ----------------------------------------------------------------------------------------------------
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e5', null, 'PUNTUAL');
select api.movimiento_salida_temporal(gen_random_uuid(), :'e5', null, 'Cita', 'Director', '23:57') as t5 \gset
select pg_temp.actuar_como_postgres();
select is((app.evaluar_cierre_mensual(:'a1b', pg_temp.hoy()) ->> 'salidas_sin_registrar')::int, 1,
  'quien está fuera con una salida temporal cuenta como «sin salida» en el cierre mensual');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.movimiento_convertir_definitiva(gen_random_uuid(), ((:'t5'::jsonb) -> 'hecho' ->> 'id')::uuid, 'No vuelve', 'Director');
select pg_temp.actuar_como_postgres();
select is((app.evaluar_cierre_mensual(:'a1b', pg_temp.hoy()) ->> 'salidas_sin_registrar')::int, 0,
  'una salida anticipada cuenta como salida registrada');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.actividad_resumen(pg_temp.hoy(), pg_temp.hoy()) -> 'personas' -> 0 ->> 'retornos')::int, 3,
  'la actividad cuenta retornos y reingresos registrados (también el anulado, como el resto de la actividad)');

select * from finish();
rollback;
