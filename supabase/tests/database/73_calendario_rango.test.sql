-- Varios días sin clases de una vez (N-212): de lunes a viernes entre «desde» y «hasta», hasta
-- 31 días, todo o nada, un registro y una auditoría por día, idempotente; solo ADMIN y AUXILIAR.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(16);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('docente@prueba.local', array['DOCENTE']) as docente \gset
select pg_temp.crear_sesion(:'docente') as s_docente \gset
create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
-- Lunes de dos semanas de setiembre, lejos de los bordes del año.
select make_date(:y, 9, 7) - (extract(isodow from make_date(:y, 9, 7))::int - 1) as lunes \gset
select (:'lunes'::date + 14) as lunes3 \gset
select gen_random_uuid() as op \gset

-- Una semana completa (lunes a domingo) como auxiliar --------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.calendario_excepcion_crear_rango(:'op', :'anio', :'lunes', :'lunes'::date + 6, 'INSTITUCION', null, null,
  'VACACIONES', 'Vacaciones de medio año') as r1 \gset
select is((:'r1'::jsonb ->> 'dias')::int, 5, 'registra los cinco días de lunes a viernes');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.calendario_excepcion
            where fecha between :'lunes' and :'lunes'::date + 6), 5, 'ni el sábado ni el domingo');
select is((select count(*)::int from app.calendario_excepcion
            where fecha between :'lunes' and :'lunes'::date + 6
              and tipo = 'NO_LECTIVO' and categoria = 'VACACIONES' and motivo = 'Vacaciones de medio año'
              and alcance = 'INSTITUCION' and creada_por = :'aux'), 5,
  'cada día es un no lectivo con la categoría, el motivo, el alcance y el autor');
select is((select count(*)::int from app.auditoria a
             join app.calendario_excepcion e on e.id::text = a.entidad_id
            where a.accion = 'calendario.excepcion_crear' and e.fecha between :'lunes' and :'lunes'::date + 6), 5,
  'una auditoría por día');
select is((select lectivo from app.dia_escolar(:'a1a', :'lunes'::date + 2)), false, 'el miércoles ya no es lectivo');

-- Idempotencia ------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.calendario_excepcion_crear_rango(:'op', :'anio', :'lunes', :'lunes'::date + 6, 'INSTITUCION', null, null,
  'VACACIONES', 'Vacaciones de medio año'), :'r1'::jsonb, 'repetir la operación devuelve lo mismo');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.calendario_excepcion where fecha between :'lunes' and :'lunes'::date + 6), 5,
  'y no crea nada más');

-- Todo o nada -------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', :'lunes3'::date + 2, 'INSTITUCION', null, null,
  'NO_LECTIVO', null, 'Feriado regional', 'FERIADO');
select throws_ok(format($$ select api.calendario_excepcion_crear_rango(gen_random_uuid(), %L, %L, %L, 'INSTITUCION',
  null, null, 'SIN_CLASES', 'Semana sin clases') $$, :'anio', :'lunes3', :'lunes3'::date + 4),
  'PT409', 'Ya hay una regla con el mismo alcance el ' || to_char(:'lunes3'::date + 2, 'DD/MM')
    || '. Elimínala o cambia las fechas: no se guardó ningún día.',
  'si un día ya tiene una regla, nombra la fecha');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.calendario_excepcion where fecha between :'lunes3' and :'lunes3'::date + 4), 1,
  'y no guarda ninguno de los otros días');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is((api.calendario_excepcion_crear_rango(gen_random_uuid(), :'anio', :'lunes3', :'lunes3'::date + 4, 'AULA',
  null, :'a1a', 'SIN_CLASES', 'Pintado del aula') ->> 'dias')::int, 5,
  'con otro alcance (el aula) sí se puede');
select throws_ok(format($$ select api.calendario_excepcion_crear_rango(gen_random_uuid(), %L, make_date(%s, 12, 21),
  make_date(%s + 1, 1, 8), 'INSTITUCION', null, null, 'VACACIONES', 'Fin de año') $$, :'anio', :y, :y),
  'PT422', 'La fecha debe estar dentro del año escolar.', 'un día fuera del año rechaza todo el rango');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.calendario_excepcion where fecha between make_date(:y, 12, 21) and make_date(:y, 12, 30)), 0,
  'sin dejar los días de diciembre que sí estaban dentro');

-- Validaciones y permisos -------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.calendario_excepcion_crear_rango(gen_random_uuid(), %L, %L, %L, 'INSTITUCION',
  null, null, 'SIN_CLASES', 'Motivo') $$, :'anio', :'lunes'::date + 4, :'lunes'),
  'PT422', 'La fecha «Hasta» no puede ser anterior a «Desde».', '«hasta» antes de «desde»');
select throws_ok(format($$ select api.calendario_excepcion_crear_rango(gen_random_uuid(), %L, make_date(%s, 10, 1),
  make_date(%s, 11, 1), 'INSTITUCION', null, null, 'SIN_CLASES', 'Motivo') $$, :'anio', :y, :y),
  'PT422', 'Se pueden marcar hasta 31 días seguidos de una vez.', 'más de 31 días');
select throws_ok(format($$ select api.calendario_excepcion_crear_rango(gen_random_uuid(), %L, %L, %L, 'INSTITUCION',
  null, null, 'SIN_CLASES', 'Motivo') $$, :'anio', :'lunes'::date + 12, :'lunes'::date + 13),
  'PT422', 'Entre esas fechas no hay ningún día de lunes a viernes.', 'solo un fin de semana');
select pg_temp.actuar_como(:'docente', :'s_docente');
select throws_ok(format($$ select api.calendario_excepcion_crear_rango(gen_random_uuid(), %L, %L, %L, 'INSTITUCION',
  null, null, 'SIN_CLASES', 'Motivo') $$, :'anio', :'lunes'::date + 28, :'lunes'::date + 32),
  'PT403', null, 'un docente no puede');
select pg_temp.actuar_como_postgres();

select * from finish();
rollback;
