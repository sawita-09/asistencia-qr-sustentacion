-- La frase de una alerta atribuye la probabilidad a la comparación de la que sale
-- (migración 20261211100000, hallado el 10-12-2026). Cifras armadas a mano con
-- app.binomial_cola, sin datos de asistencia.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

create function pg_temp.cifras(
  p_x int, p_n int, p_xb int, p_nb int, p_xa int, p_na int, p_base text default 'PROPIA'
) returns jsonb language sql as $$
  with c as (
    select p_x::numeric / p_n as tasa,
           greatest((p_xb + 10 * (p_xa::numeric / p_na)) / (p_nb + 10), 0.02) as p,
           greatest(p_xa::numeric / p_na, 0.02) as pa
  ), e as (
    select c.*, app.binomial_cola(p_n, p_x, c.p) as cp, app.binomial_cola(p_n, p_x, c.pa) as ca from c
  ), k as (
    select e.*, p_base = 'PROPIA' and cp <= 0.02 and tasa >= 2 * p as okp,
           ca <= 0.02 and tasa >= 2 * pa as oka from e
  )
  select jsonb_build_object(
    'base', p_base, 'cumple_propia', okp and p_base = 'PROPIA', 'cumple_aula', oka,
    'cola_propia', cp, 'cola_aula', ca,
    'cola', least(case when okp and p_base = 'PROPIA' then cp end, case when oka then ca end),
    'reciente', jsonb_build_object('x', p_x, 'n', p_n, 'desde', '2026-11-24', 'hasta', '2026-12-07'),
    'propia', jsonb_build_object('x', p_xb, 'n', p_nb, 'desde', '2026-09-28', 'hasta', '2026-11-23'),
    'aula', jsonb_build_object('x', p_xa, 'n', p_na))
  from k;
$$;

-- 1. El caso del informe: 9 de 10, habitual 12 de 40, aula 93 de 1320. La cifra mostrada
--    es la del aula (menor): la frase debe decirlo y dar también la propia.
select pg_temp.cifras(9, 10, 12, 40, 93, 1320) as c1 \gset
select is((:'c1'::jsonb ->> 'cola')::numeric, (:'c1'::jsonb ->> 'cola_aula')::numeric,
  'caso del informe: la cifra que se muestra es la de su aula');
select alike(app.alerta_explicacion('FALTAS', :'c1'),
  '%Con el ritmo de su aula, 9 faltas o más en 10 días pasarían por azar menos de 1 vez en un millón (con su propio ritmo, alrededor de 1 vez de cada 2936_).',
  'caso del informe: atribuye la cifra al aula y agrega la de su propio ritmo');
select unalike(app.alerta_explicacion('FALTAS', :'c1'), '%Con su ritmo habitual, 9 faltas%',
  'caso del informe: ya no atribuye la cifra del aula a su ritmo habitual');

-- 2. La propia es la menor y la del aula también cumple: «Con su ritmo habitual» y la del aula.
--    Habitual 0 de 40 en un aula que falta 1 de 5: 4 de 10 es rarísimo para él.
select pg_temp.cifras(4, 10, 0, 40, 264, 1320) as c2 \gset
select alike(app.alerta_explicacion('FALTAS', :'c2'), '%Con su ritmo habitual, 4 faltas o más en 10 días pasarían por azar %',
  'la propia es la menor: «Con su ritmo habitual»');
select is(app.alerta_frase_otra_cola(:'c2'::jsonb), '',
  'si la del aula no cumple, no se agrega nada');

-- 3. Sin línea base propia: siempre «Con el ritmo de su aula», sin paréntesis.
select pg_temp.cifras(6, 10, 2, 10, 66, 1320, 'AULA') as c3 \gset
select alike(app.alerta_explicacion('FALTAS', :'c3'), '%Con el ritmo de su aula, 6 faltas o más en 10 días pasarían por azar %',
  'sin base propia: con el ritmo de su aula');
select unalike(app.alerta_explicacion('FALTAS', :'c3'), '%(con %', 'sin base propia: sin paréntesis');

-- 4. Tardanzas usan la misma regla.
select alike(app.alerta_explicacion('TARDANZAS', :'c1'),
  '%Con el ritmo de su aula, 9 tardanzas o más en 10 días pasarían por azar menos de 1 vez en un millón (con su propio ritmo, %',
  'tardanzas: misma atribución');

select * from finish();
rollback;
