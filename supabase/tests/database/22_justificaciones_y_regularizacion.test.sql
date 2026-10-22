-- Justificaciones, regularización, presencia confirmada y anulación de ingresos
-- (RF-JUS-01/02, RF-COR-01/02/04, N-22, N-23; tabla §7.5 = E-16).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(57);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex'); $$;
create function pg_temp.estado(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select coalesce((select origen || '/' || clasificacion_final from app.estado_diario where estudiante_id = p and fecha = f), 'SIN_ESTADO'); $$;
-- Entrada a las 00:00 sin tolerancia: un QR de «ahora» es tardanza y el cierre de hoy ya se permite.
create function pg_temp.horario() returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
  values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');
end; $$;
create function pg_temp.registrar(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select pg_temp.horario();

select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.registrar('Aguilar', '71000001', :'a1a', :'inicio') as e1 \gset
select pg_temp.registrar('Benites', '71000002', :'a1a', :'inicio') as e2 \gset
select pg_temp.registrar('Cruz', '71000003', :'a1a', :'inicio') as e3 \gset
select pg_temp.registrar('Díaz', '71000004', :'a1a', :'inicio') as e4 \gset
select pg_temp.registrar('Espinoza', '71000005', :'a1a', :'inicio') as e5 \gset
select pg_temp.registrar('Flores', '71000006', :'a1a', :'inicio') as e6 \gset
select pg_temp.registrar('Gómez', '71000007', :'a1a', :'inicio') as e7 \gset
select pg_temp.registrar('Huamán', '71000008', :'a1a', :'inicio') as e8 \gset
select pg_temp.registrar('Ibáñez', '71000009', :'a1a', :'inicio') as e9 \gset
select api.credenciales_emitir(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('estudiante_id', :'e2', 'token_hash', pg_temp.h('TOKENF8E2QQQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e3', 'token_hash', pg_temp.h('TOKENF8E3QQQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e4', 'token_hash', pg_temp.h('TOKENF8E4QQQQQQQQQQQQQQQQ'))), false, null, repeat('0', 64));
-- Hoy y pasado mañana son lectivos (jornada especial); dentro de 3 días no hay clases.
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy() + 2, 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy() + 3, 'INSTITUCION', null, null, 'NO_LECTIVO', null, 'Prueba');

-- Autorización -------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.justificacion_registrar(gen_random_uuid(), %L, array[pg_temp.hoy()], 'FALTA', 'Oficio 1') $$, :'e1'),
  'PT403', null, 'un docente no registra justificaciones');
select throws_ok(format($$ select api.asistencia_regularizar(gen_random_uuid(), %L, pg_temp.hoy(), 'PUNTUAL', 'Motivo', 'Fundamento') $$, :'e1'),
  'PT403', null, 'un docente no regulariza');
select throws_ok(format($$ select api.asistencia_dia_estudiante(%L, pg_temp.hoy()) $$, :'e1'),
  'PT403', null, 'un docente no consulta el detalle de corrección');

-- Justificaciones: validación y N-22 ---------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.justificacion_registrar(gen_random_uuid(), %L, array[pg_temp.hoy()], 'TODO', 'Oficio 1') $$, :'e1'),
  'PT422', 'El alcance debe ser FALTA, TARDANZA o AMBAS.', 'el alcance se valida');
select throws_ok(format($$ select api.justificacion_registrar(gen_random_uuid(), %L, array[pg_temp.hoy()], 'FALTA', ' x ') $$, :'e1'),
  'PT422', 'Indica la referencia de la justificación (entre 3 y 200 caracteres).', 'la referencia es obligatoria');
select throws_ok(format($$ select api.justificacion_registrar(gen_random_uuid(), %L, array[pg_temp.hoy() + 3], 'FALTA', 'Oficio 1') $$, :'e1'),
  'PT422', 'Ninguna de las fechas es un día de clases del estudiante.', 'sin días exigibles no se registra');
select api.justificacion_registrar(gen_random_uuid(), :'e1', array[pg_temp.hoy() + 3, pg_temp.hoy(), pg_temp.hoy() + 2, pg_temp.hoy()],
  'FALTA', 'Descanso médico 123') as j1 \gset
select is((:'j1'::jsonb) -> 'justificacion' -> 'fechas', jsonb_build_array(pg_temp.hoy(), pg_temp.hoy() + 2),
  'se guardan solo los días exigibles, sin repetir, también futuros (N-22)');
