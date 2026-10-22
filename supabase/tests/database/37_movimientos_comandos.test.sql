-- Movimientos: salida anticipada y temporal, retorno, conversión, reingreso y
-- anulación (RF-SAL-01 a RF-SAL-05, §7.10, N-47 a N-57).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(56);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.estado(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select coalesce((select origen || '/' || clasificacion_final from app.estado_diario where estudiante_id = p and fecha = f), 'SIN_ESTADO'); $$;
create function pg_temp.permanencia(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select app.permanencia(p, f); $$;
create function pg_temp.hecho(p uuid) returns app.hecho_asistencia language sql security definer set search_path = '' as $$
  select * from app.hecho_asistencia where id = p; $$;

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
select api.estudiante_registrar(gen_random_uuid(), 'Torres', 'Iván', '2012-08-01', 'DNI', '70000004', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e4 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Ureta', 'Eva', '2012-09-01', 'DNI', '70000005', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e5 \gset
-- Hoy y ayer son lectivos (jornada especial). Ventana de salida 23:58–23:59: todo lo anterior es «antes de la salida».
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy() - 1, 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:57', time '23:58', time '23:59', 'Prueba de movimientos');

-- Autorización y datos obligatorios (N-48) ------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.movimiento_salida_anticipada(gen_random_uuid(), %L, null, 'Cita', 'Subdirectora') $$, :'e1'),
  'PT403', null, 'un docente no registra movimientos');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.movimiento_salida_anticipada(gen_random_uuid(), %L, null, '', 'Subdirectora') $$, :'e1'),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'la salida anticipada exige motivo');
select throws_ok(format($$ select api.movimiento_salida_anticipada(gen_random_uuid(), %L, null, 'Cita médica', ' ') $$, :'e1'),
  'PT422', 'Indica quién autoriza el movimiento (entre 3 y 150 caracteres).', 'la salida anticipada exige quién autoriza');
select throws_ok(format($$ select api.movimiento_salida_temporal(gen_random_uuid(), %L, null, 'Cita médica', 'Subdirectora', null) $$, :'e1'),
  'PT422', 'Indica la hora prevista de retorno.', 'la salida temporal exige la hora prevista');
select throws_ok(format($$ select api.movimiento_salida_anticipada(gen_random_uuid(), %L, pg_temp.hoy() + 1, 'Cita médica', 'Subdirectora') $$, :'e1'),
  'PT422', 'No se registra asistencia de fechas futuras.', 'no hay movimientos en fechas futuras');
select throws_ok(format($$ select api.movimiento_salida_anticipada(gen_random_uuid(), %L, null, 'Cita médica', 'Subdirectora') $$, :'e1'),
  'PT409', 'El estudiante no tiene ingreso registrado ese día: no se puede registrar su salida.', 'sin ingreso no hay salida');

-- Salida temporal y retorno (RF-SAL-02, RF-SAL-03) ----------------------------------------------------------
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', null, 'TARDANZA');
select throws_ok(format($$ select api.movimiento_salida_temporal(gen_random_uuid(), %L, null, 'Cita médica', 'Subdirectora', '00:00') $$, :'e1'),
  'PT422', 'La hora prevista de retorno debe ser posterior a la salida.', 'la hora prevista debe ser posterior a la salida');
select throws_ok(format($$ select api.movimiento_salida_temporal(gen_random_uuid(), %L, null, 'Cita médica', 'Subdirectora', '23:57', '23:59:59') $$, :'e1'),
  'PT422', 'La hora indicada todavía no llega.', 'no se registra una hora futura');
select api.movimiento_salida_temporal('bbbbbbbb-0000-0000-0000-000000000001', :'e1', null, 'Cita médica', 'Subdirectora', '23:57') as t1 \gset
select is((:'t1'::jsonb) ->> 'resultado', 'CONFIRMADO', 'la salida temporal se confirma');
select is((:'t1'::jsonb) ->> 'permanencia', 'FUERA_TEMPORAL', 'el estudiante queda fuera');
select is((:'t1'::jsonb) -> 'hecho' -> 'autorizacion' ->> 'autoriza', 'Subdirectora', 'la autorización guarda quién autoriza');
select is(api.movimiento_salida_temporal('bbbbbbbb-0000-0000-0000-000000000001', :'e1', null, 'Cita médica', 'Subdirectora', '23:57'),
  :'t1'::jsonb, 'el reintento con la misma clave devuelve el mismo resultado (invariante 4)');
