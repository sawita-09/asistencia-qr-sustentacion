-- Horario general versionado y excepciones (RF-ORG-04, Base §7.3).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(26);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

-- Ayudante (propiedad de postgres) para resolver el horario en un instante dado.
create function pg_temp.efectivo(p_aula uuid, p_fecha date, p_instante timestamptz) returns text
language sql security definer set search_path = '' as $$
  select origen || '/' || coalesce((version_numero - (select min(numero) - 1 from app.horario_version))::text, '-') || '/' || coalesce(entrada::text, '-')
    from app.horario_efectivo(p_aula, p_fecha, p_instante);
$$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select api.anio_crear(gen_random_uuid(), 2026, '2026-03-16', '2026-12-18') ->> 'id' as anio \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset

-- Sin horario configurado ----------------------------------------------------------------------
select is(api.horario_efectivo_consultar(:'a1a', '2026-04-06') ->> 'origen', 'SIN_HORARIO',
  'sin versiones ni excepciones no hay horario');

-- Validaciones (§7.3) ----------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(
  $$ select api.horario_version_crear(gen_random_uuid(), '07:15', '07:30', 10, '07:45', '14:45', '15:30', 'Instalación') $$,
  'PT403', 'No tienes permiso para realizar esta operación.', 'un docente no configura horarios');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(
  $$ select api.horario_version_crear(gen_random_uuid(), '07:15', '07:30', 10, '07:45', '14:45', '15:30', '') $$,
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'una versión nueva lleva motivo');
select throws_ok(
  $$ select api.horario_version_crear(gen_random_uuid(), '07:35', '07:30', 10, '07:45', '14:45', '15:30', 'Prueba') $$,
  'PT422', 'La apertura no puede ser posterior a la hora de entrada.', 'apertura ≤ entrada');
select throws_ok(
  $$ select api.horario_version_crear(gen_random_uuid(), '07:15', '07:30', 15, '07:45', '14:45', '15:30', 'Prueba') $$,
  'PT422', 'El límite QR debe ser posterior a la entrada más la tolerancia.', 'entrada + tolerancia < límite QR (también en el instante exacto)');
select throws_ok(
  $$ select api.horario_version_crear(gen_random_uuid(), '07:15', '07:30', -1, '07:45', '14:45', '15:30', 'Prueba') $$,
  'PT422', 'La tolerancia debe estar entre 0 y 180 minutos.', 'tolerancia ≥ 0');
select throws_ok(
  $$ select api.horario_version_crear(gen_random_uuid(), '07:15', '07:30', 10, '07:45', '15:30', '15:30', 'Prueba') $$,
  'PT422', 'El fin de salida debe ser posterior a la salida regular.', 'salida regular < fin de salida');

-- Versiones ----------------------------------------------------------------------------------------
select api.horario_version_crear('eeeeeeee-0000-0000-0000-000000000001', '07:15', '07:30', 10, '07:45', '14:45', '15:30', 'Instalación inicial') as v1 \gset
select ok(((:'v1'::jsonb) ->> 'numero')::int >= 1, 'la versión recibe un número correlativo');
select is(
  api.horario_version_crear('eeeeeeee-0000-0000-0000-000000000001', '07:15', '07:30', 10, '07:45', '14:45', '15:30', 'Instalación inicial'),
  :'v1'::jsonb, 'el reintento devuelve la misma versión');
select is(pg_temp.efectivo(:'a1a', '2026-04-06', now()), 'GENERAL/1/07:30:00', 'rige la versión general');
select pg_temp.actuar_como_postgres();
update app.horario_version set vigente_desde = now() - interval '2 hours' where numero = 1;
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.horario_version_crear(gen_random_uuid(), '07:15', '07:35', 5, '07:50', '14:45', '15:30', 'Ajuste de la entrada') as v2 \gset
select is(pg_temp.efectivo(:'a1a', '2026-04-06', now()), 'GENERAL/2/07:35:00', 'una versión nueva rige desde ahora');
select is(pg_temp.efectivo(:'a1a', '2026-04-06', now() - interval '1 hour'), 'GENERAL/1/07:30:00',
  'antes de la versión nueva regía la anterior (nada se reclasifica)');
