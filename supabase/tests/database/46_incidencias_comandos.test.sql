-- Incidencias docentes: comandos, matriz de permisos y estados (RF-INC-01 a 05, §5, Q50, N-84 a N-96).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(58);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('aux2@prueba.local', array['AUXILIAR']) as aux2 \gset
select pg_temp.crear_sesion(:'aux2') as s_aux2 \gset
select pg_temp.crear_personal('aux3@prueba.local', array['AUXILIAR']) as aux3 \gset
select pg_temp.crear_sesion(:'aux3') as s_aux3 \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset
select pg_temp.crear_personal('doc2@prueba.local', array['DOCENTE']) as doc2 \gset
select pg_temp.crear_sesion(:'doc2') as s_doc2 \gset
select pg_temp.crear_personal('admindoc@prueba.local', array['ADMIN', 'DOCENTE']) as admindoc \gset
select pg_temp.crear_sesion(:'admindoc') as s_admindoc \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.ayer() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar() - 1; $$;
create function pg_temp.huella_asistencia() returns text language sql security definer set search_path = '' as $$
  select (select count(*) from app.hecho_asistencia) || '/' || (select count(*) from app.estado_diario)
      || '/' || (select count(*) from app.estado_diario_historial); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'doc', :'a1a', 'CURSO');
select api.asignacion_docente_crear(gen_random_uuid(), :'doc2', :'a1a', 'TUTORIA');
select api.asignacion_docente_crear(gen_random_uuid(), :'admindoc', :'a1a', 'CURSO');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Salas', 'Eva', '2012-07-01', 'DNI', '70000003', :'a1b', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset
select pg_temp.actuar_como_postgres();
select pg_temp.huella_asistencia() as huella \gset

-- Quién crea (matriz §5, RF-INC-05) -------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'Arte', pg_temp.ayer(), '09:00', 'Situación', true) $$,
  :'a1a', :'e1'), 'PT403', null, 'el auxiliar no crea incidencias');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'Arte', pg_temp.ayer(), '09:00', 'Situación', true) $$,
  :'a1a', :'e1'), 'PT403', null, 'el administrador sin rol docente tampoco');
select pg_temp.actuar_como(:'admindoc', :'s_admindoc');
select lives_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'Arte', pg_temp.hoy() - 2, '09:00', 'Situación', true) $$,
  :'a1a', :'e2'), 'el administrador que también es docente con asignación sí');

-- Validaciones del caso (N-84 a N-87) -----------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'Arte', pg_temp.ayer(), '09:00', 'Situación', true) $$,
  :'a1b', :'e3'), 'PT403', null, 'solo en un aula asignada');
select throws_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L, %L]::uuid[], 'Arte', pg_temp.ayer(), '09:00', 'Situación', true) $$,
  :'a1a', :'e1', :'e3'), 'PT422', null, 'todos los estudiantes son de esa aula (N-84)');
select throws_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[]::uuid[], 'Arte', pg_temp.ayer(), '09:00', 'Situación', true) $$,
  :'a1a'), 'PT422', null, 'al menos un estudiante');
select throws_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'Arte', pg_temp.hoy() + 1, '09:00', 'Situación', true) $$,
  :'a1a', :'e1'), 'PT422', null, 'la fecha no es futura (N-85)');
select throws_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'Arte', pg_temp.hoy(), '23:59:59', 'Situación', true) $$,
  :'a1a', :'e1'), 'PT422', null, '…ni la hora de hoy');
select throws_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'Arte', pg_temp.hoy() - 8, '09:00', 'Situación', true) $$,
  :'a1a', :'e1'), 'PT422', null, 'como máximo 7 días atrás');
select lives_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'Arte', pg_temp.hoy() - 7, '09:00', 'Situación', true) $$,
  :'a1a', :'e1'), '7 días atrás se admite');
select throws_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L]::uuid[], ' ', pg_temp.ayer(), '09:00', 'Situación', true) $$,
  :'a1a', :'e1'), 'PT422', null, 'el curso es obligatorio (N-86)');
