-- Horario especial creado cuando ya hay ingresos (hallazgo 36 de la revisión del 11/12-12-2026):
-- no se reclasifica nada y se abre un caso CAMBIO_HORARIO con la lista de afectados. El día de
-- prueba es el último día hábil antes de hoy, dentro del año calendario de hace 10 días.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(16);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.registrar(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;
create function pg_temp.horario(p_op uuid, p_anio uuid, p_fecha date, p_alcance text, p_grado int, p_aula uuid) returns jsonb
language sql as $$
  select api.horario_excepcion_crear(p_op, p_anio, p_fecha, p_alcance, p_grado, p_aula,
    '06:30', '07:00', 10, '07:30', '13:00', '13:30', 'Actuación por el aniversario'); $$;
create function pg_temp.caso(p uuid) returns app.caso_revision language sql security definer set search_path = '' as $$
  select * from app.caso_revision where id = p; $$;
create function pg_temp.estado(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select origen || '/' || clasificacion_final from app.estado_diario where estudiante_id = p and fecha = f; $$;

select app.fecha_escolar() as hoy \gset
select extract(year from :'hoy'::date - 10)::int as y \gset
select max(g)::date as d from generate_series(make_date(:y, 1, 1), least(:'hoy'::date - 1, make_date(:y, 12, 31)), interval '1 day') g
 where extract(isodow from g) <= 5 \gset
select max(g)::date as antes from generate_series(make_date(:y, 1, 1), :'d'::date - 1, interval '1 day') g
 where extract(isodow from g) <= 5 \gset

select pg_temp.actuar_como(:'admin', :'s_admin');
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 1), make_date(:y, 12, 31)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '07:30', 0, time '23:57', time '23:58', time '23:59', 'Prueba');

select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.registrar('Aguilar', '79500001', :'a1a', make_date(:y, 1, 1)) as e1 \gset
select pg_temp.registrar('Benites', '79500002', :'a1a', make_date(:y, 1, 1)) as e2 \gset
select pg_temp.registrar('Castro', '79500003', :'a1b', make_date(:y, 1, 1)) as e3 \gset
select pg_temp.registrar('Dávila', '79500004', :'a2a', make_date(:y, 1, 1)) as e4 \gset
-- Con el horario general (entrada 07:30) llegaron puntuales a las 07:20; con el especial
-- (entrada 07:00 + 10) serían tardanzas.
select api.asistencia_ingreso_manual(gen_random_uuid(), e, :'d', 'PUNTUAL', time '07:20') from unnest(array[:'e1', :'e2', :'e3']::uuid[]) e;

-- Sin ingresos no hay caso ---------------------------------------------------------------------------------
select is(pg_temp.horario(gen_random_uuid(), :'anio', :'antes', 'INSTITUCION', null, null) ->> 'caso_revision_id', null,
  'un horario especial en un día sin ingresos no abre caso');
select is(pg_temp.horario(gen_random_uuid(), :'anio', :'d', 'AULA', null, :'a2a') ->> 'caso_revision_id', null,
  'ni en un aula sin ingresos ese día');

-- Con ingresos: caso con la lista, sin reclasificar -------------------------------------------------------
select pg_temp.horario('eeeeeeee-0000-0000-0000-000000000951', :'anio', :'d', 'GRADO', 1, null) as g1 \gset
select ((:'g1'::jsonb) ->> 'caso_revision_id')::uuid as caso1 \gset
select isnt(:'caso1'::uuid, null, 'un horario especial sobre un día con ingresos abre un caso');
select is((pg_temp.caso(:'caso1')).tipo, 'CAMBIO_HORARIO', 'de tipo CAMBIO_HORARIO');
select is((pg_temp.caso(:'caso1')).aula_id, null, 'con dos aulas afectadas el caso no fija una');
select is((pg_temp.caso(:'caso1')).desde, :'d'::date, 'señala el día');
select is((select string_agg(a ->> 'aula' || ':' || (a ->> 'ingresos'), ' ') from jsonb_array_elements((pg_temp.caso(:'caso1')).referencias -> 'aulas') a),
  '1.º A:2 1.º B:1', 'guarda las aulas con cuántos ingresos');
select is((select string_agg(e ->> 'apellidos' || '/' || (e ->> 'hora') || '/' || (e ->> 'clasificacion'), ' ')
             from jsonb_array_elements((pg_temp.caso(:'caso1')).referencias -> 'estudiantes') e),
  'Aguilar/07:20:00/PUNTUAL Benites/07:20:00/PUNTUAL Castro/07:20:00/PUNTUAL',
  'y la lista de afectados con su hora y cómo quedaron');
select is((pg_temp.caso(:'caso1')).referencias -> 'horario' ->> 'entrada', '07:00:00', 'y el horario nuevo');
select is(pg_temp.estado(:'e1', :'d'), 'MANUAL/PUNTUAL', 'nada se reclasifica en silencio');
select is(pg_temp.horario('eeeeeeee-0000-0000-0000-000000000951', :'anio', :'d', 'GRADO', 1, null), :'g1'::jsonb,
  'el reintento devuelve lo mismo (sin otro caso)');

-- Precedencia: el horario de aula manda; el de institución ya no las afecta ---------------------------------
select is(pg_temp.horario(gen_random_uuid(), :'anio', :'d', 'INSTITUCION', null, null) ->> 'caso_revision_id', null,
  'un horario de institución no afecta a aulas que ya tienen uno de grado o de aula');
select pg_temp.horario(gen_random_uuid(), :'anio', :'d', 'AULA', null, :'a1b') ->> 'caso_revision_id' as caso2 \gset
select is((pg_temp.caso(:'caso2')).aula_id, :'a1b'::uuid, 'uno de aula sobre el grado abre su caso, con esa aula');
select is(jsonb_array_length((pg_temp.caso(:'caso2')).referencias -> 'estudiantes'), 1, '…y solo sus afectados');

select is((api.casos_revision_listar('ABIERTO', 'CAMBIO_HORARIO') ->> 'total')::int, 2, 'la bandeja los filtra por su tipo');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion = 'caso_revision.abrir' and despues ->> 'tipo' = 'CAMBIO_HORARIO'), 2,
  'abrir cada caso queda auditado');

select * from finish();
rollback;
