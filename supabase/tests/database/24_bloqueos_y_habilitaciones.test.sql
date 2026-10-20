-- Bloqueos administrativos y habilitaciones excepcionales (RF-ORG-06, RF-ORG-07; §7.2, §7.4).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(38);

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
-- La ventana QR (00:00–00:01) ya pasó y la de salida (23:58–23:59) aún no llega: todo «ahora» queda fuera de ventana.
create function pg_temp.horario() returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
  values (time '00:00', time '00:00', 0, time '00:01', time '23:58', time '23:59', 'Prueba');
end; $$;
create function pg_temp.registrar(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;
create function pg_temp.qr(p text) returns jsonb language sql as $$ select api.asistencia_ingreso_qr(gen_random_uuid(), p); $$;
create function pg_temp.bloquear(p_op text, p_medio text, p_alcance text, p_grado int, p_aula uuid,
                                 p_desde timestamptz default null) returns uuid language sql as $$
  select (api.bloqueo_crear(gen_random_uuid(), p_op, p_medio, p_alcance, p_grado, p_aula, p_desde, null, 'Simulacro de sismo') ->> 'id')::uuid; $$;
create function pg_temp.habilitar(p_op text, p_medio text, p_alcance text, p_aula uuid) returns uuid language sql as $$
  select (api.habilitacion_crear(gen_random_uuid(), p_op, p_medio, p_alcance, null, p_aula, null,
          clock_timestamp() + interval '1 hour', 'Bus escolar averiado') ->> 'id')::uuid; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'B') ->> 'id' as a2b \gset
select pg_temp.horario();

select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.registrar('Aguilar', '73000001', :'a1a', :'inicio') as e1 \gset
select pg_temp.registrar('Benites', '73000002', :'a1a', :'inicio') as e2 \gset
select pg_temp.registrar('Cruz', '73000003', :'a1b', :'inicio') as e3 \gset
select pg_temp.registrar('Díaz', '73000004', :'a2a', :'inicio') as e4 \gset
select pg_temp.registrar('Espinoza', '73000005', :'a2a', :'inicio') as e5 \gset
select pg_temp.registrar('Flores', '73000006', :'a1a', :'inicio') as e6 \gset
select pg_temp.registrar('Gómez', '73000007', :'a2b', :'inicio') as e7 \gset
select api.credenciales_emitir(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('estudiante_id', :'e1', 'token_hash', pg_temp.h('TOKENBLQE1QQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e2', 'token_hash', pg_temp.h('TOKENBLQE2QQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e3', 'token_hash', pg_temp.h('TOKENBLQE3QQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e6', 'token_hash', pg_temp.h('TOKENBLQE6QQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e7', 'token_hash', pg_temp.h('TOKENBLQE7QQQQQQQQQQQQQQQ'))), false, null, repeat('0', 64));
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'AULA', null, :'a2b', 'NO_LECTIVO', null, 'Prueba 2.º B sin clases');

-- Autorización (Base §5: solo el administrador) ------------------------------------------------------------------
select throws_ok(format($$ select pg_temp.bloquear('INGRESO', 'AMBOS', 'AULA', null, %L) $$, :'a1a'),
  'PT403', null, 'el auxiliar no crea bloqueos');
select throws_ok(format($$ select pg_temp.habilitar('INGRESO', 'QR', 'AULA', %L) $$, :'a1a'),
  'PT403', null, 'el auxiliar no crea habilitaciones');
select is(jsonb_array_length(api.reglas_operativas_listar() -> 'bloqueos'), 0, 'el auxiliar sí consulta los bloqueos');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok($$ select api.reglas_operativas_listar() $$, 'PT403', null, 'el docente no consulta bloqueos');

-- Validación ----------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok($$ select api.bloqueo_crear(gen_random_uuid(), 'INGRESO', 'PAPEL', 'INSTITUCION', null, null, null, null, 'Motivo') $$,
  'PT422', 'El medio debe ser QR, MANUAL o AMBOS.', 'el medio se valida');
select throws_ok($$ select api.bloqueo_crear(gen_random_uuid(), 'INGRESO', 'QR', 'INSTITUCION', null, null, clock_timestamp() - interval '1 day', null, 'Motivo') $$,
  'PT422', 'El inicio no puede estar en el pasado: rige desde ahora o desde una hora futura.', 'un bloqueo no es retroactivo');
select throws_ok($$ select api.habilitacion_crear(gen_random_uuid(), 'RETORNO', 'QR', 'INSTITUCION', null, null, null, clock_timestamp() + interval '1 hour', 'Motivo') $$,
  'PT422', 'La operación debe ser INGRESO o SALIDA.', 'la habilitación solo amplía ingreso o salida');
select throws_ok($$ select api.habilitacion_crear(gen_random_uuid(), 'INGRESO', 'QR', 'INSTITUCION', null, null, null, null, 'Motivo') $$,
  'PT422', 'Indica hasta cuándo rige la habilitación.', 'la habilitación exige su fin');
select throws_ok($$ select api.bloqueo_crear(gen_random_uuid(), 'INGRESO', 'QR', 'INSTITUCION', null, null, clock_timestamp() + interval '2 hours', clock_timestamp() + interval '1 hour', 'Motivo') $$,
  'PT422', 'El fin debe ser posterior al inicio.', 'el rango se valida');

-- Habilitación (RF-ORG-07): amplía la ventana del QR --------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select pg_temp.qr('TOKENBLQE1QQQQQQQQQQQQQQQ') $$, 'PT409', null, 'fuera de la ventana QR, sin habilitación, se rechaza');
select pg_temp.actuar_como(:'admin', :'s_admin');
select pg_temp.habilitar('INGRESO', 'QR', 'AULA', :'a1a') as hab_ingreso \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.qr('TOKENBLQE1QQQQQQQQQQQQQQQ') as q1 \gset
select is((:'q1'::jsonb) ->> 'resultado', 'CONFIRMADO', 'con habilitación vigente el QR fuera de ventana se acepta');
select is(pg_temp.estado(:'e1', pg_temp.hoy()), 'QR/TARDANZA', '…y se clasifica según el horario (tardanza)');
select pg_temp.actuar_como_postgres();
select is((select habilitacion_id from app.hecho_asistencia where estudiante_id = :'e1'), :'hab_ingreso'::uuid,
  'el hecho guarda la habilitación aplicada');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select pg_temp.qr('TOKENBLQE3QQQQQQQQQQQQQQQ') $$, 'PT409', null, 'la habilitación de 1.º A no alcanza a 1.º B');