select throws_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'Arte', pg_temp.ayer(), '09:00', repeat('x', 1001), true) $$,
  :'a1a', :'e1'), 'PT422', null, 'la observación tiene como máximo 1000 caracteres');
select throws_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'Arte', pg_temp.ayer(), '09:00', 'Situación', false) $$,
  :'a1a', :'e1'), 'PT422', null, 'sin «todos» hay que elegir destinatarios');
select throws_ok(format($$ select api.incidencia_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'Arte', pg_temp.ayer(), '09:00', 'Situación', false, array[%L]::uuid[]) $$,
  :'a1a', :'e1', :'doc2'), 'PT422', null, 'los destinatarios son auxiliares activos');

-- Crear con destinatarios elegidos ---------------------------------------------------------------------------
select api.incidencia_crear(gen_random_uuid(), :'a1a', array[:'e1', :'e2']::uuid[], 'Matemática', pg_temp.ayer(), '09:15',
  '  Se retiró del aula sin permiso  ', false, array[:'aux', :'aux2']::uuid[]) as r1 \gset
select (:'r1'::jsonb) -> 'incidencia' ->> 'id' as i1 \gset
select is((:'r1'::jsonb) -> 'incidencia' ->> 'estado', 'PENDIENTE', 'nace pendiente');
select is((:'r1'::jsonb) -> 'incidencia' ->> 'observacion', 'Se retiró del aula sin permiso', 'el texto se guarda sin espacios sobrantes');
select is(jsonb_array_length((:'r1'::jsonb) -> 'incidencia' -> 'destinatarios'), 2, 'con sus dos destinatarios');
select is((select count(*)::int from jsonb_array_elements((:'r1'::jsonb) -> 'incidencia' -> 'estudiantes') x where x ? 'documento' or x ? 'dni'), 0,
  'el resumen nunca trae el documento del estudiante');
select is(jsonb_array_length((:'r1'::jsonb) -> 'advertencias'), 0, 'sin otro caso abierto no hay advertencias');

-- Posible duplicado (RF-INC-04, N-92) -----------------------------------------------------------------------
select pg_temp.actuar_como(:'doc2', :'s_doc2');
select api.incidencia_crear(gen_random_uuid(), :'a1a', array[:'e1']::uuid[], 'Tutoría', pg_temp.ayer(), '11:00', 'Otra situación', true) as r2 \gset
select (:'r2'::jsonb) -> 'incidencia' ->> 'id' as i2 \gset
select is((:'r2'::jsonb) -> 'advertencias' -> 0 ->> 'codigo', 'posible_duplicado', 'se advierte el posible duplicado de otro docente…');
select ok(not ((:'r2'::jsonb) -> 'advertencias' -> 0 ? 'incidencia_id'), '…sin revelar el caso ajeno');
select is((:'r2'::jsonb) -> 'incidencia' ->> 'estado', 'PENDIENTE', '…y sin impedirlo');

-- «Todos los auxiliares» se fija al crear (N-87) ------------------------------------------------------------
select is(jsonb_array_length((:'r2'::jsonb) -> 'incidencia' -> 'destinatarios'), 3, '«todos» guarda a los tres auxiliares activos');
select pg_temp.actuar_como_postgres();
select pg_temp.crear_personal('aux4@prueba.local', array['AUXILIAR']) as aux4 \gset
select ok(not exists (select 1 from app.incidencia_destinatario where incidencia_id = :'i2' and cuenta_id = :'aux4'),
  'un auxiliar dado de alta después no la recibe');

-- Visibilidad de los comandos ----------------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc2', :'s_doc2');
select throws_ok(format($$ select api.incidencia_cancelar(gen_random_uuid(), %L, 'No corresponde') $$, :'i1'),
  'PT404', null, 'otro docente no puede ni ver el caso ajeno');
