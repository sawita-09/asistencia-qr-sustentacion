-- Suspensiones individuales y deshacer el cierre diario
-- (RF-SUS-01 a 04, RF-ASI-13, N-24; E-23 y la fila «se deshace el cierre» de §7.5).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(45);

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
create function pg_temp.horario() returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
  values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');
end; $$;
create function pg_temp.registrar(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;
create function pg_temp.suspender(p_est uuid, p_desde date, p_hasta date) returns jsonb language sql as $$
  select api.suspension_registrar(gen_random_uuid(), p_est, p_desde, p_hasta, 'Resolución 12-2026', 'Falta grave al reglamento'); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select pg_temp.horario();

select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.registrar('Aguilar', '72000001', :'a1a', :'inicio') as e1 \gset
select pg_temp.registrar('Benites', '72000002', :'a1a', :'inicio') as e2 \gset
select pg_temp.registrar('Cruz', '72000003', :'a1a', :'inicio') as e3 \gset
select pg_temp.registrar('Díaz', '72000004', :'a1a', :'inicio') as e4 \gset
select pg_temp.registrar('Espinoza', '72000005', :'a1a', :'inicio') as e5 \gset
select pg_temp.registrar('Flores', '72000006', :'a1a', :'inicio') as e6 \gset
select api.credenciales_emitir(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('estudiante_id', :'e1', 'token_hash', pg_temp.h('TOKENSUSE1QQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e2', 'token_hash', pg_temp.h('TOKENSUSE2QQQQQQQQQQQQQQQ'))), false, null, repeat('0', 64));
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');

-- Registro y validación (RF-SUS-01) ----------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select pg_temp.suspender(%L, pg_temp.hoy(), pg_temp.hoy() + 5) $$, :'e1'),
  'PT403', null, 'un docente no registra suspensiones');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.suspension_registrar(gen_random_uuid(), %L, pg_temp.hoy(), pg_temp.hoy(), 'x', 'Motivo válido') $$, :'e1'),
  'PT422', 'Indica la referencia de la suspensión (entre 3 y 200 caracteres).', 'la referencia es obligatoria');
select throws_ok(format($$ select pg_temp.suspender(%L, pg_temp.hoy() + 2, pg_temp.hoy()) $$, :'e1'),
  'PT422', 'Indica las fechas de inicio y fin de la suspensión (el fin no puede ser anterior).', 'el rango se valida');
select pg_temp.suspender(:'e1', pg_temp.hoy(), pg_temp.hoy() + 5) as s1 \gset
select is((:'s1'::jsonb) ->> 'caso_revision_id', null, 'sin presencia registrada no se abre caso');
select (:'s1'::jsonb) -> 'suspension' ->> 'id' as sus1 \gset
select throws_ok(format($$ select pg_temp.suspender(%L, pg_temp.hoy() + 3, pg_temp.hoy() + 10) $$, :'e1'),
  'PT409', null, 'dos suspensiones del mismo estudiante no se superponen');

-- RF-SUS-02: el ingreso se rechaza, se audita y no crea asistencia ------------------------------------------------
select api.asistencia_ingreso_qr('dddddddd-0000-0000-0000-000000000901', 'TOKENSUSE1QQQQQQQQQQQQQQQ') as qr1 \gset
select is((:'qr1'::jsonb) ->> 'resultado', 'RECHAZADO', 'el QR de un estudiante suspendido se rechaza');
select is((:'qr1'::jsonb) -> 'rechazo' ->> 'mensaje', 'Estudiante con suspensión activa', '…con el mensaje de la Base');
select is((:'qr1'::jsonb) -> 'hecho', 'null'::jsonb, '…sin crear un hecho');
select is(api.asistencia_ingreso_qr('dddddddd-0000-0000-0000-000000000901', 'TOKENSUSE1QQQQQQQQQQQQQQQ'), :'qr1'::jsonb,
  'el reintento devuelve el mismo rechazo');
select is(api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', null, 'PUNTUAL') ->> 'resultado', 'RECHAZADO',
  'el ingreso manual también se rechaza');
select throws_ok(format($$ select api.asistencia_confirmar_presencia(gen_random_uuid(), %L, null) $$, :'e1'),
  'PT409', null, 'no se confirma presencia de un estudiante suspendido');
select throws_ok(format($$ select api.asistencia_regularizar(gen_random_uuid(), %L, pg_temp.hoy(), 'PUNTUAL', 'Estaba', 'Lista') $$, :'e1'),
  'PT409', null, 'ni se regulariza su presencia');