select is((:'j1'::jsonb) -> 'omitidas' -> 0 ->> 'razon', 'NO_LECTIVO', 'los días sin clases se informan como omitidos');
select throws_ok(format($$ select api.justificacion_registrar(gen_random_uuid(), %L, array[pg_temp.hoy()], 'AMBAS', 'Otra') $$, :'e1'),
  'PT409', 'El ' || to_char(pg_temp.hoy(), 'DD/MM/YYYY') || ' ya tiene una justificación activa con ese alcance.',
  'dos justificaciones activas del mismo alcance no se superponen');
select is(pg_temp.estado(:'e1', pg_temp.hoy()), 'SIN_ESTADO', 'antes del cierre, una justificación no crea F ni J');

-- §7.5: «Ausente» manual y QR posterior → se acepta con advertencia y se clasifica por horario -----------------------
select throws_ok(format($$ select api.asistencia_regularizar(gen_random_uuid(), %L, pg_temp.hoy(), 'FALTA', 'No vino', '') $$, :'e2'),
  'PT422', 'Indica el fundamento de la regularización (entre 3 y 500 caracteres).', 'la regularización exige fundamento');
select throws_ok(format($$ select api.asistencia_regularizar(gen_random_uuid(), %L, pg_temp.hoy() + 2, 'FALTA', 'No vino', 'Lista') $$, :'e2'),
  'PT422', 'No se corrige la asistencia de fechas futuras.', 'no se regulariza el futuro');
select api.asistencia_regularizar('cccccccc-0000-0000-0000-000000000801', :'e2', pg_temp.hoy(), 'FALTA', 'No vino', 'Lista de clase') as rg \gset
select is(pg_temp.estado(:'e2', pg_temp.hoy()), 'REGULARIZACION/FALTA', '«Ausente» manual deja F antes del cierre');
select is(api.asistencia_regularizar('cccccccc-0000-0000-0000-000000000801', :'e2', pg_temp.hoy(), 'FALTA', 'No vino', 'Lista de clase'),
  :'rg'::jsonb, 'el reintento de la regularización devuelve lo mismo');
select api.asistencia_ingreso_qr(gen_random_uuid(), 'TOKENF8E2QQQQQQQQQQQQQQQQ') as qr2 \gset
select is((:'qr2'::jsonb) ->> 'resultado', 'CONFIRMADO', 'el QR posterior a un «Ausente» se acepta');
select is((:'qr2'::jsonb) ->> 'advertencia', 'REEMPLAZA_AUSENTE_MANUAL', '…con advertencia');
select is(pg_temp.estado(:'e2', pg_temp.hoy()), 'QR/TARDANZA', '…y se clasifica según el horario');
select throws_ok(format($$ select api.asistencia_regularizar(gen_random_uuid(), %L, pg_temp.hoy(), 'FALTA', 'No vino', 'Lista') $$, :'e2'),
  'PT409', 'El estudiante tiene un ingreso registrado ese día. Si fue un error, anula el ingreso.',
  'un «Ausente» no reemplaza un ingreso físico (§7.5, N-23)');

-- §7.5: «Puntual» manual y QR posterior → «ya registrado manualmente» -------------------------------------------------
select api.asistencia_regularizar(gen_random_uuid(), :'e3', pg_temp.hoy(), 'PUNTUAL', 'Estaba en el aula', 'Constatado por el auxiliar');
select is(api.asistencia_ingreso_qr(gen_random_uuid(), 'TOKENF8E3QQQQQQQQQQQQQQQQ') ->> 'resultado', 'YA_REGISTRADO_MANUALMENTE',
  'un QR después de una regularización de presencia no cambia nada');
select is(pg_temp.estado(:'e3', pg_temp.hoy()), 'REGULARIZACION/PUNTUAL', 'la regularización de presencia fija el resultado');
select throws_ok(format($$ select api.asistencia_ingreso_manual(gen_random_uuid(), %L, null, 'TARDANZA') $$, :'e3'),
  'PT409', 'El estudiante ya tiene un ingreso registrado ese día.', 'tampoco admite otro ingreso manual');
select is(api.movimiento_salida_anticipada(gen_random_uuid(), :'e3', null, 'Salió con su apoderado', 'Subdirectora') ->> 'resultado', 'CONFIRMADO',
  'la presencia regularizada permite registrar la salida');

-- §7.5: presencia confirmada sin hora → pendiente; QR posterior no cambia; regularizar la resuelve -----------------------
select api.asistencia_confirmar_presencia(gen_random_uuid(), :'e4', null, 'Lo vi en el patio') as pc \gset
select is(pg_temp.estado(:'e4', pg_temp.hoy()), 'PRESENCIA/PENDIENTE', 'la presencia confirmada queda pendiente de puntualidad');
select ok((select h ->> 'hora_observada' is null and h ->> 'tipo' = 'PRESENCIA_CONFIRMADA'
             from jsonb_array_elements((:'pc'::jsonb) -> 'hechos') h),
  'la presencia confirmada no inventa una hora observada (invariante 5)');