select throws_ok(format($$ select api.movimiento_salida_temporal('bbbbbbbb-0000-0000-0000-000000000001', %L, null, 'Otra', 'Subdirectora', '23:57') $$, :'e1'),
  'PT409', 'El identificador de la operación ya se usó con otros datos.', 'la misma clave con otros datos es conflicto');
select throws_ok(format($$ select api.movimiento_salida_temporal(gen_random_uuid(), %L, null, 'Otra', 'Subdirectora', '23:57') $$, :'e1'),
  'PT409', 'El estudiante está fuera con una salida temporal: registra primero su retorno o conviértela en definitiva.',
  'no hay otra salida mientras está fuera (RF-SAL-02)');
select throws_ok(format($$ select api.movimiento_salida_anticipada(gen_random_uuid(), %L, null, 'Otra', 'Subdirectora') $$, :'e1'),
  'PT409', null, 'tampoco una salida anticipada mientras está fuera');
select throws_ok(format($$ select api.movimiento_reingreso(gen_random_uuid(), %L, null, 'Otra', 'Subdirectora') $$, :'e1'),
  'PT409', 'El estudiante no tiene una salida definitiva ese día: el reingreso solo procede después de una.',
  'no hay reingreso sin salida definitiva');
select api.movimiento_retorno(gen_random_uuid(), :'e1', null, null, 'Volvió con su madre') as r1 \gset
select is((:'r1'::jsonb) ->> 'permanencia', 'DENTRO', 'el retorno lo devuelve a «dentro»');
select is((:'r1'::jsonb) -> 'hecho' ->> 'relacionado_id', (:'t1'::jsonb) -> 'hecho' ->> 'id', 'el retorno queda ligado a su salida');
select is(((:'r1'::jsonb) -> 'hecho' ->> 'minutos_retraso')::int, 0, 'antes de la hora prevista no hay retraso');
select throws_like(format($$ select api.movimiento_retorno(gen_random_uuid(), %L, null) $$, :'e1'),
  'El retorno ya está registrado a las %', 'un segundo retorno se informa con su hora (dos puestos a la vez)');
select is(pg_temp.estado(:'e1', pg_temp.hoy()), 'MANUAL/TARDANZA', 'salir y volver nunca cambia la tardanza del ingreso (RF-SAL-03)');

-- Otro ciclo y conversión en definitiva (RF-SAL-04) -----------------------------------------------------------
select api.movimiento_salida_temporal(gen_random_uuid(), :'e1', null, 'Trámite', 'Director', '23:57') as t2 \gset
select is((:'t2'::jsonb) ->> 'permanencia', 'FUERA_TEMPORAL', 'puede haber varios ciclos en el día');
select api.movimiento_convertir_definitiva(gen_random_uuid(), ((:'t2'::jsonb) -> 'hecho' ->> 'id')::uuid, 'No regresará', 'Director') as c2 \gset
select is((:'c2'::jsonb) ->> 'permanencia', 'SALIDA_DEFINITIVA', 'la conversión deja la salida como definitiva');
select is((:'c2'::jsonb) -> 'hecho' ->> 'tipo', 'SALIDA_ANTICIPADA', 'la conversión crea una salida anticipada');
select is((:'c2'::jsonb) -> 'hecho' ->> 'hora_observada', (:'t2'::jsonb) -> 'hecho' ->> 'hora_observada',
  'la anticipada conserva la hora real de la salida');
select pg_temp.actuar_como_postgres();
select ok((pg_temp.hecho(((:'t2'::jsonb) -> 'hecho' ->> 'id')::uuid)).anulado_en is null, 'la salida temporal original se conserva');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.movimiento_convertir_definitiva(gen_random_uuid(), %L, 'Otra vez', 'Director') $$, (:'t2'::jsonb) -> 'hecho' ->> 'id'),
  'PT409', 'Solo se convierte la última salida del día y si el estudiante no volvió a ingresar.', 'no se convierte dos veces');
select throws_ok(format($$ select api.movimiento_convertir_definitiva(gen_random_uuid(), %L, 'Prueba', 'Director') $$, (:'r1'::jsonb) -> 'hecho' ->> 'id'),
  'PT404', 'La salida temporal o manual no existe.', 'solo se convierten salidas temporales o manuales');
select throws_ok(format($$ select api.movimiento_retorno(gen_random_uuid(), %L, null) $$, :'e1'),
  'PT409', 'El estudiante no tiene una salida temporal pendiente de retorno ese día.', 'después de convertir no hay retorno');