-- Habilitación de institución: no hace lectivo un día que no lo es ---------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select pg_temp.habilitar('INGRESO', 'QR', 'INSTITUCION', null) as hab_inst \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select pg_temp.qr('TOKENBLQE7QQQQQQQQQQQQQQQ') $$, 'PT409', 'Ese día no es lectivo para el aula del estudiante.',
  'una habilitación no convierte en lectivo un día sin clases');
select is(pg_temp.qr('TOKENBLQE3QQQQQQQQQQQQQQQ') ->> 'resultado', 'CONFIRMADO', 'la habilitación de institución alcanza a 1.º B');

-- Bloqueo (RF-ORG-06): siempre prevalece -------------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select pg_temp.bloquear('INGRESO', 'AMBOS', 'GRADO', 1, null) as blq_grado \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select pg_temp.qr('TOKENBLQE2QQQQQQQQQQQQQQQ') $$, 'PT409',
  'Operación bloqueada por la administración: Simulacro de sismo', 'el bloqueo prevalece sobre la habilitación');
select throws_ok(format($$ select api.asistencia_ingreso_manual(gen_random_uuid(), %L, null, 'PUNTUAL') $$, :'e2'),
  'PT409', null, 'el bloqueo de ambos medios también impide el ingreso manual');
select is(api.asistencia_ingreso_manual(gen_random_uuid(), :'e4', null, 'PUNTUAL') ->> 'resultado', 'CONFIRMADO',
  'el bloqueo del 1.er grado no afecta al 2.º');
select is(pg_temp.qr('TOKENBLQE1QQQQQQQQQQQQQQQ') ->> 'resultado', 'DUPLICADO', 'un escaneo repetido se sigue informando como duplicado');
select is(jsonb_array_length(api.relacion_diaria(pg_temp.hoy(), :'a1a') -> 'filas'), 3, 'el bloqueo no impide las consultas');

-- Bloqueo programado -----------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select pg_temp.bloquear('INGRESO', 'MANUAL', 'INSTITUCION', null, null, clock_timestamp() + interval '1 hour') as blq_futuro \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.asistencia_ingreso_manual(gen_random_uuid(), :'e5', null, 'TARDANZA') ->> 'resultado', 'CONFIRMADO',
  'un bloqueo programado no rige antes de su inicio');