select is(jsonb_array_length(api.horario_versiones_listar()), 2, 'se listan todas las versiones');
select pg_temp.actuar_como_postgres();
select is(
  (select antes ->> 'numero' from app.auditoria where accion = 'horario.version_crear' and despues ->> 'numero' = '2'),
  '1', 'la auditoría conserva la versión anterior');

-- Excepciones y precedencia -------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(
  format($$ select api.horario_excepcion_crear(gen_random_uuid(), %L, '2026-04-06', 'INSTITUCION', null, null, '09:00', '08:30', 0, '09:30', '13:00', '13:30', 'Mal') $$, :'anio'),
  'PT422', 'La apertura no puede ser posterior a la hora de entrada.', 'las excepciones se validan igual');
select throws_ok(
  format($$ select api.horario_excepcion_crear(gen_random_uuid(), %L, '2026-01-06', 'INSTITUCION', null, null, '08:30', '09:00', 0, '09:30', '13:00', '13:30', 'Fuera') $$, :'anio'),
  'PT422', 'La fecha debe estar dentro del año escolar.', 'la fecha debe estar dentro del año');
select api.horario_excepcion_crear(gen_random_uuid(), :'anio', '2026-04-06', 'INSTITUCION', null, null, '08:30', '09:00', 0, '09:30', '13:00', '13:30', 'Jornada por aniversario');
select is(pg_temp.efectivo(:'a1a', '2026-04-06', now()), 'EXCEPCION_INSTITUCION/2/09:00:00', 'la excepción institucional vence a la versión general');
select throws_ok(
  format($$ select api.horario_excepcion_crear(gen_random_uuid(), %L, '2026-04-06', 'INSTITUCION', null, null, '08:30', '09:00', 0, '09:30', '13:00', '13:30', 'Otra') $$, :'anio'),
  'PT409', 'Ya existe un horario con el mismo alcance para esa fecha. Elimínalo antes de crear otro.', 'misma prioridad y misma fecha: una sola regla');
select api.horario_excepcion_crear(gen_random_uuid(), :'anio', '2026-04-06', 'GRADO', 1, null, '09:30', '10:00', 0, '10:30', '13:00', '13:30', 'Primero entra después');
select is(pg_temp.efectivo(:'a1a', '2026-04-06', now()), 'EXCEPCION_GRADO/2/10:00:00', 'la excepción de grado vence a la institucional');
select is(pg_temp.efectivo(:'a2a', '2026-04-06', now()), 'EXCEPCION_INSTITUCION/2/09:00:00', 'otro grado sigue con la institucional');
select api.horario_excepcion_crear(gen_random_uuid(), :'anio', '2026-04-06', 'AULA', null, :'a1a', '10:30', '11:00', 0, '11:30', '13:00', '13:30', 'Solo 1.º A') as exc_aula \gset
select is(pg_temp.efectivo(:'a1a', '2026-04-06', now()), 'EXCEPCION_AULA/2/11:00:00', 'la excepción de aula vence a la de grado');
select is(pg_temp.efectivo(:'a1a', '2026-04-07', now()), 'GENERAL/2/07:35:00', 'otro día sin excepciones usa la versión general');
select is(jsonb_array_length(api.horario_excepciones_listar(:'anio', '2026-04-06', '2026-04-06')), 3, 'el listado filtra por fechas');
select (:'exc_aula'::jsonb) ->> 'id' as exc_aula_id \gset
select is(api.horario_excepcion_eliminar(gen_random_uuid(), :'exc_aula_id', 'Se canceló') ->> 'alcance', 'AULA', 'se elimina una excepción');
select is(pg_temp.efectivo(:'a1a', '2026-04-06', now()), 'EXCEPCION_GRADO/2/10:00:00', 'tras eliminarla rige la siguiente en precedencia');
select ok(not has_function_privilege('anon', 'api.horario_versiones_listar()', 'EXECUTE'), 'anon no consulta horarios');

select * from finish();
rollback;