select pg_temp.actuar_como(:'aux3', :'s_aux3');
select throws_ok(format($$ select api.incidencia_asumir(gen_random_uuid(), %L) $$, :'i1'),
  'PT404', null, 'un auxiliar que no lo recibe tampoco');

-- Editar en pendiente (N-91) ----------------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select lives_ok(format($$ select api.incidencia_editar(gen_random_uuid(), %L, array[%L]::uuid[], 'Matemática', pg_temp.ayer(), '09:20',
  'Se retiró del aula sin permiso y no volvió', false, array[%L, %L]::uuid[]) $$, :'i1', :'e1', :'aux', :'aux2'),
  'el autor edita mientras está pendiente');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.incidencia_estudiante where incidencia_id = :'i1'), 1, 'la edición cambia los estudiantes');
select is((select tipo from app.incidencia_evento where incidencia_id = :'i1' order by creado_en desc limit 1), 'EDITADA',
  'la edición queda en el historial');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.incidencia_anadir_nota(gen_random_uuid(), %L, 'Más datos') $$, :'i1'),
  'PT409', null, 'en pendiente no se añaden notas: se edita');

-- Asumir (RF-INC-02, N-88) ------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.incidencia_asumir(gen_random_uuid(), %L) $$, :'i1'), 'PT403', null,
  'el administrador que no es auxiliar no asume (N-96)');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.incidencia_asumir(gen_random_uuid(), :'i1') ->> 'estado', 'EN_ATENCION', 'un destinatario la asume');
select pg_temp.actuar_como(:'aux2', :'s_aux2');
select throws_like(format($$ select api.incidencia_asumir(gen_random_uuid(), %L) $$, :'i1'), '%ya fue asumida%',
  'el segundo recibe «ya fue asumida»');
select throws_ok(format($$ select api.incidencia_resolver(gen_random_uuid(), %L, 'Lo resolví yo') $$, :'i1'),
  'PT403', null, 'otro destinatario no la resuelve (Q50)');

-- En atención: el docente solo añade información (RF-INC-03) ---------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.incidencia_editar(gen_random_uuid(), %L, array[%L]::uuid[], 'Arte', pg_temp.ayer(), '09:20', 'Cambio', true) $$,
  :'i1', :'e1'), 'PT409', null, 'en atención ya no se edita');
select throws_ok(format($$ select api.incidencia_cancelar(gen_random_uuid(), %L, 'Ya no hace falta') $$, :'i1'),
  'PT409', null, '…ni se cancela');
select lives_ok(format($$ select api.incidencia_anadir_nota(gen_random_uuid(), %L, 'Lo vieron salir hacia el patio') $$, :'i1'),
  '…pero se añade información');

-- Reasignar (N-89) ---------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux2', :'s_aux2');
select throws_ok(format($$ select api.incidencia_reasignar(gen_random_uuid(), %L, %L, 'Cambio de turno') $$, :'i1', :'aux2'),
  'PT403', null, 'un destinatario que no es responsable no reasigna');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.incidencia_reasignar(gen_random_uuid(), %L, %L, 'Cambio de turno') $$, :'i1', :'doc2'),
  'PT422', null, 'solo a un auxiliar activo');
select throws_ok(format($$ select api.incidencia_reasignar(gen_random_uuid(), %L, %L, ' ') $$, :'i1', :'aux3'),
  'PT422', null, 'con motivo');
select is(api.incidencia_reasignar(gen_random_uuid(), :'i1', :'aux3', 'Cambio de turno') -> 'responsable' ->> 'id', :'aux3',
  'el responsable la reasigna a otro auxiliar');
select pg_temp.actuar_como_postgres();
select ok((select por_reasignacion from app.incidencia_destinatario where incidencia_id = :'i1' and cuenta_id = :'aux3'),
  'quien no era destinatario se añade por la reasignación');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.incidencia_resolver(gen_random_uuid(), %L, 'Lo resolví yo') $$, :'i1'),
  'PT403', null, 'el responsable anterior ya no la resuelve');

