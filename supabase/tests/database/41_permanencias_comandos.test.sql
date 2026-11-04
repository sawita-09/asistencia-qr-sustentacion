-- Permanencias autorizadas: crear, salir con permanencia, quitar, anular y
-- consultar (RF-SAL-06, N-62 a N-68, N-71).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(32);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex'); $$;
create function pg_temp.hecho(p uuid) returns app.hecho_asistencia language sql security definer set search_path = '' as $$
  select * from app.hecho_asistencia where id = p; $$;
create function pg_temp.situacion(p_lista jsonb, p_est uuid) returns text language sql as $$
  select s ->> 'estado' from jsonb_array_elements(p_lista -> 'permanencias') m, jsonb_array_elements(m -> 'situacion') s
   where s ->> 'estudiante_id' = p_est::text limit 1; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a2a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Soto', 'Mía', '2012-07-01', 'DNI', '70000003', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Torres', 'Iván', '2012-08-01', 'DNI', '70000004', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e4 \gset
select api.credenciales_emitir(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('estudiante_id', :'e2', 'token_hash', pg_temp.h('TOKENPERME2QQQQQQQQQQQQQQ'))), false, null, repeat('0', 64));
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy() - 1, 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select pg_temp.actuar_como_postgres();
-- La salida regular es 00:02–00:03: «ahora» ya pasó el fin de la salida.
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '00:01', time '00:02', time '00:03', 'Prueba de permanencias');
-- N-202: con el fin de la salida ya pasado, el ingreso manual de hoy necesita una habilitación.
insert into app.habilitacion (operacion, medio, alcance, desde, hasta, motivo, creada_por)
values ('INGRESO', 'MANUAL', 'INSTITUCION', clock_timestamp(), clock_timestamp() + interval '1 hour', 'Prueba (N-202)', :'admin');
select pg_temp.actuar_como(:'aux', :'s_aux');

-- Permisos y validaciones --------------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.permanencia_crear(gen_random_uuid(), array[%L]::uuid[], pg_temp.hoy(), null, '23:59', 'Taller', 'Director', 'Prof. Rivas') $$, :'e1'),
  'PT403', null, 'el docente no crea permanencias (N-71)');
select throws_ok($$ select api.permanencias_listar() $$, 'PT403', null, 'ni las consulta');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.permanencia_crear(gen_random_uuid(), array[]::uuid[], pg_temp.hoy(), null, '23:59', 'Taller', 'Director', 'Prof. Rivas') $$,
  'PT422', 'Elige al menos un estudiante.', 'exige estudiantes');
select throws_ok(format($$ select api.permanencia_crear(gen_random_uuid(), array[%L]::uuid[], pg_temp.hoy(), null, '23:59', 'Taller', 'Director', ' ') $$, :'e1'),
  'PT422', 'Indica el responsable de la actividad (entre 3 y 150 caracteres).', 'exige el responsable (N-68)');
select throws_ok(format($$ select api.permanencia_crear(gen_random_uuid(), array[%L]::uuid[], pg_temp.hoy() - 1, null, '23:59', 'Taller', 'Director', 'Prof. Rivas') $$, :'e1'),
  'PT422', 'Una permanencia se registra para hoy o fechas futuras.', 'no hacia atrás (N-63)');
select throws_ok(format($$ select api.permanencia_crear(gen_random_uuid(), array[%L]::uuid[], pg_temp.hoy(), pg_temp.hoy() + 31, '23:59', 'Taller', 'Director', 'Prof. Rivas') $$, :'e1'),
  'PT422', 'La permanencia dura de 1 a 31 días: revisa las fechas.', 'como máximo 31 días (N-62)');
select throws_ok(format($$ select api.permanencia_crear(gen_random_uuid(), array[%L]::uuid[], pg_temp.hoy(), null, '00:00:01', 'Taller', 'Director', 'Prof. Rivas') $$, :'e1'),
  'PT422', 'La hora límite de hoy ya pasó.', 'la hora límite de hoy no puede haber pasado');
