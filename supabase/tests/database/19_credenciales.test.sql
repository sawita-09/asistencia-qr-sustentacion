-- Credenciales (RF-QR-01 a RF-QR-05, invariante 14, Base §5 y §6.5).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(34);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutor@prueba.local', array['DOCENTE']) as tutor \gset
select pg_temp.crear_sesion(:'tutor') as s_tutor \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date
language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.h(p text) returns text
language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex'); $$;
create function pg_temp.items(variadic p jsonb[]) returns jsonb
language sql as $$ select to_jsonb(p); $$;
create function pg_temp.codigo(p uuid) returns text
language sql security definer set search_path = '' as $$ select codigo from app.estudiante where id = p; $$;

-- Año que cubre hoy, aulas, tutor de 1.º A y dos estudiantes -----------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tutor', :'a1a', 'TUTORIA');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Soto', 'Mía', '2012-07-01', 'DNI', '70000003', :'a1b', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset
select repeat('0', 64) as huella \gset

-- Validaciones -------------------------------------------------------------------------------------
select throws_ok(
  format($$ select api.credenciales_emitir(gen_random_uuid(), '[]', false, null, %L) $$, :'huella'),
  'PT422', 'Indica al menos un estudiante.', 'sin estudiantes no se emite');
select throws_ok(
  format($$ select api.credenciales_emitir(gen_random_uuid(), pg_temp.items(jsonb_build_object('estudiante_id', %L, 'token_hash', pg_temp.h('T1'))), false, null, 'mala') $$, :'e1'),
  'PT422', 'La huella del lote no es válida.', 'la huella del lote se valida');
select throws_ok(
  format($$ select api.credenciales_emitir(gen_random_uuid(), pg_temp.items(jsonb_build_object('estudiante_id', %L, 'token_hash', 'abc')), false, null, %L) $$, :'e1', :'huella'),
  'PT422', 'Las huellas de los tokens no son válidas o se repiten.', 'una huella de token mal formada se rechaza');
select throws_ok(
  format($$ select api.credenciales_emitir(gen_random_uuid(), pg_temp.items(jsonb_build_object('estudiante_id', %L, 'token_hash', pg_temp.h('T1')), jsonb_build_object('estudiante_id', %L, 'token_hash', pg_temp.h('T1'))), false, null, %L) $$, :'e1', :'e2', :'huella'),
  'PT422', 'Las huellas de los tokens no son válidas o se repiten.', 'dos tokens iguales se rechazan');
select throws_ok(
  format($$ select api.credenciales_emitir(gen_random_uuid(), pg_temp.items(jsonb_build_object('estudiante_id', %L, 'token_hash', pg_temp.h('T1')), jsonb_build_object('estudiante_id', %L, 'token_hash', pg_temp.h('T2'))), false, null, %L) $$, :'e1', :'e1', :'huella'),
  'PT422', 'Un estudiante aparece más de una vez.', 'un estudiante repetido se rechaza');
select throws_ok(
  format($$ select api.credenciales_emitir(gen_random_uuid(), pg_temp.items(jsonb_build_object('estudiante_id', gen_random_uuid(), 'token_hash', pg_temp.h('T1'))), false, null, %L) $$, :'huella'),
  'PT404', 'Uno de los estudiantes no existe.', 'un estudiante inexistente se rechaza');
select throws_ok(
  format($$ select api.credenciales_emitir(gen_random_uuid(), pg_temp.items(jsonb_build_object('estudiante_id', %L, 'token_hash', pg_temp.h('T1'))), true, '', %L) $$, :'e1', :'huella'),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'la reposición exige motivo');

-- Autorización por ámbito (§5) --------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(
  format($$ select api.credenciales_emitir(gen_random_uuid(), pg_temp.items(jsonb_build_object('estudiante_id', %L, 'token_hash', pg_temp.h('T1'))), false, null, %L) $$, :'e1', :'huella'),
  'PT403', 'Solo puedes gestionar los carnets de tus aulas de tutoría.', 'un docente sin tutoría no emite');
