-- Riesgo (F19, N-239; revisión del 12-12-2026, hallazgo 43): «faltas del resto del aula» (tasa_aula)
-- cuenta solo a los estudiantes con asignación vigente en el aula en la fecha de evaluación.
-- Datos sintéticos en el año 2025 ficticio: 60 días lectivos cerrados (D1 = 05-09-2025, D60 = 28-11-2025).
-- 3.º A (4 estudiantes; por debajo del mínimo de 5, ningún día es atípico):
--   Base        siempre presente
--   Compa       faltas en D50 y D58
--   Retirado    faltas de D30 a D44 y retirado desde D45 (asignación [D1, D45))
--   Trasladado  faltas de D35 a D44 y pasa a 3.º B desde D45, donde asiste siempre
-- 3.º B: BeUno, siempre presente.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
\ir ../ayudantes/alertas_datos.psql
select plan(8);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset

create table pg_temp.dias as
select row_number() over (order by x.d) as n, x.d::date as fecha
  from (select d from generate_series(date '2025-11-28' - 120, date '2025-11-28', interval '1 day') d
         where extract(isodow from d) <= 5 order by d desc limit 60) x;

insert into app.anio_escolar (id, anio, inicio, fin, estado)
values ('a0000000-0000-0000-0000-000000002025', 2025, '2025-01-01', '2025-12-31', 'ACTIVO');
insert into app.aula (id, anio_id, grado, seccion) values
  ('a0000000-0000-0000-0000-00000000003a', 'a0000000-0000-0000-0000-000000002025', 3, 'A'),
  ('a0000000-0000-0000-0000-00000000003b', 'a0000000-0000-0000-0000-000000002025', 3, 'B');

select pg_temp.estudiante('Base', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as base \gset
select pg_temp.estudiante('Compa', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as compa \gset
select pg_temp.estudiante('Retirado', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as retirado \gset
select pg_temp.estudiante('Trasladado', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as trasladado \gset
select pg_temp.estudiante('BeUno', 'a0000000-0000-0000-0000-00000000003b', pg_temp.d(1)) as b1 \gset

-- Retiro y traslado desde D45 (directo en la tabla, como el ayudante).
update app.asignacion_estudiante set vigencia = daterange(lower(vigencia), pg_temp.d(45)), causa_termino = 'RETIRO'
 where estudiante_id = :'retirado';
update app.asignacion_estudiante set vigencia = daterange(lower(vigencia), pg_temp.d(45))
 where estudiante_id = :'trasladado';
insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, asignacion_anterior_id, registrada_por)
select :'trasladado', 'a0000000-0000-0000-0000-00000000003b', 'a0000000-0000-0000-0000-000000002025',
       daterange(pg_temp.d(45), '2026-01-01'), 'CAMBIO_AULA', s.id, :'admin'
  from app.asignacion_estudiante s where s.estudiante_id = :'trasladado';

select set_config('prueba.compa', :'compa', false), set_config('prueba.retirado', :'retirado', false),
       set_config('prueba.trasladado', :'trasladado', false);
do $$
declare n int; faltan uuid[];
  compa uuid := current_setting('prueba.compa')::uuid; retirado uuid := current_setting('prueba.retirado')::uuid;
  trasladado uuid := current_setting('prueba.trasladado')::uuid;
begin
  for n in 1..60 loop
    faltan := '{}';
    if n in (50, 58) then faltan := faltan || compa; end if;
    if n between 30 and 44 then faltan := faltan || retirado; end if;
    if n between 35 and 44 then faltan := faltan || trasladado; end if;
    perform pg_temp.cerrar('a0000000-0000-0000-0000-00000000003a', pg_temp.d(n), faltan, '{}');
    perform pg_temp.cerrar('a0000000-0000-0000-0000-00000000003b', pg_temp.d(n), '{}', '{}');
  end loop;
end $$;

create function pg_temp.tasa(p_est uuid, p_hasta date) returns numeric language sql as $$
  select tasa_aula from app.riesgo_caracteristicas('a0000000-0000-0000-0000-000000002025', p_hasta) where estudiante_id = p_est; $$;

select is((select count(*)::int from app.estado_diario where estudiante_id = :'retirado' and clasificacion_final = 'FALTA'), 15,
  'preparación: el retirado tiene 15 faltas antes de irse');

-- Al cierre de D60: el retirado y el trasladado ya no cuentan en 3.º A --------------------------------------
select is(pg_temp.tasa(:'base', pg_temp.d(60)), 0.1000,
  'Base: el resto de su aula es solo Compa (2 de 20); el retirado y el trasladado no pesan');
select is(pg_temp.tasa(:'compa', pg_temp.d(60)), 0.0000, 'Compa: el resto de su aula es Base, sin faltas');
select is(pg_temp.tasa(:'b1', pg_temp.d(60)), 0.2000,
  'el trasladado cuenta en su aula nueva con sus últimos 20 días (4 faltas de 20)');
select is(pg_temp.tasa(:'trasladado', pg_temp.d(60)), 0.0000, 'Trasladado: su aula es 3.º B y no se cuenta a sí mismo');
select is(pg_temp.tasa(:'retirado', pg_temp.d(60)), 0.0500,
  'Retirado: su cifra es la de quienes siguen en su última aula (2 de 40)');

-- Al cierre de D40 todos seguían en 3.º A y sí cuentan ----------------------------------------------------
select is(pg_temp.tasa(:'base', pg_temp.d(40)), 0.2833,
  'al cierre de D40 cuentan los cuatro: 11 + 6 faltas de 60 estudiante-días');

-- El retirado que faltaba mucho no cambia la cifra: la misma que sin él -----------------------------------
select pg_temp.tasa(:'base', pg_temp.d(60)) as con_retirado \gset
delete from app.estado_diario where estudiante_id = :'retirado';
select is(pg_temp.tasa(:'base', pg_temp.d(60)), :con_retirado::numeric,
  'sin los días del retirado la tasa de su excompañero es la misma');

select * from finish();
rollback;