select throws_ok(format($$ select api.permanencia_crear(gen_random_uuid(), array[%L]::uuid[], pg_temp.hoy() + 1, null, '00:01', 'Taller', 'Director', 'Prof. Rivas') $$, :'e1'),
  'PT422', 'La hora límite debe ser posterior a la hora de salida (00:02).', 'la hora límite es posterior a la salida');
select throws_ok(format($$ select api.permanencia_crear(gen_random_uuid(), array[%L]::uuid[], pg_temp.hoy(), null, '23:59', 'Taller', 'Director', 'Prof. Rivas', gen_random_uuid()) $$, :'e1'),
  'PT422', 'La cuenta del responsable no es del personal activo.', 'la cuenta opcional debe ser del personal activo');
select pg_temp.actuar_como_postgres();
update app.asignacion_estudiante set vigencia = daterange(lower(vigencia), pg_temp.hoy(), '[]') where estudiante_id = :'e3';
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_like(format($$ select api.permanencia_crear(gen_random_uuid(), array[%L]::uuid[], pg_temp.hoy(), pg_temp.hoy() + 1, '23:59', 'Taller', 'Director', 'Prof. Rivas') $$, :'e3'),
  'El estudiante EST-% no tiene aula en todas las fechas de la permanencia.', 'cada estudiante debe tener aula en todas las fechas (N-64)');

-- Crear (grupal, varias aulas) -----------------------------------------------------------------------------
select api.permanencia_crear('cccccccc-0000-0000-0000-000000000001', array[:'e1', :'e2', :'e1']::uuid[], pg_temp.hoy(), null,
  '23:59', 'Ensayo del desfile', 'Director', ' Prof. Rivas ', :'doc') as p1 \gset
select is(jsonb_array_length((:'p1'::jsonb) -> 'estudiantes'), 2, 'grupal de dos aulas, sin repetir estudiantes (N-64)');
select is((:'p1'::jsonb) ->> 'responsable', 'Prof. Rivas', 'guarda el responsable en texto');
select is((:'p1'::jsonb) -> 'responsable_cuenta' ->> 'id', :'doc', '…y la cuenta opcional (N-68)');
select is(api.permanencia_crear('cccccccc-0000-0000-0000-000000000001', array[:'e1', :'e2', :'e1']::uuid[], pg_temp.hoy(), null,
  '23:59', 'Ensayo del desfile', 'Director', ' Prof. Rivas ', :'doc'), :'p1'::jsonb, 'el reintento devuelve lo mismo (invariante 4)');

-- Salida con permanencia (N-65) ----------------------------------------------------------------------------
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', null, 'PUNTUAL');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e2', null, 'PUNTUAL');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e4', null, 'PUNTUAL');
select api.permanencias_listar() as l0 \gset
select is(pg_temp.situacion(:'l0', :'e1'), 'DENTRO', 'antes de salir figura dentro de la permanencia');
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, null, null, null) $$, :'e4'),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'sin permanencia, después del fin de salida se exige motivo');
select api.asistencia_salida_manual(gen_random_uuid(), :'e1', null, null, null) as s1 \gset
select is((:'s1'::jsonb) -> 'hecho' ->> 'tipo', 'SALIDA_REGULAR', 'con permanencia, la salida manual es regular y sin motivo');
select pg_temp.actuar_como_postgres();
select is((pg_temp.hecho(((:'s1'::jsonb) -> 'hecho' ->> 'id')::uuid)).autorizacion_id::text, (:'p1'::jsonb) ->> 'id',
  'la salida queda ligada a la permanencia');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.permanencias_listar() as l1 \gset
select is(pg_temp.situacion(:'l1', :'e1'), 'SALIO', 'la consulta muestra que ya salió');

-- Quitar a un estudiante (N-67) ----------------------------------------------------------------------------
select throws_ok(format($$ select api.permanencia_quitar_estudiante(gen_random_uuid(), %L, %L, 'No participa') $$, (:'p1'::jsonb) ->> 'id', :'e4'),
  'PT404', 'El estudiante no está en esa permanencia.', 'solo se quita a quien está incluido');
