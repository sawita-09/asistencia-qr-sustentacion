-- Calendario escolar: patrón semanal, excepciones y precedencia (RF-ORG-03, Base §7.2).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(28);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

-- Ayudante (propiedad de postgres) para leer la función interna desde cualquier rol.
create function pg_temp.dia(p_aula uuid, p_fecha date) returns text
language sql security definer set search_path = '' as $$
  select (lectivo::text || '/' || origen || '/' || coalesce(tipo, '-')) from app.dia_escolar(p_aula, p_fecha);
$$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select api.anio_crear(gen_random_uuid(), 2026, '2026-03-16', '2026-12-18') ->> 'id' as anio \gset
select api.anio_crear(gen_random_uuid(), 2027, '2027-03-15', '2027-12-17') ->> 'id' as anio27 \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select api.aula_crear(gen_random_uuid(), :'anio27', 1, 'A') ->> 'id' as a27 \gset

-- Patrón base ------------------------------------------------------------------------------------
select is(pg_temp.dia(:'a1a', '2026-04-06'), 'true/PATRON/-', 'un lunes dentro del año es lectivo por el patrón');
select is(pg_temp.dia(:'a1a', '2026-04-04'), 'false/PATRON/-', 'un sábado no es lectivo por el patrón');
select is(pg_temp.dia(:'a1a', '2026-01-05'), 'false/FUERA_DEL_ANIO/-', 'una fecha anterior al inicio no es lectiva');
select is(pg_temp.dia(:'a1a', '2026-12-18'), 'true/PATRON/-', 'el último día del año (viernes) es lectivo');
select is(pg_temp.dia(gen_random_uuid(), '2026-04-06'), 'false/FUERA_DEL_ANIO/-', 'un aula inexistente nunca es lectiva');

-- Validaciones de la RPC -------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(
  format($$ select api.calendario_excepcion_crear(gen_random_uuid(), %L, '2026-04-06', 'INSTITUCION', null, null, 'NO_LECTIVO', null, 'Feriado') $$, :'anio'),
  'PT403', 'No tienes permiso para realizar esta operación.', 'un docente no configura el calendario');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(
  format($$ select api.calendario_excepcion_crear(gen_random_uuid(), %L, '2026-04-06', 'INSTITUCION', null, null, 'NO_LECTIVO', null, '') $$, :'anio'),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'toda excepción lleva motivo');
select throws_ok(
  format($$ select api.calendario_excepcion_crear(gen_random_uuid(), %L, '2026-01-05', 'INSTITUCION', null, null, 'NO_LECTIVO', null, 'Fuera') $$, :'anio'),
  'PT422', 'La fecha debe estar dentro del año escolar.', 'la fecha debe estar dentro del año');
select throws_ok(
  format($$ select api.calendario_excepcion_crear(gen_random_uuid(), %L, '2026-04-07', 'INSTITUCION', null, null, 'INTERRUPCION', null, 'Sin hora') $$, :'anio'),
  'PT422', 'La interrupción lleva hora; los demás tipos, no.', 'la interrupción exige hora');
select throws_ok(
  format($$ select api.calendario_excepcion_crear(gen_random_uuid(), %L, '2026-04-07', 'AULA', null, %L, 'NO_LECTIVO', null, 'Otro año') $$, :'anio', :'a27'),
  'PT422', 'El aula no pertenece a ese año escolar.', 'el aula debe ser del año indicado');
select throws_ok(
  format($$ select api.calendario_excepcion_crear(gen_random_uuid(), %L, '2026-04-07', 'GRADO', 9, null, 'NO_LECTIVO', null, 'Grado') $$, :'anio'),
  'PT422', 'El grado debe estar entre 1 y 5.', 'el grado debe existir');