-- Reingreso (RF-SAL-05) y nuevo ciclo -------------------------------------------------------------------------
select api.movimiento_reingreso(gen_random_uuid(), :'e1', null, 'Olvidó su mochila', 'Coordinadora') as ri \gset
select is((:'ri'::jsonb) ->> 'permanencia', 'DENTRO', 'el reingreso lo devuelve a «dentro»');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.hecho_asistencia where estudiante_id = :'e1' and fecha = pg_temp.hoy()
            and tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA')), 1, 'el reingreso no crea un segundo ingreso');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.movimiento_salida_anticipada(gen_random_uuid(), :'e1', null, 'Se retira otra vez', 'Coordinadora') as a3 \gset
select is((:'a3'::jsonb) ->> 'permanencia', 'SALIDA_DEFINITIVA', 'después del reingreso se admite otra salida');
select is(pg_temp.estado(:'e1', pg_temp.hoy()), 'MANUAL/TARDANZA', 'tras todos los movimientos la clasificación sigue igual');

-- Anulación del último movimiento (N-57) ----------------------------------------------------------------------
select throws_ok(format($$ select api.movimiento_anular(gen_random_uuid(), %L, 'Error') $$, (:'ri'::jsonb) -> 'hecho' ->> 'id'),
  'PT409', 'Solo se anula el último movimiento del día: anula primero los posteriores.', 'solo se anula el último movimiento');
select throws_ok(format($$ select api.movimiento_anular(gen_random_uuid(), %L, '') $$, (:'a3'::jsonb) -> 'hecho' ->> 'id'),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'anular exige motivo');
select api.movimiento_anular(gen_random_uuid(), ((:'a3'::jsonb) -> 'hecho' ->> 'id')::uuid, 'Registrada por error') as an \gset
select is((:'an'::jsonb) ->> 'permanencia', 'DENTRO', 'anular la última salida lo devuelve al estado anterior');
select throws_ok(format($$ select api.movimiento_anular(gen_random_uuid(), %L, 'Otra vez') $$, (:'a3'::jsonb) -> 'hecho' ->> 'id'),
  'PT409', 'Ese movimiento ya estaba anulado.', 'no se anula dos veces');
select pg_temp.actuar_como_postgres();
select id as ing1 from app.hecho_asistencia where estudiante_id = :'e1' and fecha = pg_temp.hoy() and tipo = 'INGRESO' \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.movimiento_anular(gen_random_uuid(), %L, 'Error') $$, :'ing1'),
  'PT404', 'El movimiento no existe.', 'un ingreso no se anula como movimiento');

-- Fechas pasadas, hora y retraso (N-49, N-52, N-55) ------------------------------------------------------------
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e2', pg_temp.hoy() - 1, 'PUNTUAL', time '07:30');
select throws_ok(format($$ select api.movimiento_salida_temporal(gen_random_uuid(), %L, pg_temp.hoy() - 1, 'Cita', 'Director', '11:00') $$, :'e2'),
  'PT422', 'Indica la hora real del movimiento: en una fecha pasada no se usa la hora actual.', 'en una fecha pasada la hora es obligatoria');
select throws_like(format($$ select api.movimiento_salida_anticipada(gen_random_uuid(), %L, pg_temp.hoy() - 1, 'Cita', 'Director', '23:58:30') $$, :'e2'),
  'Ya es hora de salida (23:58)%', 'desde la salida regular se usa la salida regular (N-49)');
select throws_like(format($$ select api.movimiento_salida_temporal(gen_random_uuid(), %L, pg_temp.hoy() - 1, 'Cita', 'Director', '11:00', '07:00') $$, :'e2'),
  'La hora indicada es anterior al último registro del estudiante ese día (07:30).', 'la salida no puede ser anterior al ingreso');
select api.movimiento_salida_temporal(gen_random_uuid(), :'e2', pg_temp.hoy() - 1, 'Cita', 'Director', '11:00', '10:00');
select throws_like(format($$ select api.movimiento_retorno(gen_random_uuid(), %L, pg_temp.hoy() - 1, '09:00') $$, :'e2'),
  'La hora indicada es anterior al último registro del estudiante ese día (10:00).', 'el retorno no puede ser anterior a la salida');
select api.movimiento_retorno(gen_random_uuid(), :'e2', pg_temp.hoy() - 1, '11:25') as r2 \gset
select is(((:'r2'::jsonb) -> 'hecho' ->> 'minutos_retraso')::int, 25, 'el retorno guarda los minutos de retraso (N-52)');