select api.asistencia_regularizar(gen_random_uuid(), :'e1', pg_temp.hoy(), 'FALTA', 'Suspendido', 'Resolución 12-2026');
select is(pg_temp.estado(:'e1', pg_temp.hoy()), 'REGULARIZACION/FALTA', 'regularizar como falta sí se permite');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.hecho_asistencia where estudiante_id = :'e1'), 0, 'los rechazos no crearon asistencia');
select is((select count(*)::int from app.auditoria where accion = 'asistencia.ingreso_rechazado'), 2,
  'cada intento rechazado queda auditado (el reintento no duplica)');

-- RF-SUS-04, N-24: excepción autorizada por el administrador ------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.suspension_autorizar_excepcion(gen_random_uuid(), %L, pg_temp.hoy(), 'Examen') $$, :'sus1'),
  'PT403', null, 'el auxiliar no autoriza excepciones');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.suspension_autorizar_excepcion(gen_random_uuid(), %L, pg_temp.hoy() + 6, 'Examen') $$, :'sus1'),
  'PT422', 'La fecha debe estar dentro de la suspensión vigente.', 'la excepción debe caer dentro de la suspensión');
select api.suspension_autorizar_excepcion(gen_random_uuid(), :'sus1', pg_temp.hoy(), 'Rinde examen bimestral');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_ingreso_qr(gen_random_uuid(), 'TOKENSUSE1QQQQQQQQQQQQQQQ') as qr1b \gset
select is((:'qr1b'::jsonb) ->> 'resultado', 'CONFIRMADO', 'con excepción autorizada el estudiante ingresa');
select is((:'qr1b'::jsonb) ->> 'advertencia', 'REEMPLAZA_AUSENTE_MANUAL', '…y el ingreso reemplaza su «Ausente» con advertencia');
select is(jsonb_array_length(api.suspensiones_del_estudiante(:'e1') -> 0 -> 'excepciones'), 1, 'la consulta muestra la excepción');

-- RF-SUS-03: suspensión sobre un día con presencia → caso en revisión, sin cambios ---------------------------------------
select api.asistencia_ingreso_qr(gen_random_uuid(), 'TOKENSUSE2QQQQQQQQQQQQQQQ');
select pg_temp.suspender(:'e2', pg_temp.hoy(), pg_temp.hoy() + 1) as s2 \gset
select isnt((:'s2'::jsonb) ->> 'caso_revision_id', null, 'una suspensión sobre un día con presencia abre un caso en revisión');
select is(pg_temp.estado(:'e2', pg_temp.hoy()), 'QR/TARDANZA', '…y no cambia la asistencia registrada');
select pg_temp.actuar_como_postgres();
select is((select tipo from app.caso_revision where id = ((:'s2'::jsonb) ->> 'caso_revision_id')::uuid), 'SUSPENSION_RETROACTIVA',
  'el caso es de suspensión retroactiva');

-- E-23: suspendido sin ingreso → F; con justificación → J (que no levanta la suspensión) -----------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.suspender(:'e3', pg_temp.hoy(), pg_temp.hoy() + 2);
select pg_temp.suspender(:'e4', pg_temp.hoy(), pg_temp.hoy() + 2);
select api.justificacion_registrar(gen_random_uuid(), :'e4', array[pg_temp.hoy()], 'FALTA', 'Constancia 7');
select is(api.asistencia_ingreso_manual(gen_random_uuid(), :'e4', null, 'PUNTUAL') ->> 'resultado', 'RECHAZADO',
  'la justificación no levanta la suspensión');

-- Levantar (solo administrador) -------------------------------------------------------------------------------------
select pg_temp.suspender(:'e5', pg_temp.hoy(), pg_temp.hoy() + 5) -> 'suspension' ->> 'id' as sus5 \gset
select throws_ok(format($$ select api.suspension_levantar(gen_random_uuid(), %L, pg_temp.hoy(), 'Apelación') $$, :'sus5'),
  'PT403', null, 'el auxiliar no levanta suspensiones');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.suspension_levantar(gen_random_uuid(), %L, pg_temp.hoy() + 9, 'Apelación') $$, :'sus5'),
  'PT422', null, 'la fecha de levantamiento debe estar dentro de la suspensión');
select is(api.suspension_levantar(gen_random_uuid(), :'sus5', pg_temp.hoy(), 'Apelación aceptada') -> 'suspension' ->> 'hasta_efectivo',
  (pg_temp.hoy() - 1)::text, 'levantada desde hoy, deja de regir hoy');