select throws_ok(format($$ select api.credenciales_listar(%L) $$, :'a1a'), 'PT403', null, 'un docente sin tutoría no lista carnets');
select pg_temp.actuar_como(:'tutor', :'s_tutor');
select throws_ok(
  format($$ select api.credenciales_emitir(gen_random_uuid(), pg_temp.items(jsonb_build_object('estudiante_id', %L, 'token_hash', pg_temp.h('T3'))), false, null, %L) $$, :'e3', :'huella'),
  'PT403', 'Solo puedes gestionar los carnets de tus aulas de tutoría.', 'el tutor no emite para otra aula');
select api.credenciales_emitir('cccccccc-0000-0000-0000-000000000301',
  pg_temp.items(jsonb_build_object('estudiante_id', :'e2', 'token_hash', pg_temp.h('TOKENE2QQQQQQQQQQQQQQQQQQ'))), false, null, :'huella') as lote_tutor \gset
select is((:'lote_tutor'::jsonb) ->> 'tipo', 'EMISION', 'el tutor emite en su aula de tutoría');

-- Emisión (RF-QR-03) --------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.credenciales_emitir('cccccccc-0000-0000-0000-000000000302',
  pg_temp.items(jsonb_build_object('estudiante_id', :'e1', 'token_hash', pg_temp.h('TOKENE1QQQQQQQQQQQQQQQQQQ'))), false, null, pg_temp.h('lote1')) as lote1 \gset
select is((:'lote1'::jsonb) -> 'emitidas' -> 0 ->> 'apellidos', 'Quispe', 'la emisión devuelve los datos del carnet');
select is((:'lote1'::jsonb) -> 'emitidas' -> 0 ->> 'aula_id', :'a1a', 'el carnet conoce el aula actual para el PDF por aula');
select ok(not ((:'lote1'::jsonb) -> 'emitidas' -> 0 ? 'documento'), 'el carnet no lleva documento (RF-QR-02)');
select is((:'lote1'::jsonb) -> 'institucion' ->> 'nombre_ie', 'ALFONSO UGARTE', 'el carnet lleva la institución');
select is(
  api.credenciales_emitir('cccccccc-0000-0000-0000-000000000302',
    pg_temp.items(jsonb_build_object('estudiante_id', :'e1', 'token_hash', pg_temp.h('OTROTOKENQQQQQQQQQQQQQQQQ'))), false, null, pg_temp.h('lote-reintento')),
  :'lote1'::jsonb,
  'el reintento (con tokens nuevos) devuelve el lote anterior sin emitir otra vez');
select throws_ok(
  format($$ select api.credenciales_emitir(gen_random_uuid(), pg_temp.items(jsonb_build_object('estudiante_id', %L, 'token_hash', pg_temp.h('T9'))), false, null, %L) $$, :'e1', :'huella'),
  'PT409', 'Uno de los estudiantes ya tiene un carnet activo. Usa la reposición para reemplazarlo.',
  'no se emite un segundo carnet activo');
select pg_temp.actuar_como_postgres();
select throws_ok(
  format($$ insert into app.credencial (estudiante_id, token_hash, lote_id, emitida_por)
            values (%L, repeat('1', 64), (select id from app.lote_credencial limit 1), %L) $$, :'e1', :'aux'),
  '23505', null, 'el índice único impide dos activas aunque se evite la RPC (invariante 14)');

-- Resolver (RF-QR-05) ---------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.credencial_resolver(' tokene1qqqqqqqqqqqqqqqqqq ') -> 'estudiante' ->> 'codigo', pg_temp.codigo(:'e1'),
  'un token válido resuelve al estudiante (se normaliza a mayúsculas y sin espacios)');