select api.permanencia_quitar_estudiante(gen_random_uuid(), ((:'p1'::jsonb) ->> 'id')::uuid, :'e2', 'No participa en el ensayo');
select throws_ok(format($$ select api.permanencia_quitar_estudiante(gen_random_uuid(), %L, %L, 'Otra vez') $$, (:'p1'::jsonb) ->> 'id', :'e2'),
  'PT409', 'El estudiante ya fue quitado de esa permanencia.', 'no se quita dos veces');
select throws_like($$ select api.asistencia_salida_qr(gen_random_uuid(), 'TOKENPERME2QQQQQQQQQQQQQQ') $$,
  'La ventana de salida terminó a las 00:03%', 'quitado, ya no lo cubre: su QR después de hora se rechaza como siempre');

-- Vencida (N-66) y anulación (N-67) ----------------------------------------------------------------------------
select api.permanencia_crear(gen_random_uuid(), array[:'e4']::uuid[], pg_temp.hoy(), null, '23:59', 'Taller de robótica', 'Director', 'Prof. Vega') as p2 \gset
select pg_temp.actuar_como_postgres();
update app.autorizacion_movimiento set hora_limite = '00:02:30' where id = ((:'p2'::jsonb) ->> 'id')::uuid;
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(pg_temp.situacion(api.permanencias_listar(), :'e4'), 'VENCIDA', 'pasada la hora límite sin salida, figura vencida');
select api.permanencia_anular(gen_random_uuid(), ((:'p1'::jsonb) ->> 'id')::uuid, 'Se suspendió el ensayo') as an \gset
select ok((:'an'::jsonb) ->> 'anulada_en' is not null, 'la permanencia queda anulada');
select throws_ok(format($$ select api.permanencia_anular(gen_random_uuid(), %L, 'Otra vez') $$, (:'p1'::jsonb) ->> 'id'),
  'PT409', 'Esa permanencia ya estaba anulada.', 'no se anula dos veces');
select pg_temp.actuar_como_postgres();
select is((pg_temp.hecho(((:'s1'::jsonb) -> 'hecho' ->> 'id')::uuid)).anulado_en, null, 'anularla no toca la salida ya registrada');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(jsonb_array_length(api.permanencias_listar() -> 'permanencias'), 1, 'la anulada ya no figura entre las vigentes');

-- Fecha pasada: sin hora no se sabe si fue después de la salida ----------------------------------------------------
select pg_temp.actuar_como_postgres();
insert into app.autorizacion_movimiento (tipo, fecha, hasta, hora_limite, motivo, autoriza, responsable, registrada_por)
values ('PERMANENCIA', pg_temp.hoy() - 1, pg_temp.hoy() - 1, '18:00', 'Taller', 'Director', 'Prof. Vega', :'aux')
returning id as p3 \gset
insert into app.autorizacion_movimiento_estudiante values (:'p3', :'e3');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e3', pg_temp.hoy() - 1, 'PUNTUAL', time '07:30');
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, pg_temp.hoy() - 1, null, null) $$, :'e3'),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'en una fecha pasada sin hora, la permanencia no se presume');
select is(api.asistencia_salida_manual(gen_random_uuid(), :'e3', pg_temp.hoy() - 1, '17:30', null) -> 'hecho' ->> 'tipo', 'SALIDA_REGULAR',
  'con la hora real dentro de la permanencia, es regular sin motivo');

-- Personal para elegir al responsable y privilegios ----------------------------------------------------------------
select is(jsonb_array_length(api.personal_referencia_listar()), 3, 'la lista del personal activo trae a las tres cuentas');
select ok(api.personal_referencia_listar() -> 0 ? 'roles' and not (api.personal_referencia_listar() -> 0 ? 'correo'),
  'solo nombres y roles (N-68)');
select ok(not has_function_privilege('anon', 'api.permanencia_crear(uuid, uuid[], date, date, time, text, text, text, uuid)', 'EXECUTE'),
  'anon no crea permanencias');

select * from finish();
rollback;