-- Precedencia aula > grado > institución > patrón ------------------------------------------------
select api.calendario_excepcion_crear('cccccccc-0000-0000-0000-000000000101', :'anio', '2026-04-06', 'INSTITUCION', null, null, 'NO_LECTIVO', null, 'Feriado local') as inst \gset
select is(pg_temp.dia(:'a1a', '2026-04-06'), 'false/EXCEPCION_INSTITUCION/NO_LECTIVO', 'la excepción institucional vence al patrón');
select is(
  api.calendario_excepcion_crear('cccccccc-0000-0000-0000-000000000101', :'anio', '2026-04-06', 'INSTITUCION', null, null, 'NO_LECTIVO', null, 'Feriado local'),
  :'inst'::jsonb, 'el reintento devuelve la misma excepción');
select throws_ok(
  format($$ select api.calendario_excepcion_crear(gen_random_uuid(), %L, '2026-04-06', 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Otra') $$, :'anio'),
  'PT409', 'Ya existe una regla con el mismo alcance para esa fecha. Elimínala antes de crear otra.',
  'dos reglas de la misma prioridad para la misma fecha se rechazan');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', '2026-04-06', 'GRADO', 1, null, 'JORNADA_ESPECIAL', null, 'Primero sí tiene clases');
select is(pg_temp.dia(:'a1a', '2026-04-06'), 'true/EXCEPCION_GRADO/JORNADA_ESPECIAL', 'la excepción de grado vence a la institucional');
select is(pg_temp.dia(:'a2a', '2026-04-06'), 'false/EXCEPCION_INSTITUCION/NO_LECTIVO', 'otro grado sigue con la regla institucional');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', '2026-04-06', 'AULA', null, :'a1a', 'NO_LECTIVO', null, 'Aula en mantenimiento');
select is(pg_temp.dia(:'a1a', '2026-04-06'), 'false/EXCEPCION_AULA/NO_LECTIVO', 'la excepción de aula vence a la de grado');
select is(pg_temp.dia(:'a1b', '2026-04-06'), 'true/EXCEPCION_GRADO/JORNADA_ESPECIAL', 'la otra aula del grado conserva la regla de grado');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', '2026-04-04', 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Recuperación de clases');
select is(pg_temp.dia(:'a2a', '2026-04-04'), 'true/EXCEPCION_INSTITUCION/JORNADA_ESPECIAL', 'una jornada especial hace lectivo un sábado');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', '2026-04-07', 'INSTITUCION', null, null, 'INTERRUPCION', '10:30', 'Corte de agua') as interrupcion \gset
select is(pg_temp.dia(:'a2a', '2026-04-07'), 'true/EXCEPCION_INSTITUCION/INTERRUPCION', 'una interrupción no quita el carácter lectivo');
select is((api.calendario_dia(:'a2a', '2026-04-07') ->> 'hora_interrupcion')::time, time '10:30', 'la interrupción informa su hora');

-- Consulta, listado y eliminación ------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select is(api.calendario_dia(:'a1a', '2026-04-06') ->> 'origen', 'EXCEPCION_AULA', 'cualquier personal consulta el día escolar');
select is(jsonb_array_length(api.calendario_listar(:'anio', '2026-04-06', '2026-04-06')), 3, 'el listado filtra por fechas');
select pg_temp.actuar_como(:'aux', :'s_aux');
select (:'interrupcion'::jsonb) ->> 'id' as interrupcion_id \gset
select throws_ok(
  format($$ select api.calendario_excepcion_eliminar(gen_random_uuid(), %L, '') $$, :'interrupcion_id'),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'eliminar exige motivo');
select is(
  api.calendario_excepcion_eliminar(gen_random_uuid(), :'interrupcion_id', 'Se registró por error') ->> 'tipo',
  'INTERRUPCION', 'se elimina una excepción');
select is(pg_temp.dia(:'a2a', '2026-04-07'), 'true/PATRON/-', 'tras eliminarla, vuelve a regir el patrón');
select pg_temp.actuar_como_postgres();
select is(
  (select count(*)::int from app.auditoria where accion in ('calendario.excepcion_crear', 'calendario.excepcion_eliminar') and motivo is not null),
  6, 'cada cambio del calendario queda auditado con motivo');
select ok(not has_function_privilege('anon', 'api.calendario_dia(uuid, date)', 'EXECUTE'), 'anon no consulta el calendario');

select * from finish();
rollback;
