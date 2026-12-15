-- Bandeja de casos en revisión y cambio de calendario sobre fechas con registros (RF-REV-01, §7.2).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(31);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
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
create function pg_temp.excepcion(p_anio uuid, p_alcance text, p_grado int, p_aula uuid, p_tipo text, p_hora time default null)
returns jsonb language sql as $$
  select api.calendario_excepcion_crear(gen_random_uuid(), p_anio, pg_temp.hoy(), p_alcance, p_grado, p_aula, p_tipo, p_hora, 'Prueba de calendario'); $$;
create function pg_temp.caso(p uuid) returns app.caso_revision language sql security definer set search_path = '' as $$
  select * from app.caso_revision where id = p; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
-- El año escolar cubre el año calendario entero: la prueba registra «hoy», también el 01-01 y el 31-12.
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 1), make_date(:y, 12, 31)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select pg_temp.horario();

select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.registrar('Aguilar', '74000001', :'a1a', :'inicio') as e1 \gset
select pg_temp.registrar('Benites', '74000002', :'a1b', :'inicio') as e2 \gset
select pg_temp.registrar('Cruz', '74000003', :'a2a', :'inicio') as e3 \gset
-- Tres compañeros de 1.º A sin ingreso: con 1 de 4 (menos de un tercio) el día todavía se puede
-- declarar sin clases y abre el caso (hallazgo 34: desde un tercio se rechaza; ver la 94).
select pg_temp.registrar(a, d, :'a1a', :'inicio') from (values ('Dávila', '74000004'), ('Espinoza', '74000005'),
  ('Flores', '74000006')) v(a, d);

-- Sin registros, cambiar el calendario no abre casos ---------------------------------------------------------------
select is(pg_temp.excepcion(:'anio', 'INSTITUCION', null, null, 'JORNADA_ESPECIAL') ->> 'caso_revision_id', null,
  'sin registros en la fecha no se abre caso');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', null, 'PUNTUAL');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e2', null, 'TARDANZA');

-- §7.2: cambio sobre una fecha con registros → caso, sin recalcular -----------------------------------------------------
select pg_temp.excepcion(:'anio', 'AULA', null, :'a1a', 'NO_LECTIVO') as ex1 \gset
select isnt((:'ex1'::jsonb) ->> 'caso_revision_id', null, 'declarar no lectivo un día con registros abre un caso');
select ((:'ex1'::jsonb) ->> 'caso_revision_id') as caso1 \gset
select is((pg_temp.caso(:'caso1')).tipo, 'CAMBIO_CALENDARIO', 'el caso es de cambio de calendario');
select is((pg_temp.caso(:'caso1')).aula_id, :'a1a'::uuid, 'con una sola aula afectada, el caso la identifica');
select is((pg_temp.caso(:'caso1')).desde, pg_temp.hoy(), 'el caso señala la fecha');
select is(pg_temp.estado(:'e1', pg_temp.hoy()), 'MANUAL/PUNTUAL', 'la asistencia registrada no se recalcula en silencio');
select is(pg_temp.excepcion(:'anio', 'GRADO', 2, null, 'NO_LECTIVO') ->> 'caso_revision_id', null,
  'un grado sin registros ese día no abre caso');
select is(pg_temp.excepcion(:'anio', 'AULA', null, :'a1b', 'INTERRUPCION', time '10:00') ->> 'caso_revision_id', null,
  'una interrupción (informativa) no abre caso aunque haya registros');
select is(api.calendario_excepcion_eliminar(gen_random_uuid(), ((:'ex1'::jsonb) ->> 'id')::uuid, 'Se registró por error') ->> 'tipo',
  'NO_LECTIVO', 'eliminar devuelve la excepción eliminada');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.caso_revision where tipo = 'CAMBIO_CALENDARIO'), 2,
  'eliminar una excepción sobre una fecha con registros también abre un caso');
