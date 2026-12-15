-- Día sin clases sobre un día con asistencia (hallazgo 34 de la revisión del 11/12-12-2026):
-- se rechaza si en alguna aula afectada llegó un tercio o más; y los días no lectivos ya no
-- cuentan en estadísticas, ranking de faltas, resumen de la familia ni ficha del estudiante.
-- Los días de prueba son los tres últimos días hábiles antes de hoy, dentro de un año
-- calendario (el de hace 10 días: en los primeros días de enero, el del año pasado).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(19);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.registrar(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;
create function pg_temp.excepcion(p_anio uuid, p_fecha date, p_alcance text, p_grado int, p_aula uuid, p_tipo text) returns jsonb
language sql as $$
  select api.calendario_excepcion_crear(gen_random_uuid(), p_anio, p_fecha, p_alcance, p_grado, p_aula, p_tipo, null, 'Prueba'); $$;
create function pg_temp.excepciones(p date) returns int language sql security definer set search_path = '' as $$
  select count(*)::int from app.calendario_excepcion where fecha = p; $$;
create function pg_temp.aula(j jsonb, nombre text) returns jsonb language sql as $$
  select a from jsonb_array_elements(j -> 'aulas') a where a ->> 'aula' = nombre; $$;
create function pg_temp.familia(p uuid, d date) returns jsonb language sql security definer set search_path = '' as $$
  select app.conteo_familia(p, d, d); $$;
create function pg_temp.ficha(p uuid, d date) returns jsonb language sql security definer set search_path = '' as $$
  select app.conteo_estudiante_aulas(p, d, d, null); $$;

select app.fecha_escolar() as hoy \gset
select extract(year from :'hoy'::date - 10)::int as y \gset
select max(g)::date as d1 from generate_series(make_date(:y, 1, 1), least(:'hoy'::date - 1, make_date(:y, 12, 31)), interval '1 day') g
 where extract(isodow from g) <= 5 \gset
select max(g)::date as d2 from generate_series(make_date(:y, 1, 1), :'d1'::date - 1, interval '1 day') g where extract(isodow from g) <= 5 \gset
select max(g)::date as d3 from generate_series(make_date(:y, 1, 1), :'d2'::date - 1, interval '1 day') g where extract(isodow from g) <= 5 \gset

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
-- 1.º A: 3 estudiantes; 1.º B: 4; 2.º A: 3.
select pg_temp.registrar('Aguilar', '79400001', :'a1a', make_date(:y, 1, 1)) as e1 \gset
select pg_temp.registrar('Benites', '79400002', :'a1a', make_date(:y, 1, 1)) as e2 \gset
select pg_temp.registrar('Castro', '79400003', :'a1a', make_date(:y, 1, 1)) as e3 \gset
select pg_temp.registrar('Dávila', '79400004', :'a1b', make_date(:y, 1, 1)) as e4 \gset
select pg_temp.registrar(a, d, :'a1b', make_date(:y, 1, 1)) from (values ('Espinoza', '79400005'), ('Flores', '79400006'),
  ('García', '79400007')) v(a, d);
select pg_temp.registrar(a, d, :'a2a', make_date(:y, 1, 1)) from (values ('Huamán', '79400008'), ('Ibáñez', '79400009'),
  ('Jara', '79400010')) v(a, d);

-- d1: en 1.º A llegó 1 de 3 (un tercio); en 1.º B, 1 de 4.
select api.asistencia_ingreso_manual(gen_random_uuid(), e, :'d1', 'PUNTUAL', time '07:20') from unnest(array[:'e1', :'e4']::uuid[]) e;
-- d2: en 1.º A no llegó nadie; en 1.º B, 1 de 4. Se cierra el día en las dos aulas (nacen las faltas).
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e4', :'d2', 'PUNTUAL', time '07:20');
select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', :'d2', a) from unnest(array[:'a1a', :'a1b']::uuid[]) a;
-- d3: 1.º B, 1 de 4 y el día queda sin cerrar.
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e4', :'d3', 'PUNTUAL', time '07:20');

-- Un tercio o más: se rechaza ------------------------------------------------------------------------------
select throws_ok(format($$ select pg_temp.excepcion(%L, %L, 'AULA', null, %L, 'NO_LECTIVO') $$, :'anio', :'d1', :'a1a'),
  'PT409', 'El ' || to_char(:'d1'::date, 'DD/MM/YYYY')
    || ' ya tiene asistencia registrada en 1.º A (1 de 3 estudiantes). No se puede declarar sin clases.',
  'un aula donde llegó un tercio no se declara sin clases');
select throws_ok(format($$ select pg_temp.excepcion(%L, %L, 'INSTITUCION', null, null, 'NO_LECTIVO') $$, :'anio', :'d1'),
  'PT409', 'El ' || to_char(:'d1'::date, 'DD/MM/YYYY')
    || ' ya tiene asistencia registrada en 1.º A (1 de 3 estudiantes). No se puede declarar sin clases.',
  'con alcance institución, el mensaje nombra solo las aulas con un tercio o más');
select throws_ok(format($$ select pg_temp.excepcion(%L, %L, 'GRADO', 1, null, 'NO_LECTIVO') $$, :'anio', :'d1'),
  'PT409', null, 'ni con alcance de grado');
select throws_ok(format($$ select api.calendario_excepcion_crear_rango(gen_random_uuid(), %L, %L, %L, 'AULA', null, %L, null, 'Prueba') $$,
                        :'anio', :'d1', :'d1', :'a1a'),
  'PT409', null, '«Varios días» también se rechaza');
select is(pg_temp.excepciones(:'d1'), 0, 'y no se guarda ninguna regla');

-- Menos de un tercio, o un aula que la regla no afecta: se permite como antes ----------------------------
select isnt(pg_temp.excepcion(:'anio', :'d1', 'AULA', null, :'a1b', 'NO_LECTIVO') ->> 'caso_revision_id', null,
  '1 de 4 (menos de un tercio) se permite y abre el caso de siempre');
select ok(pg_temp.excepcion(:'anio', :'d1', 'AULA', null, :'a1a', 'JORNADA_ESPECIAL') ->> 'id' is not null,
  'una jornada especial no se rechaza aunque haya asistencia');
select ok(pg_temp.excepcion(:'anio', :'d1', 'INSTITUCION', null, null, 'NO_LECTIVO') ->> 'id' is not null,
  'con la jornada especial de 1.º A (manda la regla del aula), la institución ya no afecta a 1.º A');

-- Conteos: un día declarado sin clases después de cerrarlo ya no cuenta ---------------------------------
select api.estadisticas(:'d2', :'d2', 'SECUNDARIA') as antes \gset
select is((pg_temp.aula(:'antes', '1.º A') ->> 'faltas')::int, 3, 'antes de declararlo, el día cerrado da 3 faltas en 1.º A');
select is(pg_temp.ficha(:'e1', :'d2') ->> 'faltas', '1', '…y una en la ficha del estudiante');
select ok(pg_temp.excepcion(:'anio', :'d2', 'GRADO', 1, null, 'NO_LECTIVO') ->> 'id' is not null,
  'el grado 1 se declara sin clases (0 de 3 y 1 de 4)');
select api.estadisticas(:'d2', :'d2', 'SECUNDARIA') as despues \gset
select is((pg_temp.aula(:'despues', '1.º A') ->> 'faltas')::int, 0, 'estadísticas: sus faltas ya no cuentan');
select is((pg_temp.aula(:'despues', '1.º B') ->> 'puntuales')::int, 0, '…ni las asistencias');
select is((:'despues'::jsonb) -> 'total' ->> 'porcentaje', null, 'sin días lectivos no hay porcentaje');
select is(jsonb_array_length(api.ranking_faltas(:'d2', :'d2') -> 'filas'), 0, 'ranking de faltas: nadie');
select is(pg_temp.familia(:'e1', :'d2') ->> 'faltas', '0', 'resumen de la familia: ninguna falta');
select is(pg_temp.ficha(:'e1', :'d2') ->> 'faltas', '0', 'ficha del estudiante: ninguna falta');

-- dias_sin_cerrar: un día sin clases no queda «sin cerrar» ------------------------------------------------
select is((api.estadisticas(:'d3', :'d3', 'AULA', :'a1b') ->> 'dias_sin_cerrar')::int, 1, 'un día con ingresos sin cerrar se avisa');
select pg_temp.excepcion(:'anio', :'d3', 'AULA', null, :'a1b', 'NO_LECTIVO');
select is((api.estadisticas(:'d3', :'d3', 'AULA', :'a1b') ->> 'dias_sin_cerrar')::int, 0,
  'declarado sin clases, ya no cuenta como día sin cerrar');

select * from finish();
rollback;