-- Resolver (Q50, N-90) -----------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux3', :'s_aux3');
select throws_ok(format($$ select api.incidencia_resolver(gen_random_uuid(), %L, ' ') $$, :'i1'),
  'PT422', null, 'resolver exige el resultado');
select is(api.incidencia_resolver(gen_random_uuid(), :'i1', 'Se conversó con el estudiante y su tutor') ->> 'estado', 'RESUELTA',
  'el responsable actual la resuelve');
select throws_ok(format($$ select api.incidencia_reasignar(gen_random_uuid(), %L, %L, 'Reabrir') $$, :'i1', :'aux'),
  'PT409', null, 'resuelta es final: no se reasigna');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.incidencia_anadir_nota(gen_random_uuid(), %L, 'Un dato más') $$, :'i1'),
  'PT409', null, '…ni admite notas');

-- Administrador: reasigna una pendiente (N-89), no cancela casos ajenos (N-96) --------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.incidencia_cancelar(gen_random_uuid(), %L, 'No corresponde') $$, :'i2'),
  'PT403', null, 'el administrador no cancela casos ajenos');
select is(api.incidencia_reasignar(gen_random_uuid(), :'i2', :'aux2', 'Lo atiende el auxiliar del turno') ->> 'estado', 'EN_ATENCION',
  'al reasignar una pendiente pasa a en atención con ese auxiliar');

-- Cancelar (el autor, en pendiente, con motivo) ----------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select api.incidencia_crear(gen_random_uuid(), :'a1a', array[:'e2']::uuid[], 'Arte', pg_temp.ayer(), '10:00', 'Situación', true) -> 'incidencia' ->> 'id' as i3 \gset
select throws_ok(format($$ select api.incidencia_cancelar(gen_random_uuid(), %L, ' ') $$, :'i3'),
  'PT422', null, 'cancelar exige motivo');
select is(api.incidencia_cancelar(gen_random_uuid(), :'i3', 'Me equivoqué de estudiante') ->> 'estado', 'CANCELADA', 'el autor la cancela');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.incidencia_asumir(gen_random_uuid(), %L) $$, :'i3'),
  'PT409', null, 'cancelada es final: no se asume');

-- Idempotencia, historial y auditoría --------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select gen_random_uuid() as op \gset
select api.incidencia_crear(:'op', :'a1a', array[:'e2']::uuid[], 'Arte', pg_temp.ayer(), '10:30', 'Reintento', true) -> 'incidencia' ->> 'id' as i4 \gset
select is(api.incidencia_crear(:'op', :'a1a', array[:'e2']::uuid[], 'Arte', pg_temp.ayer(), '10:30', 'Reintento', true) -> 'incidencia' ->> 'id', :'i4',
  'un reintento devuelve el mismo caso');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.incidencia where observacion = 'Reintento'), 1, '…sin duplicarlo');
select is((select array_agg(tipo order by creado_en)::text from app.incidencia_evento where incidencia_id = :'i1'),
  '{CREADA,EDITADA,ASUMIDA,NOTA,REASIGNADA,RESUELTA}', 'el historial guarda cada paso en orden');
select is((select count(*)::int from app.auditoria where entidad = 'incidencia' and entidad_id = :'i1'), 6, 'cada comando se audita');

-- Año cerrado (N-94) y asistencia intacta (RF-INC-05) ----------------------------------------------------------
update app.anio_escolar set estado = 'CERRADO' where id = :'anio';
select pg_temp.actuar_como(:'aux2', :'s_aux2');
select throws_ok(format($$ select api.incidencia_resolver(gen_random_uuid(), %L, 'Cierre tardío') $$, :'i2'),
  'PT409', null, 'en un año cerrado no se admiten cambios');
select pg_temp.actuar_como_postgres();
update app.anio_escolar set estado = 'ACTIVO' where id = :'anio';
select is(pg_temp.huella_asistencia(), :'huella', 'ningún comando de incidencias tocó la asistencia');

select * from finish();
rollback;
