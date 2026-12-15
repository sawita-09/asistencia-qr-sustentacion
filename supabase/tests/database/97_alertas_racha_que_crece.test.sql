-- Racha de faltas que sigue creciendo (revisión del 12-12-2026, hallazgo 42; decisión de la responsable).
-- Una racha REVISADA vuelve a abrirse cada día que crece (3 revisada → 4 abierta → 5…); cuando el
-- estudiante asiste, la racha termina y no vuelve a avisar hasta una racha nueva. Una racha
-- DESCARTADA calla toda la racha. Datos sintéticos en el año 2025 ficticio: 40 días lectivos
-- (D1 el más antiguo) en 3.º A con ocho estudiantes (dos faltas son el 25 %: no es día atípico); la ejecución corre el día siguiente a cada cierre.
--   Revisada    faltas D28, D29, D30, D31 y D33, D34, D35 (asiste D32)
--   Descartada  faltas D28 a D31
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
\ir ../ayudantes/alertas_datos.psql
select plan(14);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.simular_jwt(:'admin', :'s_admin');

create table pg_temp.dias as
select row_number() over (order by x.d) as n, x.d::date as fecha
  from (select d from generate_series(date '2025-11-27' - 80, date '2025-11-27', interval '1 day') d
         where extract(isodow from d) <= 5 order by d desc limit 40) x;

insert into app.anio_escolar (id, anio, inicio, fin, estado)
values ('a0000000-0000-0000-0000-000000002025', 2025, '2025-01-01', '2025-12-31', 'ACTIVO');
insert into app.aula (id, anio_id, grado, seccion) values
  ('a0000000-0000-0000-0000-00000000003a', 'a0000000-0000-0000-0000-000000002025', 3, 'A');

select pg_temp.estudiante('Revisada', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as rev \gset
select pg_temp.estudiante('Descartada', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as des \gset
select pg_temp.estudiante('Relleno Uno', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k1 \gset
select pg_temp.estudiante('Relleno Dos', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k2 \gset
select pg_temp.estudiante('Relleno Tres', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k3 \gset
select pg_temp.estudiante('Relleno Cuatro', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k4 \gset
select pg_temp.estudiante('Relleno Cinco', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k5 \gset
select pg_temp.estudiante('Relleno Seis', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k6 \gset

select set_config('prueba.rev', :'rev', false), set_config('prueba.des', :'des', false);
-- Cierra el día n con sus faltas y ejecuta el cálculo al día siguiente.
create function pg_temp.dia(p_n int) returns jsonb language plpgsql as $$
declare faltan uuid[] := '{}';
  rev uuid := current_setting('prueba.rev')::uuid; des uuid := current_setting('prueba.des')::uuid;
begin
  if p_n in (28, 29, 30, 31, 33, 34, 35) then faltan := faltan || rev; end if;
  if p_n between 28 and 31 then faltan := faltan || des; end if;
  perform pg_temp.cerrar('a0000000-0000-0000-0000-00000000003a', pg_temp.d(p_n), faltan, '{}');
  return app.alertas_ejecutar(((pg_temp.d(p_n) + 1)::text || ' 20:30:00-05')::timestamptz, 'MANUAL', null);
end; $$;
create function pg_temp.cerrar_alerta(p_estudiante uuid, p_estado text) returns void language sql as $$
  update app.alerta_asistencia
     set estado = p_estado, cerrada_en = clock_timestamp(),
         cerrada_por = (select id from app.cuenta where tipo = 'PERSONAL' limit 1),
         motivo = case when p_estado = 'DESCARTADA' then 'Falsa alarma' end
   where tipo = 'RACHA_FALTAS' and estudiante_id = p_estudiante and estado = 'ABIERTA'; $$;
create function pg_temp.racha_abierta(p_estudiante uuid) returns int language sql as $$
  select (cifras ->> 'racha')::int from app.alerta_asistencia
   where tipo = 'RACHA_FALTAS' and estudiante_id = p_estudiante and estado = 'ABIERTA'; $$;

select pg_temp.dia(n) from generate_series(1, 30) n;

-- Racha de 3: se abre y la persona la revisa (o la descarta) ---------------------------------------------
select is(pg_temp.racha_abierta(:'rev'), 3, 'con 3 faltas seguidas se abre la racha');
select is(pg_temp.racha_abierta(:'des'), 3, 'la otra estudiante también tiene su racha de 3');
select pg_temp.cerrar_alerta(:'rev', 'REVISADA');
select pg_temp.cerrar_alerta(:'des', 'DESCARTADA');

-- Al día siguiente sigue faltando: la revisada vuelve con 4, la descartada calla ------------------------
select pg_temp.dia(31);
select is(pg_temp.racha_abierta(:'rev'), 4, 'la racha revisada que crece a 4 se abre de nuevo');
select is((select desde from app.alerta_asistencia where tipo = 'RACHA_FALTAS' and estudiante_id = :'rev' and estado = 'ABIERTA'),
  pg_temp.d(28), 'la alerta nueva cuenta la racha desde su primer día');
select is(pg_temp.n_alertas(:'rev', 'RACHA_FALTAS'), 2, 'la revisada de 3 se conserva y hay una nueva de 4');
select is(pg_temp.racha_abierta(:'des'), null, 'la racha descartada no vuelve aunque crezca');
select is(pg_temp.n_alertas(:'des', 'RACHA_FALTAS'), 1, 'la descartada sigue siendo la única');

-- Mismo día otra vez (recalcular): la racha de 4 abierta se actualiza, no se duplica ----------------------
select app.alertas_ejecutar(((pg_temp.d(31) + 1)::text || ' 21:00:00-05')::timestamptz, 'MANUAL', null);
select is(pg_temp.n_alertas(:'rev', 'RACHA_FALTAS'), 2, 'recalcular el mismo día no abre otra');

-- Revisada otra vez con 4; si el cálculo se repite sin faltas nuevas, calla -------------------------------
select pg_temp.cerrar_alerta(:'rev', 'REVISADA');
select app.alertas_ejecutar(((pg_temp.d(31) + 1)::text || ' 21:30:00-05')::timestamptz, 'MANUAL', null);
select is(pg_temp.racha_abierta(:'rev'), null, 'revisada con 4 y la racha sigue en 4: no se reabre');

-- Asiste: la racha termina y no avisa ---------------------------------------------------------------------
select pg_temp.dia(32);
select is(pg_temp.racha_abierta(:'rev'), null, 'el día que asiste la racha termina: sin alerta');
select pg_temp.dia(33);
select pg_temp.dia(34);
select is(pg_temp.racha_abierta(:'rev'), null, 'dos faltas después no llegan al mínimo de la racha');

-- Racha nueva de 3: se abre aunque la anterior se revisó con 4 ------------------------------------------
select pg_temp.dia(35);
select is(pg_temp.racha_abierta(:'rev'), 3, 'una racha nueva vuelve a avisar desde 3');
select is((select desde from app.alerta_asistencia where tipo = 'RACHA_FALTAS' and estudiante_id = :'rev' and estado = 'ABIERTA'),
  pg_temp.d(33), 'la racha nueva empieza después del día que asistió');
select is(pg_temp.n_alertas(:'rev', 'RACHA_FALTAS'), 3, 'tres alertas de racha en total: 3, 4 y la nueva');

select * from finish();
rollback;