select throws_ok(format($$ select api.suspension_levantar(gen_random_uuid(), %L, pg_temp.hoy(), 'Otra vez') $$, :'sus5'),
  'PT409', 'La suspensión ya fue levantada.', 'no se levanta dos veces');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.asistencia_ingreso_manual(gen_random_uuid(), :'e5', null, 'PUNTUAL') ->> 'resultado', 'CONFIRMADO',
  'tras levantarla, el estudiante ingresa');

-- Cierre (E-23) --------------------------------------------------------------------------------------------------------
select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', pg_temp.hoy(), :'a1a');
select is(pg_temp.estado(:'e3', pg_temp.hoy()), 'CIERRE/FALTA', 'suspendido sin ingreso ni justificación: F (E-23)');
select is(pg_temp.estado(:'e4', pg_temp.hoy()), 'CIERRE/JUSTIFICADA', 'suspendido con justificación: J (E-23)');

-- Deshacer el cierre (RF-ASI-13) ---------------------------------------------------------------------------------------
select throws_ok(format($$ select api.cierre_diario_deshacer(gen_random_uuid(), %L, pg_temp.hoy(), 'Se cerró antes de tiempo') $$, :'a1a'),
  'PT403', null, 'el auxiliar no deshace cierres');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.cierre_diario_deshacer(gen_random_uuid(), %L, pg_temp.hoy(), '') $$, :'a1a'),
  'PT422', null, 'deshacer exige motivo');
select api.cierre_diario_deshacer('dddddddd-0000-0000-0000-000000000902', :'a1a', pg_temp.hoy(), 'Se cerró antes de tiempo') as dc \gset
select is(((:'dc'::jsonb) ->> 'revertidos')::int, 3, 'vuelven a pendiente las tres F o J derivadas del cierre');
select is((:'dc'::jsonb) ->> 'estado', 'LISTA', 'el aula queda lista para cerrarse otra vez');
select is(api.cierre_diario_deshacer('dddddddd-0000-0000-0000-000000000902', :'a1a', pg_temp.hoy(), 'Se cerró antes de tiempo'),
  :'dc'::jsonb, 'el reintento devuelve el mismo resultado');
select is(pg_temp.estado(:'e3', pg_temp.hoy()) || ' ' || pg_temp.estado(:'e4', pg_temp.hoy()), 'SIN_ESTADO SIN_ESTADO',
  'la F y la J del cierre vuelven a pendiente');
select is(pg_temp.estado(:'e1', pg_temp.hoy()) || ' ' || pg_temp.estado(:'e5', pg_temp.hoy()), 'QR/TARDANZA MANUAL/PUNTUAL',
  'los ingresos registrados no cambian');
select is((select (f ->> 'cerrada')::boolean from jsonb_array_elements(api.relacion_diaria(pg_temp.hoy(), :'a1a') -> 'aulas') f), false,
  'la relación diaria muestra el aula sin cerrar');
select throws_ok(format($$ select api.cierre_diario_deshacer(gen_random_uuid(), %L, pg_temp.hoy(), 'Otra vez') $$, :'a1a'),
  'PT409', 'El aula no tiene un cierre vigente en esa fecha.', 'no se deshace un cierre inexistente');
select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', pg_temp.hoy(), :'a1a');
select is(pg_temp.estado(:'e3', pg_temp.hoy()), 'CIERRE/FALTA', 'se puede volver a cerrar');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int || '/' || count(*) filter (where deshecho_en is null)::int from app.cierre_diario where aula_id = :'a1a'), '2/1',
  'el cierre deshecho se conserva marcado; solo uno vigente');
select is((select count(*)::int from app.auditoria where accion = 'cierre_diario.deshacer' and motivo is not null), 1,
  'deshacer queda auditado con su motivo');
select is((select count(*)::int from app.auditoria where accion in ('suspension.registrar', 'suspension.levantar', 'suspension.excepcion')), 7,
  'registrar, levantar y autorizar excepciones quedan auditados');

-- Periodo cerrado ---------------------------------------------------------------------------------------------------
update app.anio_escolar set estado = 'CERRADO' where id = :'anio';
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.cierre_diario_deshacer(gen_random_uuid(), %L, pg_temp.hoy(), 'Corrección') $$, :'a1a'),
  'PT409', 'El periodo de esa fecha está cerrado: no admite cambios.', 'no se deshace un cierre en un periodo cerrado');

select * from finish();
rollback;