-- Un retorno pendiente de ayer no bloquea hoy (RF-SAL-04) -------------------------------------------------------
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e3', pg_temp.hoy() - 1, 'PUNTUAL', time '07:30');
select api.movimiento_salida_temporal(gen_random_uuid(), :'e3', pg_temp.hoy() - 1, 'Cita', 'Director', '11:00', '10:00');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e3', null, 'PUNTUAL');
select is(api.movimiento_salida_temporal(gen_random_uuid(), :'e3', null, 'Cita', 'Director', '23:57') ->> 'permanencia', 'FUERA_TEMPORAL',
  'la salida temporal sin retorno de ayer no bloquea el día nuevo');
select is(pg_temp.permanencia(:'e3', pg_temp.hoy() - 1), 'FUERA_TEMPORAL', 'ayer sigue pendiente de retorno');
select is(api.movimiento_retorno(gen_random_uuid(), :'e3', pg_temp.hoy() - 1, '15:00') ->> 'permanencia', 'DENTRO',
  'el retorno tardío de un día anterior se puede registrar');

-- Bloqueos y suspensión (N-53) --------------------------------------------------------------------------------
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e4', null, 'PUNTUAL');
select api.movimiento_salida_temporal(gen_random_uuid(), :'e4', null, 'Cita', 'Director', '23:57') as t4 \gset
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e5', null, 'PUNTUAL');
select api.movimiento_salida_anticipada(gen_random_uuid(), :'e5', null, 'Malestar', 'Director');
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.bloqueo_crear(gen_random_uuid(), 'RETORNO', 'AMBOS', 'INSTITUCION', null, null, null, null, 'Simulacro') ->> 'id' as bloqueo \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.movimiento_retorno(gen_random_uuid(), %L, null) $$, :'e4'),
  'PT409', 'Operación bloqueada por la administración: Simulacro', 'el bloqueo RETORNO impide el retorno');
select throws_ok(format($$ select api.movimiento_reingreso(gen_random_uuid(), %L, null, 'Volvió', 'Director') $$, :'e5'),
  'PT409', 'Operación bloqueada por la administración: Simulacro', 'el bloqueo RETORNO impide el reingreso');
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.bloqueo_terminar(gen_random_uuid(), :'bloqueo', 'Fin del simulacro');
select api.bloqueo_crear(gen_random_uuid(), 'SALIDA', 'MANUAL', 'INSTITUCION', null, null, null, null, 'Salidas cerradas');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.movimiento_convertir_definitiva(gen_random_uuid(), %L, 'No vuelve', 'Director') $$, (:'t4'::jsonb) -> 'hecho' ->> 'id'),
  'PT409', 'Operación bloqueada por la administración: Salidas cerradas', 'el bloqueo SALIDA impide la conversión');
select api.suspension_registrar(gen_random_uuid(), :'e5', pg_temp.hoy(), pg_temp.hoy(), 'Oficio 12', 'Falta grave');
select throws_ok(format($$ select api.movimiento_reingreso(gen_random_uuid(), %L, null, 'Volvió', 'Director') $$, :'e5'),
  'PT409', 'Estudiante con suspensión activa: el reingreso no la levanta.', 'una suspensión vigente impide el reingreso');

-- Mes cerrado (N-56) --------------------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
insert into app.cierre_mensual (aula_id, mes, version, dias, resumen, cerrado_por)
values (:'a1a', date_trunc('month', pg_temp.hoy())::date, 1, '[]', '{}', :'admin');
update app.bloqueo set terminado_en = clock_timestamp(), terminado_por = :'admin', motivo_termino = 'Prueba' where terminado_en is null;
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.movimiento_retorno(gen_random_uuid(), %L, null) $$, :'e4'),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'en un mes cerrado el retorno exige motivo');
select is(api.movimiento_retorno(gen_random_uuid(), :'e4', null, null, 'Carga posterior al cierre') ->> 'permanencia', 'DENTRO',
  'en un mes cerrado el movimiento se admite con motivo (N-56)');

-- Auditoría y privilegios ----------------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion = 'movimiento.retorno'), 4, 'cada retorno queda auditado');
select is((select count(*)::int from app.auditoria where accion = 'movimiento.anular' and motivo = 'Registrada por error'), 1,
  'la anulación queda auditada con su motivo');
select ok(not has_function_privilege('anon', 'api.movimiento_retorno(uuid, uuid, date, time, text)', 'EXECUTE'), 'anon no registra movimientos');
select ok(not has_function_privilege('authenticated', 'app.preparar_movimiento(uuid, date, text, timestamptz, text)', 'EXECUTE'),
  'las piezas internas no se exponen');

select * from finish();
rollback;