-- Terminar un bloqueo --------------------------------------------------------------------------------------------------
select throws_ok(format($$ select api.bloqueo_terminar(gen_random_uuid(), %L, 'Terminó el simulacro') $$, :'blq_grado'),
  'PT403', null, 'el auxiliar no termina bloqueos');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.bloqueo_terminar(gen_random_uuid(), %L, '') $$, :'blq_grado'),
  'PT422', null, 'terminar exige motivo');
select isnt(api.bloqueo_terminar(gen_random_uuid(), :'blq_grado', 'Terminó el simulacro') ->> 'terminado_en', null, 'el bloqueo se termina');
select throws_ok(format($$ select api.bloqueo_terminar(gen_random_uuid(), %L, 'Otra vez') $$, :'blq_grado'),
  'PT409', 'Ese bloqueo ya terminó.', 'no se termina dos veces');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(pg_temp.qr('TOKENBLQE2QQQQQQQQQQQQQQQ') ->> 'resultado', 'CONFIRMADO', 'terminado el bloqueo, la habilitación vuelve a valer');

-- Salidas ------------------------------------------------------------------------------------------------------------
select throws_ok($$ select api.asistencia_salida_qr(gen_random_uuid(), 'TOKENBLQE1QQQQQQQQQQQQQQQ') $$, 'PT409',
  null, 'antes de la ventana de salida, el QR se rechaza');
select pg_temp.actuar_como(:'admin', :'s_admin');
select pg_temp.bloquear('SALIDA', 'QR', 'INSTITUCION', null, null) as blq_salida \gset
select pg_temp.habilitar('SALIDA', 'AMBOS', 'INSTITUCION', null);
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.asistencia_salida_qr(gen_random_uuid(), 'TOKENBLQE1QQQQQQQQQQQQQQQ') $$, 'PT409',
  'Operación bloqueada por la administración: Simulacro de sismo', 'el bloqueo de salida por QR prevalece sobre su habilitación');
select is(api.asistencia_salida_manual(gen_random_uuid(), :'e1', null, null, null) -> 'hecho' ->> 'tipo', 'SALIDA_REGULAR',
  'la salida manual no está bloqueada y la habilitación la vuelve regular (sin motivo)');
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.bloqueo_terminar(gen_random_uuid(), :'blq_salida', 'Fin del simulacro');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.asistencia_salida_qr(gen_random_uuid(), 'TOKENBLQE2QQQQQQQQQQQQQQQ') -> 'hecho' ->> 'tipo', 'SALIDA_REGULAR',
  'con la ventana de salida habilitada, el QR registra salida regular');

-- Anular una habilitación ------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.habilitacion_anular(gen_random_uuid(), :'hab_ingreso', 'Llegó el bus');
select api.habilitacion_anular(gen_random_uuid(), :'hab_inst', 'Llegó el bus');
select throws_ok(format($$ select api.habilitacion_anular(gen_random_uuid(), %L, 'Otra vez') $$, :'hab_ingreso'),
  'PT409', 'Esa habilitación ya terminó.', 'no se anula dos veces');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select pg_temp.qr('TOKENBLQE6QQQQQQQQQQQQQQQ') $$, 'PT409', null, 'anulada la habilitación, vuelve a regir la ventana');

-- Consulta y auditoría ---------------------------------------------------------------------------------------------------
select api.reglas_operativas_listar() as reglas \gset
select is(jsonb_array_length((:'reglas'::jsonb) -> 'bloqueos'), 3, 'la consulta muestra los bloqueos (también los terminados)');
select is(jsonb_array_length((:'reglas'::jsonb) -> 'habilitaciones'), 3, 'y las habilitaciones');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion like 'bloqueo.%' and motivo is not null), 5,
  'crear y terminar bloqueos queda auditado con motivo');
select is((select count(*)::int from app.auditoria where accion like 'habilitacion.%' and motivo is not null), 5,
  'crear y anular habilitaciones queda auditado con motivo');
select is((select count(*)::int from app.hecho_asistencia where estudiante_id = :'e2' and tipo = 'INGRESO'), 1,
  'los intentos bloqueados no crearon asistencia');

select * from finish();
rollback;