select is((api.credencial_resolver('TOKENE1QQQQQQQQQQQQQQQQQQ') -> 'estudiante') ? 'documento', false, 'resolver no expone el documento');
select throws_ok($$ select api.credencial_resolver('NOEXISTE1234567890ABCDE') $$, 'PT404',
  'El código QR no corresponde a ningún carnet.', 'un token desconocido no revela nada');
select pg_temp.actuar_como(:'tutor', :'s_tutor');
select throws_ok($$ select api.credencial_resolver('TOKENE1QQQQQQQQQQQQQQQQQQ') $$, 'PT403', null, 'un docente no resuelve tokens (solo ADMIN y AUXILIAR)');

-- Reposición (RF-QR-04) ---------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.credenciales_emitir(gen_random_uuid(),
  pg_temp.items(jsonb_build_object('estudiante_id', :'e1', 'token_hash', pg_temp.h('TOKENE1BQQQQQQQQQQQQQQQQQ'))), true, 'Carnet extraviado', pg_temp.h('lote2')) as lote2 \gset
select is((:'lote2'::jsonb) ->> 'tipo', 'REPOSICION', 'la reposición genera un lote de reposición');
select throws_ok($$ select api.credencial_resolver('TOKENE1QQQQQQQQQQQQQQQQQQ') $$, 'PT409',
  'Este carnet fue repuesto y ya no es válido.', 'el carnet repuesto deja de valer');
select is(api.credencial_resolver('TOKENE1BQQQQQQQQQQQQQQQQQ') -> 'estudiante' ->> 'id', :'e1', 'el carnet nuevo vale');
select pg_temp.actuar_como_postgres();
select results_eq(
  format($$ select estado, motivo_revocacion from app.credencial where estudiante_id = %L order by emitida_en $$, :'e1'),
  $$ values ('REVOCADA'::text, 'Carnet extraviado'::text), ('ACTIVA'::text, null::text) $$,
  'la anterior queda revocada con motivo y solo la nueva está activa');
select is(
  (select count(*)::int from app.auditoria where accion = 'credencial.reponer' and antes is not null and motivo = 'Carnet extraviado'),
  1, 'la reposición queda auditada con la credencial anterior y el motivo');
select is(
  (select credencial_anterior_id is not null from app.credencial where estudiante_id = :'e1' and estado = 'ACTIVA'),
  true, 'la credencial nueva enlaza a la que reemplaza');

-- Listado e historial ---------------------------------------------------------------------------------
select pg_temp.actuar_como(:'tutor', :'s_tutor');
select is(jsonb_array_length(api.credenciales_listar(:'a1a') -> 'filas'), 2, 'el tutor lista los estudiantes de su aula');
select is((api.credenciales_listar(:'a1a') -> 'filas' -> 0 ->> 'total_emitidas')::int, 2, 'el listado cuenta las emisiones de cada estudiante');
select is(jsonb_array_length(api.credencial_historial(:'e1')), 2, 'el historial muestra todas las credenciales');
select throws_ok(format($$ select api.credencial_historial(%L) $$, :'e3'), 'PT403', null, 'el tutor no ve el historial de otra aula');

-- Estudiante retirado -----------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
update app.asignacion_estudiante set vigencia = daterange(lower(vigencia), pg_temp.hoy() - 1, '[]') where estudiante_id = :'e3';
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(
  format($$ select api.credenciales_emitir(gen_random_uuid(), pg_temp.items(jsonb_build_object('estudiante_id', %L, 'token_hash', pg_temp.h('T5'))), false, null, %L) $$, :'e3', :'huella'),
  'PT409', 'Uno de los estudiantes no tiene asignación vigente ni próxima: no se le emite carnet.',
  'a un estudiante retirado no se le emite carnet');
select ok(not has_function_privilege('anon', 'api.credencial_resolver(text)', 'EXECUTE'), 'no hay consulta pública de tokens');

select * from finish();
rollback;