select is((select string_agg((referencias ->> 'accion') || '/' || jsonb_array_length(referencias -> 'aulas'), ' '
                    order by referencias ->> 'accion')
            from app.caso_revision where tipo = 'CAMBIO_CALENDARIO'),
  'CREAR/1 ELIMINAR/1', 'cada caso guarda la acción y las aulas afectadas');
select is((select count(*)::int from app.auditoria where accion = 'caso_revision.abrir'), 2, 'abrir un caso queda auditado');

-- Bandeja (RF-REV-01) ------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok($$ select api.casos_revision_listar() $$, 'PT403', null, 'el docente no ve la bandeja');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.casos_revision_listar() as b \gset
select is(((:'b'::jsonb) ->> 'total')::int, 2, 'la bandeja muestra los casos abiertos');
select is((:'b'::jsonb) -> 'filas' -> 0 ->> 'id', :'caso1', 'los abiertos más antiguos primero');
select is((:'b'::jsonb) -> 'filas' -> 0 ->> 'aula', '1.º A', 'cada caso trae el nombre del aula');
select is(jsonb_array_length(api.casos_revision_listar('ABIERTO', null, 1, 0) -> 'filas'), 1, 'la bandeja se pagina');
select is((api.casos_revision_listar('ABIERTO', 'INCORPORACION_RETROACTIVA') ->> 'total')::int, 0, 'y se filtra por tipo');
select throws_ok($$ select api.casos_revision_listar('CERRADO') $$, 'PT422', null, 'el estado del filtro se valida');

-- Resolver ----------------------------------------------------------------------------------------------------------
select throws_ok(format($$ select api.caso_revision_resolver(gen_random_uuid(), %L, 'CERRADO', 'Revisado') $$, :'caso1'),
  'PT422', 'Indica si el caso queda RESUELTO o DESCARTADO.', 'el estado de la resolución se valida');
select throws_ok(format($$ select api.caso_revision_resolver(gen_random_uuid(), %L, 'RESUELTO', ' ') $$, :'caso1'),
  'PT422', null, 'resolver exige describir qué se hizo');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.caso_revision_resolver(gen_random_uuid(), %L, 'RESUELTO', 'Revisado') $$, :'caso1'),
  'PT403', null, 'el docente no resuelve casos');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.caso_revision_resolver('eeeeeeee-0000-0000-0000-000000000b01', :'caso1', 'RESUELTO',
  'Se confirmó con dirección que hubo clases; la excepción se eliminó.') as r1 \gset
select is((:'r1'::jsonb) ->> 'estado', 'RESUELTO', 'el caso queda resuelto');
select is((:'r1'::jsonb) ->> 'resuelto_por', 'Nombre Apellido Prueba', '…con quién lo resolvió');
select is(api.caso_revision_resolver('eeeeeeee-0000-0000-0000-000000000b01', :'caso1', 'RESUELTO',
  'Se confirmó con dirección que hubo clases; la excepción se eliminó.'), :'r1'::jsonb, 'el reintento devuelve lo mismo');
select throws_ok(format($$ select api.caso_revision_resolver(gen_random_uuid(), %L, 'DESCARTADO', 'Otra vez') $$, :'caso1'),
  'PT409', 'Ese caso ya fue atendido.', 'un caso atendido no se vuelve a resolver');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.caso_revision_resolver(gen_random_uuid(), ((:'b'::jsonb) -> 'filas' -> 1 ->> 'id')::uuid, 'DESCARTADO',
  'Duplicado del caso anterior.') ->> 'estado', 'DESCARTADO', 'el administrador también puede descartar');
select is((api.casos_revision_listar() ->> 'abiertos')::int, 0, 'ya no quedan casos abiertos');
select is((api.casos_revision_listar('RESUELTO') ->> 'total')::int, 1, 'los resueltos se consultan aparte');
select is((api.casos_revision_listar(null) ->> 'total')::int, 2, 'sin filtro de estado se ven todos');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion = 'caso_revision.resolver' and motivo is not null), 2,
  'cada resolución queda auditada con su texto');

select * from finish();
rollback;