select is(api.asistencia_ingreso_qr(gen_random_uuid(), 'TOKENF8E4QQQQQQQQQQQQQQQQ') ->> 'resultado', 'YA_REGISTRADO_MANUALMENTE',
  'un QR después de la presencia confirmada no cambia nada');
select throws_ok(format($$ select api.asistencia_confirmar_presencia(gen_random_uuid(), %L, null) $$, :'e4'),
  'PT409', 'El estudiante ya tiene un ingreso registrado ese día.', 'no se confirma dos veces');
select api.asistencia_regularizar(gen_random_uuid(), :'e4', pg_temp.hoy(), 'TARDANZA', 'Llegó tarde', 'Cuaderno de control');
select is(pg_temp.estado(:'e4', pg_temp.hoy()), 'REGULARIZACION/TARDANZA', 'regularizar resuelve la puntualidad pendiente');

-- Preparación de otros casos antes del cierre ---------------------------------------------------------------------------
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e5', null, 'TARDANZA');
select api.asistencia_regularizar(gen_random_uuid(), :'e7', pg_temp.hoy(), 'FALTA', 'No vino', 'Lista de clase');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e8', null, 'PUNTUAL') -> 'hecho' ->> 'id' as ing8 \gset
select api.movimiento_salida_anticipada(gen_random_uuid(), :'e8', null, 'Cita médica', 'Subdirectora');
select throws_ok(format($$ select api.asistencia_regularizar(gen_random_uuid(), %L, pg_temp.hoy(), 'FALTA', 'No vino', 'Lista') $$, :'e5'),
  'PT409', null, 'un ingreso manual tampoco se reemplaza con «Ausente»');

-- Cierre: e1 (justificada por adelantado), e6 y e9 sin evidencia, e7 «Ausente» -------------------------------------------
select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', pg_temp.hoy(), :'a1a');
select pg_temp.actuar_como_postgres();
select is((select faltas || '/' || presentes from app.cierre_diario where aula_id = :'a1a'), '4/5',
  'el cierre cuenta como faltas todo resultado base F (también «Ausente» y justificadas)');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(pg_temp.estado(:'e1', pg_temp.hoy()), 'CIERRE/JUSTIFICADA', 'una justificación registrada por adelantado da J al cierre (N-22)');
select is(pg_temp.estado(:'e6', pg_temp.hoy()), 'CIERRE/FALTA', 'sin evidencia ni justificación: F del cierre');
select is(pg_temp.estado(:'e7', pg_temp.hoy()), 'REGULARIZACION/FALTA', 'el cierre no pisa un «Ausente» manual');

-- §7.5: transformación por justificación con cualquier origen ---------------------------------------------------------
select api.justificacion_registrar(gen_random_uuid(), :'e6', array[pg_temp.hoy()], 'FALTA', 'Oficio 45') -> 'justificacion' ->> 'id' as j6 \gset
select is(pg_temp.estado(:'e6', pg_temp.hoy()), 'CIERRE/JUSTIFICADA', 'F del cierre y justificación posterior: J');
select api.justificacion_registrar(gen_random_uuid(), :'e7', array[pg_temp.hoy()], 'AMBAS', 'Oficio 46');
select is(pg_temp.estado(:'e7', pg_temp.hoy()), 'REGULARIZACION/JUSTIFICADA', '«Ausente» manual y justificación posterior: J');
select api.justificacion_registrar(gen_random_uuid(), :'e5', array[pg_temp.hoy()], 'TARDANZA', 'Oficio 47');
select is(pg_temp.estado(:'e5', pg_temp.hoy()), 'MANUAL/TARDANZA_JUSTIFICADA', '«Tarde» manual y justificación de tardanza: U');
select api.justificacion_registrar(gen_random_uuid(), :'e8', array[pg_temp.hoy()], 'AMBAS', 'Oficio 48');
select is(pg_temp.estado(:'e8', pg_temp.hoy()), 'MANUAL/PUNTUAL', '«Puntual» y justificación posterior: se mantiene el puntual');

-- Anular la justificación revierte (RF-JUS-02) ---------------------------------------------------------------------------
select throws_ok(format($$ select api.justificacion_anular(gen_random_uuid(), %L, '') $$, :'j6'),
  'PT422', null, 'anular exige motivo');
select api.justificacion_anular(gen_random_uuid(), :'j6', 'Registrada por error');
select is(pg_temp.estado(:'e6', pg_temp.hoy()), 'CIERRE/FALTA', 'anular la justificación revierte la J a F');
select throws_ok(format($$ select api.justificacion_anular(gen_random_uuid(), %L, 'Otra vez') $$, :'j6'),
  'PT409', 'La justificación ya estaba anulada.', 'no se anula dos veces');

-- Regularizar J o U exige una justificación (RF-COR-01) --------------------------------------------------------------------
select throws_ok(format($$ select api.asistencia_regularizar(gen_random_uuid(), %L, pg_temp.hoy(), 'JUSTIFICADA', 'Certificado', 'Oficio') $$, :'e9'),
  'PT409', 'Para regularizar como justificada, registra antes la justificación de esa fecha.', 'J sin justificación se rechaza');
select api.asistencia_regularizar(gen_random_uuid(), :'e1', pg_temp.hoy(), 'JUSTIFICADA', 'Certificado', 'Oficio de dirección');
select is(pg_temp.estado(:'e1', pg_temp.hoy()), 'REGULARIZACION/JUSTIFICADA', 'J con justificación registrada se acepta');

-- Anular un ingreso registrado por error (N-23, RF-COR-04) -------------------------------------------------------------------
select api.asistencia_anular_ingreso('cccccccc-0000-0000-0000-000000000802', :'ing8', 'No vino: se registró al hermano') as an \gset
select is(jsonb_array_length((:'an'::jsonb) -> 'anulado' -> 'dependientes'), 1, 'la salida dependiente se anula en la misma operación');
select is(pg_temp.estado(:'e8', pg_temp.hoy()), 'CIERRE/JUSTIFICADA', 'el día vuelve a la F del cierre (aquí justificada)');
select is((select f -> 'salida' from jsonb_array_elements(api.relacion_diaria(pg_temp.hoy(), :'a1a') -> 'filas') f where f ->> 'estudiante_id' = :'e8'),
  'null'::jsonb, 'la relación diaria ya no muestra la salida anulada');
select is((select count(*)::int from jsonb_array_elements(api.asistencia_dia_estudiante(:'e8', pg_temp.hoy()) -> 'hechos') h
            where h ->> 'anulado_en' is not null), 2, 'los hechos anulados se conservan en el detalle (nada se borra)');
select throws_ok(format($$ select api.asistencia_anular_ingreso(gen_random_uuid(), %L, 'Otra vez') $$, :'ing8'),
  'PT409', 'Ese ingreso ya estaba anulado.', 'no se anula dos veces');
select is(api.asistencia_ingreso_manual(gen_random_uuid(), :'e8', null, 'TARDANZA', time '09:00') ->> 'resultado', 'CONFIRMADO',
  'tras anular, se puede registrar el ingreso correcto (índice único sin anulados)');
select is(pg_temp.estado(:'e8', pg_temp.hoy()), 'MANUAL/TARDANZA_JUSTIFICADA', 'y se vuelve a aplicar la justificación vigente');

-- Consultas, auditoría e historial -----------------------------------------------------------------------------------------------
select is(jsonb_array_length(api.justificaciones_del_estudiante(:'e6')), 1, 'la lista de justificaciones incluye las anuladas');
select is((api.justificaciones_del_estudiante(:'e6') -> 0 ->> 'estado'), 'ANULADA', '…con su estado');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.regularizacion where estudiante_id = :'e2'), 1, 'el reintento no creó otra regularización');
select ok((select anterior is null and nuevo ->> 'clasificacion_final' = 'FALTA' from app.regularizacion where estudiante_id = :'e2'),
  'la regularización guarda los valores anterior y nuevo');
select is((select count(*)::int from app.auditoria where accion = 'asistencia.regularizar' and motivo is not null), 5,
  'cada regularización queda auditada con su motivo (invariante 10)');
select is((select count(*)::int from app.auditoria where accion in ('asistencia.anular_ingreso', 'asistencia.anular_hecho')), 2,
  'la anulación del ingreso y de su salida quedan auditadas');
select ok((select count(*) > 1 from app.estado_diario_historial where estudiante_id = :'e8' and fecha = pg_temp.hoy()),
  'cada recálculo queda en el historial');

-- Periodo cerrado (invariante 11) ------------------------------------------------------------------------------------------------
update app.anio_escolar set estado = 'CERRADO' where id = :'anio';
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.asistencia_regularizar(gen_random_uuid(), %L, pg_temp.hoy(), 'PUNTUAL', 'Motivo', 'Fundamento') $$, :'e9'),
  'PT409', 'El periodo de esa fecha está cerrado: no admite cambios.', 'un periodo cerrado no admite regularizaciones');
select throws_ok(format($$ select api.justificacion_registrar(gen_random_uuid(), %L, array[pg_temp.hoy()], 'TARDANZA', 'Oficio 9') $$, :'e9'),
  'PT409', 'El periodo de esa fecha está cerrado: no admite cambios.', 'ni justificaciones');

select * from finish();
rollback;
