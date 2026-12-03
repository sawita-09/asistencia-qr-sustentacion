-- =============================================================================
-- Patrones de asistencia (F18, B2): día de la semana (P1) y faltan juntos (P3)
-- Requisitos: RF-PAT-01 a 05 · Base Maestra §6.18 · N-234 a N-238 · ADR-19
-- Qué hace:   agrega a las alertas de F14 tres tipos de PATRÓN, calculados en la
--             misma tarea de las 20:30 y con el mismo ciclo (abrir, actualizar,
--             caducar, revisar, descartar, silencio y auditoría):
--               DIA_FALTAS     faltas sin justificar concentradas en un día de la semana;
--               DIA_TARDANZAS  tardanzas concentradas en un día de la semana;
--               FALTAN_JUNTOS  dos estudiantes de la misma aula que faltan los mismos días.
--             Usa los días evaluables de F14 (sin días atípicos del aula) y la cola
--             binomial exacta, con la corrección de Bonferroni por las comparaciones
--             que se hacen (5 días de la semana; todos los pares del aula). Los
--             umbrales viven en app.alerta_configuracion (N-236). «Faltan juntos»
--             solo lo ven el administrador y el auxiliar (N-235).
-- Solo demostración: esta rama no se fusiona ni se publica (N-237). La guarda del punto 0
--             hace fallar la migración (y con ella todo `db push`) en cualquier base que ya
--             tenga usuarios que no sean de las pilas locales.
-- Reversión:  volver a las versiones de app.alertas_ejecutar, app.alerta_registrar,
--             app.resumen_alerta, api.alertas_listar y api.alertas_estado de las
--             migraciones 20261123100100 y 20261123100200,
--             la de app.alerta_visible de 20261123100200, quitar los tipos nuevos del
--             check (antes, borrar sus alertas), `drop function` de las funciones
--             nuevas y `alter table … drop column` de los parámetros nuevos. Para ampliar la
--             ejecución nocturna, reemplazar solo app.analisis_extra.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Guarda (N-237): esta migración es SOLO para la pila de demostración. Las pilas
--    locales la aplican con auth.users vacío (los usuarios se crean después) y sus
--    cuentas son @demo.local, @e2e.local o @prueba.local. En la nube hay usuarios
--    reales: la migración falla y `db push` no aplica nada.
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from auth.users u
     where u.email is not null
       and u.email not like '%@demo.local' and u.email not like '%@e2e.local' and u.email not like '%@prueba.local'
  ) then
    raise exception 'Migración 20261208100000 (patrones, F18): solo para la pila de demostración (N-237). '
      'Esta base tiene usuarios reales; no se aplica.';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 1. Parámetros (N-236): como F14, solo cambian por migración.
-- -----------------------------------------------------------------------------
alter table app.alerta_configuracion
  add column patron_ventana_dias  integer not null default 120,
  add column patron_minimo_dias   integer not null default 6,
  add column patron_umbral        numeric not null default 0.01,
  add column juntos_minimo        integer not null default 4,
  add column juntos_proporcion    numeric not null default 0.5,
  add column juntos_umbral        numeric not null default 0.02,
  add column patron_silencio_dias integer not null default 30,
  add column patrones_activos     boolean not null default true,
  add constraint alerta_configuracion_patrones_validos check (
    patron_ventana_dias > 0 and patron_minimo_dias > 0
    and patron_umbral > 0 and patron_umbral < 1
    and juntos_minimo > 1 and juntos_proporcion > 0 and juntos_proporcion <= 1
    and juntos_umbral > 0 and juntos_umbral < 1 and patron_silencio_dias > 0);
comment on column app.alerta_configuracion.patron_ventana_dias is
  'Patrones (N-236): últimos días evaluables de cada estudiante que se miran.';
comment on column app.alerta_configuracion.patron_minimo_dias is
  'Patrones (N-236): mínimo de días evaluables de ese día de la semana (p. ej. 6 lunes).';
comment on column app.alerta_configuracion.patron_umbral is
  'Patrones (N-236): probabilidad máxima de que fuera azar, ya corregida por los 5 días de la semana. 0,01 calibrado con simulaciones.';
comment on column app.alerta_configuracion.juntos_minimo is
  'Faltan juntos (N-236): mínimo de faltas en el mismo día.';
comment on column app.alerta_configuracion.juntos_proporcion is
  'Faltan juntos (N-236): parte mínima de las faltas del que falta menos que coincide con el otro.';
comment on column app.alerta_configuracion.juntos_umbral is
  'Faltan juntos (N-236): probabilidad máxima de que fuera azar, ya corregida por todos los pares del aula.';
comment on column app.alerta_configuracion.patron_silencio_dias is
  'Patrones (N-238): días tras revisar o descartar un patrón en que no se vuelve a abrir aunque siga.';
comment on column app.alerta_configuracion.patrones_activos is
  'Patrones (N-236): interruptor propio de P1 y P3; apagado, la ejecución no los calcula ni los caduca.';

-- -----------------------------------------------------------------------------
-- 2. Tipos nuevos de alerta (N-234).
-- -----------------------------------------------------------------------------
alter table app.alerta_asistencia drop constraint alerta_tipo_valido;
alter table app.alerta_asistencia add constraint alerta_tipo_valido check (tipo in (
  'FALTAS', 'TARDANZAS', 'RACHA_FALTAS', 'AULA_FALTAS', 'DIA_FALTAS', 'DIA_TARDANZAS', 'FALTAN_JUNTOS'));

-- -----------------------------------------------------------------------------
-- 3. Días que miran los patrones: los evaluables de F14 (N-203) sin los días
--    atípicos del aula, y de cada estudiante solo los últimos `patron_ventana_dias`.
-- -----------------------------------------------------------------------------
create function app.patron_dias(p_anio_id uuid, p_hasta date, p_conf app.alerta_configuracion)
returns table (estudiante_id uuid, aula_id uuid, fecha date, dia integer, clasificacion text)
language sql
stable
set search_path = ''
as $$
  select d.estudiante_id, d.aula_id, d.fecha, extract(isodow from d.fecha)::integer, d.clasificacion
    from (select e.*, row_number() over (partition by e.estudiante_id order by e.fecha desc) as rn
            from app.alerta_dias_evaluables(p_anio_id, p_hasta) e
           where not e.atipico and extract(isodow from e.fecha) <= 5) d
   where d.rn <= p_conf.patron_ventana_dias;
$$;
comment on function app.patron_dias(uuid, date, app.alerta_configuracion) is
  'Días evaluables que miran los patrones (F18, N-236): de lunes a viernes, sin días atípicos y en la ventana de cada estudiante.';

create function app.nombre_dia_semana(p_dia integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select (array['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'])[p_dia];
$$;
comment on function app.nombre_dia_semana(integer) is 'Nombre en plural del día ISO (1 = lunes).';

-- -----------------------------------------------------------------------------
-- 4. P1 · Día de la semana (N-234, N-236). Para cada estudiante, tipo y día:
--    n = días evaluables de ese día (para tardanzas, días que asistió), x = faltas
--    sin justificar (o tardanzas). Se compara con
--      · su propio ritmo en los DEMÁS días, contraído hacia el de su aula; y
--      · lo que pasa en su aula ESE MISMO día (sin contarlo a él),
--    y se toma la mayor de las dos probabilidades (así un viernes flojo de todos
--    no se vuelve patrón de nadie). Cumple si n ≥ patron_minimo_dias, x ≥
--    minimo_eventos, la tasa es al menos factor_minimo veces lo esperado y la cola
--    binomial, multiplicada por 5 (Bonferroni: se miran los 5 días), es ≤ patron_umbral.
--    Histéresis: a quien ya tiene abierto ese patrón (p_abiertos_*) se le admite hasta el
--    doble del umbral, para que un caso en el borde no caduque y se reabra cada noche.
-- -----------------------------------------------------------------------------
create function app.patron_dia_semana(
  p_anio_id uuid, p_hasta date, p_conf app.alerta_configuracion,
  p_abiertos_faltas uuid[] default '{}', p_abiertos_tardanzas uuid[] default '{}'
)
returns table (estudiante_id uuid, aula_id uuid, tipo text, desde date, hasta date, cifras jsonb)
language sql
stable
set search_path = ''
as $$
  with dias as (
    select * from app.patron_dias(p_anio_id, p_hasta, p_conf)
  ),
  actual as (
    select distinct on (d.estudiante_id) d.estudiante_id, d.aula_id
      from dias d order by d.estudiante_id, d.fecha desc
  ),
  eventos as (
    select d.estudiante_id, d.aula_id, d.fecha, d.dia, 'DIA_FALTAS'::text as tipo, d.clasificacion = 'FALTA' as x
      from dias d
    union all
    select d.estudiante_id, d.aula_id, d.fecha, d.dia, 'DIA_TARDANZAS'::text, d.clasificacion = 'TARDANZA'
      from dias d
     where d.clasificacion in ('PUNTUAL', 'TARDANZA', 'TARDANZA_JUSTIFICADA')
  ),
  por_dia as (
    select e.estudiante_id, e.tipo, e.dia, count(*) as n, count(*) filter (where e.x) as x,
           min(e.fecha) as desde, max(e.fecha) as hasta,
           coalesce(array_agg(e.fecha order by e.fecha) filter (where e.x), '{}') as fechas
      from eventos e group by e.estudiante_id, e.tipo, e.dia
  ),
  total as (
    select e.estudiante_id, e.tipo, count(*) as n, count(*) filter (where e.x) as x
      from eventos e group by e.estudiante_id, e.tipo
  ),
  -- Lo propio dentro de su aula actual (para descontarlo de las cifras del aula).
  propio_aula_dia as (
    select e.estudiante_id, e.tipo, e.dia, count(*) as n, count(*) filter (where e.x) as x
      from eventos e join actual a on a.estudiante_id = e.estudiante_id and a.aula_id = e.aula_id
     group by e.estudiante_id, e.tipo, e.dia
  ),
  propio_aula as (
    select p.estudiante_id, p.tipo, sum(p.n) as n, sum(p.x) as x
      from propio_aula_dia p group by p.estudiante_id, p.tipo
  ),
  aula_dia as (
    select e.aula_id, e.tipo, e.dia, count(*) as n, count(*) filter (where e.x) as x
      from eventos e group by e.aula_id, e.tipo, e.dia
  ),
  aula_total as (
    select e.aula_id, e.tipo, count(*) as n, count(*) filter (where e.x) as x
      from eventos e group by e.aula_id, e.tipo
  ),
  cifras as (
    select p.estudiante_id, a.aula_id, p.tipo, p.dia, p.n, p.x, p.desde, p.hasta, p.fechas,
           t.n - p.n as n_otros, t.x - p.x as x_otros,
           ad.n - coalesce(pad.n, 0) as n_aula, ad.x - coalesce(pad.x, 0) as x_aula,
           (at.n - ad.n) - (coalesce(pa.n, 0) - coalesce(pad.n, 0)) as n_aula_otros,
           (at.x - ad.x) - (coalesce(pa.x, 0) - coalesce(pad.x, 0)) as x_aula_otros
      from por_dia p
      join actual a on a.estudiante_id = p.estudiante_id
      join total t on t.estudiante_id = p.estudiante_id and t.tipo = p.tipo
      join aula_dia ad on ad.aula_id = a.aula_id and ad.tipo = p.tipo and ad.dia = p.dia
      join aula_total at on at.aula_id = a.aula_id and at.tipo = p.tipo
      left join propio_aula_dia pad on pad.estudiante_id = p.estudiante_id and pad.tipo = p.tipo and pad.dia = p.dia
      left join propio_aula pa on pa.estudiante_id = p.estudiante_id and pa.tipo = p.tipo
  ),
  probabilidades as (
    select c.*,
           greatest((c.x_otros + p_conf.pseudo_dias
                       * case when c.n_aula_otros > 0 then c.x_aula_otros::numeric / c.n_aula_otros else 0 end)
                    / nullif(c.n_otros + p_conf.pseudo_dias, 0), p_conf.probabilidad_minima) as p_propia,
           greatest(case when c.n_aula > 0 then c.x_aula::numeric / c.n_aula else 0 end, p_conf.probabilidad_minima) as p_aula
      from cifras c
  ),
  evaluado as (
    select q.*, greatest(q.p_propia, q.p_aula) as p,
           case when q.x >= p_conf.minimo_eventos
                then app.binomial_cola(q.n::integer, q.x::integer, greatest(q.p_propia, q.p_aula)) else 1 end as cola
      from probabilidades q
  ),
  ajustado as (
    select e.*, least(1, 5 * e.cola) as cola_ajustada,
           case when (e.tipo = 'DIA_FALTAS' and e.estudiante_id = any (p_abiertos_faltas))
                  or (e.tipo = 'DIA_TARDANZAS' and e.estudiante_id = any (p_abiertos_tardanzas))
                then 2 else 1 end as holgura
      from evaluado e
  ),
  cumplen as (
    select a.*
      from ajustado a
     where a.n >= p_conf.patron_minimo_dias and a.x >= p_conf.minimo_eventos
       and a.x::numeric / a.n >= p_conf.factor_minimo * a.p
       and a.cola_ajustada <= p_conf.patron_umbral * a.holgura
  )
  select c.estudiante_id, c.aula_id, c.tipo, min(c.desde), max(c.hasta),
         jsonb_build_object('dias', jsonb_agg(jsonb_build_object(
           'dia', c.dia, 'nombre', app.nombre_dia_semana(c.dia), 'n', c.n, 'x', c.x,
           'desde', c.desde, 'hasta', c.hasta, 'fechas', to_jsonb(c.fechas),
           'otros', jsonb_build_object('n', c.n_otros, 'x', c.x_otros),
           'aula', jsonb_build_object('n', c.n_aula, 'x', c.x_aula),
           'p_propia', round(c.p_propia, 4), 'p_aula', round(c.p_aula, 4), 'p', round(c.p, 4),
           'tasa', round(c.x::numeric / c.n, 4), 'cola', c.cola, 'cola_ajustada', round(c.cola_ajustada, 10))
           order by c.cola, c.dia))
    from cumplen c
   group by c.estudiante_id, c.aula_id, c.tipo;
$$;
comment on function app.patron_dia_semana(uuid, date, app.alerta_configuracion, uuid[], uuid[]) is
  'P1 (F18, N-234): faltas o tardanzas concentradas en un día de la semana, con sus cifras.';

-- -----------------------------------------------------------------------------
-- 5. P3 · Faltan juntos (N-234, N-236). Para cada par de estudiantes de la misma
--    aula, en los días evaluables que comparten en ella: c = faltas sin justificar
--    el mismo día, f1 y f2 = faltas de cada uno, n = días. Si faltaran sin relación,
--    c sería como una binomial con min(f1, f2) intentos y probabilidad max(f1, f2)/n.
--    Cumple si c ≥ juntos_minimo, c ≥ juntos_proporcion · min(f1, f2) y la cola,
--    multiplicada por la cantidad de pares del aula (Bonferroni), es ≤ juntos_umbral.
--    Devuelve una fila por estudiante con todos sus compañeros de patrón. Histéresis como
--    en P1: a quien ya lo tiene abierto (p_abiertos) se le admite el doble del umbral.
-- -----------------------------------------------------------------------------
create function app.patron_faltan_juntos(
  p_anio_id uuid, p_hasta date, p_conf app.alerta_configuracion, p_abiertos uuid[] default '{}'
)
returns table (estudiante_id uuid, aula_id uuid, desde date, hasta date, cifras jsonb)
language sql
stable
set search_path = ''
as $$
  with dias as (
    select * from app.patron_dias(p_anio_id, p_hasta, p_conf)
  ),
  actual as (
    select distinct on (d.estudiante_id) d.estudiante_id, d.aula_id
      from dias d order by d.estudiante_id, d.fecha desc
  ),
  propios as (
    select d.* from dias d join actual a on a.estudiante_id = d.estudiante_id and a.aula_id = d.aula_id
  ),
  tamano as (
    select p.aula_id, count(distinct p.estudiante_id) as k from propios p group by p.aula_id
  ),
  faltas as (
    select p.estudiante_id, p.aula_id, p.fecha from propios p where p.clasificacion = 'FALTA'
  ),
  pares as (
    select a.estudiante_id as e1, b.estudiante_id as e2, a.aula_id, count(*) as c,
           array_agg(a.fecha order by a.fecha) as fechas
      from faltas a
      join faltas b on b.aula_id = a.aula_id and b.fecha = a.fecha and b.estudiante_id <> a.estudiante_id
     group by a.estudiante_id, b.estudiante_id, a.aula_id
    having count(*) >= p_conf.juntos_minimo
  ),
  cifras as (
    select p.*, t.k, x.n, x.f1, x.f2
      from pares p
      join tamano t on t.aula_id = p.aula_id
      cross join lateral (
        select count(*) as n,
               count(*) filter (where d1.clasificacion = 'FALTA') as f1,
               count(*) filter (where d2.clasificacion = 'FALTA') as f2
          from propios d1
          join propios d2 on d2.estudiante_id = p.e2 and d2.fecha = d1.fecha
         where d1.estudiante_id = p.e1
      ) x
  ),
  evaluado as (
    select c.*, greatest(c.k * (c.k - 1) / 2, 1) as pares_aula,
           (c.f1 * c.f2)::numeric / c.n as esperado,
           app.binomial_cola(least(c.f1, c.f2)::integer, c.c::integer,
                             greatest(greatest(c.f1, c.f2)::numeric / c.n, p_conf.probabilidad_minima)) as cola
      from cifras c
     where c.n > 0
  ),
  cumplen as (
    select e.*, least(1, e.cola * e.pares_aula) as cola_ajustada
      from evaluado e
     where e.c >= p_conf.juntos_proporcion * least(e.f1, e.f2)
       and least(1, e.cola * e.pares_aula)
           <= p_conf.juntos_umbral * case when e.e1 = any (p_abiertos) then 2 else 1 end
  )
  select c.e1, c.aula_id, min(c.fechas[1]), max(c.fechas[cardinality(c.fechas)]),
         jsonb_build_object('pares_aula', max(c.pares_aula), 'companeros', jsonb_agg(jsonb_build_object(
           'estudiante_id', c.e2, 'juntos', c.c, 'faltas_propias', c.f1, 'faltas_otro', c.f2, 'dias', c.n,
           'esperado', round(c.esperado, 2), 'cola', c.cola, 'cola_ajustada', round(c.cola_ajustada, 10),
           'fechas', to_jsonb(c.fechas)) order by c.cola, c.e2))
    from cumplen c
   group by c.e1, c.aula_id;
$$;
comment on function app.patron_faltan_juntos(uuid, date, app.alerta_configuracion, uuid[]) is
  'P3 (F18, N-234): estudiantes de la misma aula que faltan los mismos días más de lo que daría el azar.';

-- -----------------------------------------------------------------------------
-- 6. Explicación con cifras (como RF-ALE-03). Sin nombres: en «faltan juntos» la
--    pantalla muestra a los compañeros (app.resumen_alerta, solo en el detalle).
-- -----------------------------------------------------------------------------
create function app.patron_decimal(p_valor numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select replace(round(p_valor, 1)::text, '.', ',');
$$;
comment on function app.patron_decimal(numeric) is 'Número con una decimal y coma, para las explicaciones.';

create function app.patron_explicacion(p_tipo text, p_cifras jsonb)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_d jsonb := p_cifras -> 'dias' -> 0;
  v_c jsonb := p_cifras -> 'companeros' -> 0;
  v_texto text;
  v_mas text;
begin
  if p_tipo in ('DIA_FALTAS', 'DIA_TARDANZAS') then
    if p_tipo = 'DIA_FALTAS' then
      v_texto := 'Faltó sin justificar ' || (v_d ->> 'x') || ' de ' || (v_d ->> 'n') || ' ' || (v_d ->> 'nombre')
        || ' evaluables (' || to_char((v_d ->> 'desde')::date, 'DD/MM') || '–' || to_char((v_d ->> 'hasta')::date, 'DD/MM')
        || '); los demás días, ' || app.alerta_frase_habitual((v_d -> 'otros' ->> 'x')::bigint, (v_d -> 'otros' ->> 'n')::bigint, 'días')
        || '. En el resto de su aula, los ' || (v_d ->> 'nombre') || ': '
        || app.alerta_frase_habitual((v_d -> 'aula' ->> 'x')::bigint, (v_d -> 'aula' ->> 'n')::bigint, 'estudiante-días') || '.'
        || ' Tantas faltas los ' || (v_d ->> 'nombre');
    else
      v_texto := 'Llegó tarde ' || (v_d ->> 'x') || ' de los ' || (v_d ->> 'n') || ' ' || (v_d ->> 'nombre')
        || ' que asistió (' || to_char((v_d ->> 'desde')::date, 'DD/MM') || '–' || to_char((v_d ->> 'hasta')::date, 'DD/MM')
        || '); los demás días, ' || app.alerta_frase_habitual((v_d -> 'otros' ->> 'x')::bigint, (v_d -> 'otros' ->> 'n')::bigint, 'días asistidos')
        || '. En el resto de su aula, los ' || (v_d ->> 'nombre') || ': '
        || app.alerta_frase_habitual((v_d -> 'aula' ->> 'x')::bigint, (v_d -> 'aula' ->> 'n')::bigint, 'asistencias') || '.'
        || ' Tantas tardanzas los ' || (v_d ->> 'nombre');
    end if;
    v_texto := v_texto || ' pasarían por azar ' || app.alerta_frase_azar((v_d ->> 'cola_ajustada')::numeric)
      || ' (ya contando que se revisan los cinco días de la semana).';
    select string_agg(d ->> 'nombre' || ' (' || (d ->> 'x') || ' de ' || (d ->> 'n') || ')', ', ' order by o)
      into v_mas
      from jsonb_array_elements(p_cifras -> 'dias') with ordinality as t(d, o) where o > 1;
    if v_mas is not null then
      v_texto := v_texto || ' También los ' || v_mas || '.';
    end if;
    return v_texto;
  elsif p_tipo = 'FALTAN_JUNTOS' then
    v_texto := 'Faltó ' || (v_c ->> 'juntos') || ' veces el mismo día que otro estudiante de su aula: '
      || (v_c ->> 'juntos') || ' de sus ' || (v_c ->> 'faltas_propias') || ' faltas sin justificar (el otro estudiante tuvo '
      || (v_c ->> 'faltas_otro') || ') en ' || (v_c ->> 'dias') || ' días evaluables; coincidieron entre el '
      || to_char((v_c -> 'fechas' ->> 0)::date, 'DD/MM') || ' y el '
      || to_char((v_c -> 'fechas' ->> (jsonb_array_length(v_c -> 'fechas') - 1))::date, 'DD/MM')
      || '. Si faltaran sin relación, coincidirían unas ' || app.patron_decimal((v_c ->> 'esperado')::numeric)
      || ' veces; tantas coincidencias pasarían por azar ' || app.alerta_frase_azar((v_c ->> 'cola_ajustada')::numeric)
      || ' (ya contando todos los pares del aula).';
    if jsonb_array_length(p_cifras -> 'companeros') > 1 then
      v_texto := v_texto || ' Coincide también con ' || (jsonb_array_length(p_cifras -> 'companeros') - 1)
        || case when jsonb_array_length(p_cifras -> 'companeros') = 2 then ' estudiante más.' else ' estudiantes más.' end;
    end if;
    return v_texto;
  end if;
  return null;
end;
$$;
comment on function app.patron_explicacion(text, jsonb) is
  'Explicación en español de un patrón (F18) a partir de sus cifras. Sin nombres.';

-- -----------------------------------------------------------------------------
-- 6b. Abrir, actualizar o callar (N-206): la de F14 con el silencio por plazo de los
--     patrones (N-238).
-- -----------------------------------------------------------------------------
create or replace function app.alerta_registrar(
  p_ejecucion_id uuid, p_instante timestamptz, p_tipo text, p_anio_id uuid, p_aula_id uuid, p_estudiante_id uuid,
  p_nivel text, p_desde date, p_hasta date, p_cifras jsonb, p_explicacion text
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_abierta app.alerta_asistencia;
begin
  select * into v_abierta from app.alerta_asistencia a
   where a.tipo = p_tipo and a.estado = 'ABIERTA'
     and ((p_estudiante_id is not null and a.estudiante_id = p_estudiante_id)
          or (p_estudiante_id is null and a.estudiante_id is null and a.aula_id = p_aula_id))
   for update;
  if found then
    update app.alerta_asistencia
       set anio_id = p_anio_id, aula_id = p_aula_id, nivel = p_nivel, desde = p_desde, hasta = p_hasta,
           cifras = p_cifras, explicacion = p_explicacion, actualizada_en = p_instante,
           actualizaciones = actualizaciones + 1, ejecucion_id = p_ejecucion_id
     where id = v_abierta.id;
    return 'ACTUALIZADA';
  end if;
  -- Silencio: una revisada o descartada cuyo periodo se superpone con el nuevo. Para los
  -- patrones (F18, N-238) el periodo abarca toda la ventana, así que el silencio dura un plazo
  -- fijo desde el cierre: pasado, el patrón vuelve a abrirse si se mantiene.
  if p_tipo in ('DIA_FALTAS', 'DIA_TARDANZAS', 'FALTAN_JUNTOS') then
    if exists (select 1 from app.alerta_asistencia a, app.alerta_configuracion c
                where a.tipo = p_tipo and a.estado in ('REVISADA', 'DESCARTADA') and a.estudiante_id = p_estudiante_id
                  and a.cerrada_en >= p_instante - make_interval(days => c.patron_silencio_dias)) then
      return 'SILENCIO';
    end if;
  elsif exists (select 1 from app.alerta_asistencia a
              where a.tipo = p_tipo and a.estado in ('REVISADA', 'DESCARTADA') and a.hasta >= p_desde
                and ((p_estudiante_id is not null and a.estudiante_id = p_estudiante_id)
                     or (p_estudiante_id is null and a.estudiante_id is null and a.aula_id = p_aula_id))) then
    return 'SILENCIO';
  end if;
  insert into app.alerta_asistencia (tipo, anio_id, aula_id, estudiante_id, estado, nivel, desde, hasta, cifras, explicacion,
                                     detectada_en, actualizada_en, ejecucion_id)
  values (p_tipo, p_anio_id, p_aula_id, p_estudiante_id, 'ABIERTA', p_nivel, p_desde, p_hasta, p_cifras, p_explicacion,
          p_instante, p_instante, p_ejecucion_id);
  return 'NUEVA';
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Quién ve (N-235): como F14, pero «faltan juntos» solo el administrador y el
--    auxiliar, porque relaciona a estudiantes entre sí.
-- -----------------------------------------------------------------------------
create or replace function app.alerta_visible(p_alerta app.alerta_asistencia, p_todo boolean, p_cerrados boolean, p_tutorias uuid[])
returns boolean
language sql
stable
set search_path = ''
as $$
  select (p_todo or p_alerta.aula_id = any (coalesce(p_tutorias, '{}')))
     and (p_todo or p_alerta.tipo <> 'FALTAN_JUNTOS')
     and (p_cerrados or exists (select 1 from app.anio_escolar y where y.id = p_alerta.anio_id and y.estado <> 'CERRADO'));
$$;

-- -----------------------------------------------------------------------------
-- 8. Resumen con los compañeros de «faltan juntos» (solo en el detalle).
-- -----------------------------------------------------------------------------
create or replace function app.resumen_alerta(p_id uuid, p_detalle boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id, 'tipo', a.tipo, 'estado', a.estado, 'nivel', a.nivel,
    'desde', a.desde, 'hasta', a.hasta, 'explicacion', a.explicacion,
    'detectada_en', a.detectada_en, 'actualizada_en', a.actualizada_en, 'actualizaciones', a.actualizaciones,
    'cerrada_en', a.cerrada_en, 'cerrada_por', app.nombre_cuenta(a.cerrada_por),
    'nota', a.nota, 'motivo', a.motivo, 'motivo_caducidad', a.motivo_caducidad,
    'estudiante', case when e.id is null then null else jsonb_build_object(
      'id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres) end,
    'aula', jsonb_build_object('id', x.id, 'nombre', app.nombre_aula(x.grado, x.seccion)),
    'anio', jsonb_build_object('id', y.id, 'anio', y.anio, 'estado', y.estado),
    'cifras', case when p_detalle then a.cifras end,
    -- F18 (N-235): en el detalle de «faltan juntos», quiénes son los compañeros (solo lo ven el
    -- administrador y el auxiliar). Se leen al consultar: las cifras guardadas no llevan nombres.
    'companeros', case when p_detalle and a.tipo = 'FALTAN_JUNTOS' then (
      select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'codigo', o.codigo, 'apellidos', o.apellidos,
                                                   'nombres', o.nombres, 'juntos', (c ->> 'juntos')::int)
                                order by (c ->> 'juntos')::int desc, o.apellidos), '[]'::jsonb)
        from jsonb_array_elements(a.cifras -> 'companeros') c
        join app.estudiante o on o.id = (c ->> 'estudiante_id')::uuid) end)
  from app.alerta_asistencia a
  join app.aula x on x.id = a.aula_id
  join app.anio_escolar y on y.id = a.anio_id
  left join app.estudiante e on e.id = a.estudiante_id
  where a.id = p_id;
$$;

-- -----------------------------------------------------------------------------
-- 9. Bandeja: acepta los tipos nuevos en el filtro.
-- -----------------------------------------------------------------------------
create or replace function api.alertas_listar(
  p_estado text default 'ABIERTA',
  p_tipo text default null,
  p_nivel text default null,
  p_aula_id uuid default null,
  p_estudiante_id uuid default null,
  p_limite integer default 50,
  p_desplazamiento integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ambito record;
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_ambito := app.alerta_ambito(v_actor);
  if p_estado is not null and p_estado not in ('ABIERTA', 'REVISADA', 'DESCARTADA', 'CADUCADA') then
    perform app.lanzar('estado_invalido', 'El estado debe ser ABIERTA, REVISADA, DESCARTADA o CADUCADA.', 422);
  end if;
  if p_tipo is not null and p_tipo not in ('FALTAS', 'TARDANZAS', 'RACHA_FALTAS', 'AULA_FALTAS',
                                            'DIA_FALTAS', 'DIA_TARDANZAS', 'FALTAN_JUNTOS') then
    perform app.lanzar('tipo_invalido', 'El tipo de alerta no existe.', 422);
  end if;
  if p_nivel is not null and p_nivel not in ('ALTA', 'MEDIA') then
    perform app.lanzar('nivel_invalido', 'El nivel debe ser ALTA o MEDIA.', 422);
  end if;
  return (
    with visibles as (
      select a.*
        from app.alerta_asistencia a
       where app.alerta_visible(a, v_ambito.todo, v_ambito.cerrados, v_ambito.tutorias)
    ),
    filtradas as (
      select v.*
        from visibles v
       where (p_estado is null or v.estado = p_estado)
         and (p_tipo is null or v.tipo = p_tipo)
         and (p_nivel is null or v.nivel = p_nivel)
         and (p_aula_id is null or v.aula_id = p_aula_id)
         and (p_estudiante_id is null or v.estudiante_id = p_estudiante_id)
    )
    select jsonb_build_object(
      'total', (select count(*) from filtradas),
      'abiertas', (select count(*) from visibles where estado = 'ABIERTA'),
      'limite', v_limite,
      'desplazamiento', v_desplazamiento,
      'filas', coalesce((
        select jsonb_agg(app.resumen_alerta(t.id, false) order by t.orden)
          from (select f.id, row_number() over (
                         order by case when f.estado = 'ABIERTA' then 0 else 1 end,
                                  case when f.nivel = 'ALTA' then 0 else 1 end,
                                  coalesce(f.cerrada_en, f.actualizada_en) desc, f.id) as orden
                  from filtradas f
                 order by orden
                 limit v_limite offset v_desplazamiento) t), '[]'::jsonb)));
end;
$$;

-- -----------------------------------------------------------------------------
-- 9b. Estado del cálculo: expone también los parámetros de los patrones.
-- -----------------------------------------------------------------------------
create or replace function api.alertas_estado()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  perform app.alerta_ambito(v_actor);
  return (
    select jsonb_build_object(
      'activa', c.activa,
      'actualizada_en', c.actualizada_en,
      'actualizada_por', app.nombre_cuenta(c.actualizada_por),
      'configuracion', jsonb_build_object(
        'ventana_reciente', c.ventana_reciente, 'ventana_reciente_minima', c.ventana_reciente_minima,
        'ventana_base', c.ventana_base, 'minimo_base_propia', c.minimo_base_propia,
        'minimo_base_aula_dias', c.minimo_base_aula_dias, 'pseudo_dias', c.pseudo_dias,
        'probabilidad_minima', c.probabilidad_minima, 'umbral_probabilidad', c.umbral_probabilidad,
        'umbral_probabilidad_alta', c.umbral_probabilidad_alta, 'minimo_eventos', c.minimo_eventos,
        'eventos_nivel_alta', c.eventos_nivel_alta, 'factor_minimo', c.factor_minimo, 'racha_minima', c.racha_minima,
        'vigencia_dias', c.vigencia_dias, 'aula_dia_atipico_pct', c.aula_dia_atipico_pct,
        'aula_minimo_estudiantes', c.aula_minimo_estudiantes, 'aula_ventana_reciente', c.aula_ventana_reciente,
        'aula_ventana_base', c.aula_ventana_base, 'aula_desviacion_minima', c.aula_desviacion_minima,
        'aula_z', c.aula_z, 'aula_diferencia_puntos', c.aula_diferencia_puntos,
        -- Patrones (F18, N-236 y N-238).
        'patron_ventana_dias', c.patron_ventana_dias, 'patron_minimo_dias', c.patron_minimo_dias,
        'patron_umbral', c.patron_umbral, 'juntos_minimo', c.juntos_minimo,
        'juntos_proporcion', c.juntos_proporcion, 'juntos_umbral', c.juntos_umbral,
        'patron_silencio_dias', c.patron_silencio_dias, 'patrones_activos', c.patrones_activos),
      'ultima', (select app.resumen_alerta_ejecucion(e.id) from app.alerta_ejecucion e
                  order by e.instante desc limit 1),
      'ejecuciones', coalesce((select jsonb_agg(app.resumen_alerta_ejecucion(e.id) order by e.instante desc)
                                 from (select id, instante from app.alerta_ejecucion order by instante desc limit 10) e), '[]'::jsonb))
    from app.alerta_configuracion c);
end;
$$;

-- -----------------------------------------------------------------------------
-- 9c. Paso de patrones de la ejecución nocturna (F18): día de la semana (P1) y faltan
--     juntos (P3) para los estudiantes evaluados hoy, con el aula de su asignación
--     vigente (como F14) y holgura para los abiertos (histéresis). Son regularidades,
--     no urgencias: nivel MEDIA (N-236). Devuelve cuántas abrió y actualizó.
-- -----------------------------------------------------------------------------
create function app.patrones_ejecutar(
  p_ejecucion_id uuid, p_instante timestamptz, p_anio_id uuid, p_hoy date,
  p_conf app.alerta_configuracion, p_evaluados uuid[],
  out nuevas integer, out actualizadas integer
)
language plpgsql
set search_path = ''
as $$
declare
  r record;
  v_abiertos_f uuid[];
  v_abiertos_t uuid[];
  v_abiertos_j uuid[];
  v_aula uuid;
  v_resultado text;
begin
  nuevas := 0;
  actualizadas := 0;
  if not p_conf.patrones_activos then
    return;
  end if;
  select coalesce(array_agg(a.estudiante_id) filter (where a.tipo = 'DIA_FALTAS'), '{}'),
         coalesce(array_agg(a.estudiante_id) filter (where a.tipo = 'DIA_TARDANZAS'), '{}'),
         coalesce(array_agg(a.estudiante_id) filter (where a.tipo = 'FALTAN_JUNTOS'), '{}')
    into v_abiertos_f, v_abiertos_t, v_abiertos_j
    from app.alerta_asistencia a
   where a.estado = 'ABIERTA' and a.anio_id = p_anio_id;
  for r in
    select p.estudiante_id, p.tipo, p.desde, p.hasta, p.cifras
      from app.patron_dia_semana(p_anio_id, p_hoy, p_conf, v_abiertos_f, v_abiertos_t) p
    union all
    select j.estudiante_id, 'FALTAN_JUNTOS'::text, j.desde, j.hasta, j.cifras
      from app.patron_faltan_juntos(p_anio_id, p_hoy, p_conf, v_abiertos_j) j
  loop
    continue when not (r.estudiante_id = any (p_evaluados));
    select s.aula_id into v_aula
      from app.asignacion_estudiante s
      join app.aula x on x.id = s.aula_id
     where s.estudiante_id = r.estudiante_id and s.anio_id = p_anio_id and s.vigencia @> p_hoy
       and x.estado = 'ACTIVA'
     order by lower(s.vigencia) desc limit 1;
    continue when v_aula is null;
    v_resultado := app.alerta_registrar(p_ejecucion_id, p_instante, r.tipo, p_anio_id, v_aula, r.estudiante_id,
      'MEDIA', r.desde, r.hasta, r.cifras,
      coalesce(app.patron_explicacion(r.tipo, r.cifras), 'Patrón detectado; las cifras están en el detalle.'));
    if v_resultado = 'NUEVA' then
      nuevas := nuevas + 1;
    elsif v_resultado = 'ACTUALIZADA' then
      actualizadas := actualizadas + 1;
    end if;
  end loop;
end;
$$;
comment on function app.patrones_ejecutar(uuid, timestamptz, uuid, date, app.alerta_configuracion, uuid[]) is
  'Paso de patrones (F18) de la ejecución nocturna: abre o actualiza P1 y P3 de los estudiantes evaluados.';

-- Punto de extensión de la ejecución nocturna: lo único que una fase posterior (F19,
-- predicción) reemplaza con `create or replace`, sin copiar app.alertas_ejecutar.
create function app.analisis_extra(
  p_ejecucion_id uuid, p_instante timestamptz, p_anio_id uuid, p_hoy date,
  p_conf app.alerta_configuracion, p_evaluados uuid[],
  out nuevas integer, out actualizadas integer
)
language plpgsql
set search_path = ''
as $$
begin
  select p.nuevas, p.actualizadas into nuevas, actualizadas
    from app.patrones_ejecutar(p_ejecucion_id, p_instante, p_anio_id, p_hoy, p_conf, p_evaluados) p;
end;
$$;
comment on function app.analisis_extra(uuid, timestamptz, uuid, date, app.alerta_configuracion, uuid[]) is
  'Punto de extensión de app.alertas_ejecutar: F18 patrones; F19 suma la puntuación del riesgo.';

-- -----------------------------------------------------------------------------
-- 10. Ejecución: la de F14 con el paso a2) (app.analisis_extra) antes de caducar.
-- -----------------------------------------------------------------------------
create or replace function app.alertas_ejecutar(p_instante timestamptz, p_origen text, p_actor_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_conf app.alerta_configuracion;
  v_hoy date := app.fecha_escolar(p_instante);
  v_ejecucion uuid := gen_random_uuid();
  v_inicio timestamptz := clock_timestamp();
  v_anio app.anio_escolar;
  v_estudiantes integer := 0;
  v_aulas integer := 0;
  v_nuevas integer := 0;
  v_actualizadas integer := 0;
  v_caducadas integer := 0;
  v_altas integer := 0;
  v_n integer;
  v_evaluados uuid[];
  v_aulas_evaluadas uuid[];
  r record;
  v_c text;
  v_racha integer;
  v_eval jsonb;
  v_cifras jsonb;
  v_resultado text;
  v_nivel text;
  v_sd numeric;
  v_z numeric;
  v_dif numeric;
  v_extra_nuevas integer;
  v_extra_actualizadas integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('alertas|ejecucion', 7));
  select * into v_conf from app.alerta_configuracion;
  if not v_conf.activa then
    insert into app.alerta_ejecucion (id, instante, fecha, origen, actor_id, estado)
    values (v_ejecucion, p_instante, v_hoy, p_origen, p_actor_id, 'OMITIDA');
    return jsonb_build_object('ejecucion_id', v_ejecucion, 'estado', 'OMITIDA', 'fecha', v_hoy, 'activa', false,
                              'estudiantes', 0, 'aulas', 0, 'nuevas', 0, 'actualizadas', 0, 'caducadas', 0, 'altas', 0);
  end if;

  begin
    insert into app.alerta_ejecucion (id, instante, fecha, origen, actor_id, estado)
    values (v_ejecucion, p_instante, v_hoy, p_origen, p_actor_id, 'HECHA');

    -- Las alertas abiertas de un año que dejó de estar activo caducan (N-206).
    update app.alerta_asistencia a
       set estado = 'CADUCADA', cerrada_en = p_instante, motivo_caducidad = 'ANIO_NO_ACTIVO'
      from app.anio_escolar y
     where y.id = a.anio_id and a.estado = 'ABIERTA' and y.estado <> 'ACTIVO';
    get diagnostics v_n = row_count;
    v_caducadas := v_caducadas + v_n;

    for v_anio in select * from app.anio_escolar where estado = 'ACTIVO' order by anio loop
      v_evaluados := '{}';
      v_aulas_evaluadas := '{}';

      -- a) Estudiantes con asignación vigente hoy en un aula activa, con sus ventanas.
      for r in
        with vigentes as (
          select s.estudiante_id, s.aula_id
            from app.asignacion_estudiante s
            join app.aula x on x.id = s.aula_id
           where s.anio_id = v_anio.id and s.vigencia @> v_hoy and x.estado = 'ACTIVA'
        ),
        dias as (
          select * from app.alerta_dias_evaluables(v_anio.id, v_hoy)
        ),
        aula_dias as (
          select d.aula_id, d.fecha, bool_or(d.atipico) as atipico, count(*) as n,
                 count(*) filter (where d.clasificacion = 'FALTA') as faltas,
                 count(*) filter (where d.clasificacion in ('PUNTUAL', 'TARDANZA', 'TARDANZA_JUSTIFICADA')) as asistidos,
                 count(*) filter (where d.clasificacion = 'TARDANZA') as tardanzas
            from dias d
           group by d.aula_id, d.fecha
        ),
        propios as (
          select d.estudiante_id, d.fecha, d.clasificacion,
                 d.clasificacion = 'FALTA' as falta,
                 d.clasificacion = 'TARDANZA' as tardanza,
                 d.clasificacion in ('PUNTUAL', 'TARDANZA', 'TARDANZA_JUSTIFICADA') as asistio,
                 row_number() over (partition by d.estudiante_id order by d.fecha desc) as n
            from dias d
            join vigentes v on v.estudiante_id = d.estudiante_id
           where not d.atipico
        ),
        asistidos as (
          select p.estudiante_id, p.fecha, p.tardanza,
                 row_number() over (partition by p.estudiante_id order by p.fecha desc) as n
            from propios p
           where p.asistio
        ),
        ventanas as (
          select v.estudiante_id, v.aula_id,
                 max(p.fecha) as ultimo,
                 count(p.fecha) filter (where p.n <= v_conf.ventana_reciente) as n_r,
                 count(p.fecha) filter (where p.n <= v_conf.ventana_reciente and p.falta) as f_r,
                 min(p.fecha) filter (where p.n <= v_conf.ventana_reciente) as desde_r,
                 max(p.fecha) filter (where p.n <= v_conf.ventana_reciente) as hasta_r,
                 count(p.fecha) filter (where p.n > v_conf.ventana_reciente
                                          and p.n <= v_conf.ventana_reciente + v_conf.ventana_base) as n_b,
                 count(p.fecha) filter (where p.n > v_conf.ventana_reciente
                                          and p.n <= v_conf.ventana_reciente + v_conf.ventana_base and p.falta) as f_b,
                 min(p.fecha) filter (where p.n > v_conf.ventana_reciente
                                        and p.n <= v_conf.ventana_reciente + v_conf.ventana_base) as desde_b,
                 max(p.fecha) filter (where p.n > v_conf.ventana_reciente
                                        and p.n <= v_conf.ventana_reciente + v_conf.ventana_base) as hasta_b,
                 array_agg(p.clasificacion order by p.fecha desc) filter (where p.fecha is not null) as clasificaciones,
                 array_agg(p.fecha order by p.fecha desc) filter (where p.fecha is not null) as fechas
            from vigentes v
            left join propios p on p.estudiante_id = v.estudiante_id
           group by v.estudiante_id, v.aula_id
        ),
        ventanas_t as (
          select a.estudiante_id,
                 count(*) filter (where a.n <= v_conf.ventana_reciente) as np_r,
                 count(*) filter (where a.n <= v_conf.ventana_reciente and a.tardanza) as t_r,
                 min(a.fecha) filter (where a.n <= v_conf.ventana_reciente) as desde_rt,
                 max(a.fecha) filter (where a.n <= v_conf.ventana_reciente) as hasta_rt,
                 count(*) filter (where a.n > v_conf.ventana_reciente
                                    and a.n <= v_conf.ventana_reciente + v_conf.ventana_base) as np_b,
                 count(*) filter (where a.n > v_conf.ventana_reciente
                                    and a.n <= v_conf.ventana_reciente + v_conf.ventana_base and a.tardanza) as t_b,
                 min(a.fecha) filter (where a.n > v_conf.ventana_reciente
                                        and a.n <= v_conf.ventana_reciente + v_conf.ventana_base) as desde_bt,
                 max(a.fecha) filter (where a.n > v_conf.ventana_reciente
                                        and a.n <= v_conf.ventana_reciente + v_conf.ventana_base) as hasta_bt
            from asistidos a
           group by a.estudiante_id
        )
        select w.estudiante_id, w.aula_id, w.ultimo, w.n_r, w.f_r, w.desde_r, w.hasta_r, w.n_b, w.f_b, w.desde_b, w.hasta_b,
               w.clasificaciones, w.fechas,
               coalesce(t.np_r, 0) as np_r, coalesce(t.t_r, 0) as t_r, t.desde_rt, t.hasta_rt,
               coalesce(t.np_b, 0) as np_b, coalesce(t.t_b, 0) as t_b, t.desde_bt, t.hasta_bt,
               coalesce(a.dias_a, 0) as dias_a, coalesce(a.n_a, 0) as n_a, coalesce(a.f_a, 0) as f_a,
               coalesce(a.np_a, 0) as np_a, coalesce(a.t_a, 0) as t_a, a.desde_a, a.hasta_a
          from ventanas w
          left join ventanas_t t on t.estudiante_id = w.estudiante_id
          left join lateral (
            select count(*) as dias_a, sum(x.n) as n_a, sum(x.faltas) as f_a, sum(x.asistidos) as np_a, sum(x.tardanzas) as t_a,
                   min(x.fecha) as desde_a, max(x.fecha) as hasta_a
              from (select ad.* from aula_dias ad
                     where ad.aula_id = w.aula_id and not ad.atipico and ad.fecha < w.desde_r
                     order by ad.fecha desc
                     limit v_conf.ventana_base) x
          ) a on true
         order by w.estudiante_id
      loop
        v_estudiantes := v_estudiantes + 1;
        -- Sin días evaluables recientes no hay nada nuevo que decir (N-203).
        if r.ultimo is null or r.ultimo < v_hoy - v_conf.vigencia_dias then
          continue;
        end if;
        v_evaluados := v_evaluados || r.estudiante_id;

        -- Racha vigente de faltas sin justificar (N-203).
        v_racha := 0;
        if r.clasificaciones is not null then
          foreach v_c in array r.clasificaciones loop
            exit when v_c <> 'FALTA';
            v_racha := v_racha + 1;
          end loop;
        end if;
        if v_racha >= v_conf.racha_minima then
          v_cifras := jsonb_build_object('racha', v_racha, 'desde', r.fechas[v_racha], 'hasta', r.fechas[1],
                                         'fechas', to_jsonb(r.fechas[1:v_racha]));
          v_resultado := app.alerta_registrar(v_ejecucion, p_instante, 'RACHA_FALTAS', v_anio.id, r.aula_id, r.estudiante_id,
            case when v_racha >= v_conf.eventos_nivel_alta then 'ALTA' else 'MEDIA' end,
            r.fechas[v_racha], r.fechas[1], v_cifras, app.alerta_explicacion('RACHA_FALTAS', v_cifras));
          if v_resultado = 'NUEVA' then
            v_nuevas := v_nuevas + 1;
            if v_racha >= v_conf.eventos_nivel_alta then v_altas := v_altas + 1; end if;
          elsif v_resultado = 'ACTUALIZADA' then
            v_actualizadas := v_actualizadas + 1;
          end if;
        end if;

        -- Tasas: solo con línea base del aula suficiente (N-204).
        if r.dias_a >= v_conf.minimo_base_aula_dias then
          if r.n_r >= v_conf.ventana_reciente_minima then
            v_eval := app.alerta_evaluar_tasa(r.n_r::integer, r.f_r::integer, r.n_b::integer, r.f_b::integer, r.n_a::integer, r.f_a::integer, v_conf);
            if (v_eval ->> 'cumple')::boolean then
              v_nivel := v_eval ->> 'nivel';
              v_cifras := v_eval || jsonb_build_object(
                'reciente', jsonb_build_object('n', r.n_r, 'x', r.f_r, 'desde', r.desde_r, 'hasta', r.hasta_r),
                'propia', jsonb_build_object('n', r.n_b, 'x', r.f_b, 'desde', r.desde_b, 'hasta', r.hasta_b,
                                             'usable', r.n_b >= v_conf.minimo_base_propia),
                'aula', jsonb_build_object('dias', r.dias_a, 'n', r.n_a, 'x', r.f_a, 'desde', r.desde_a, 'hasta', r.hasta_a));
              v_resultado := app.alerta_registrar(v_ejecucion, p_instante, 'FALTAS', v_anio.id, r.aula_id, r.estudiante_id,
                v_nivel, r.desde_r, r.hasta_r, v_cifras, app.alerta_explicacion('FALTAS', v_cifras));
              if v_resultado = 'NUEVA' then
                v_nuevas := v_nuevas + 1;
                if v_nivel = 'ALTA' then v_altas := v_altas + 1; end if;
              elsif v_resultado = 'ACTUALIZADA' then
                v_actualizadas := v_actualizadas + 1;
              end if;
            end if;
          end if;
          if r.np_r >= v_conf.ventana_reciente_minima then
            v_eval := app.alerta_evaluar_tasa(r.np_r::integer, r.t_r::integer, r.np_b::integer, r.t_b::integer, r.np_a::integer, r.t_a::integer, v_conf);
            if (v_eval ->> 'cumple')::boolean then
              v_nivel := v_eval ->> 'nivel';
              v_cifras := v_eval || jsonb_build_object(
                'reciente', jsonb_build_object('n', r.np_r, 'x', r.t_r, 'desde', r.desde_rt, 'hasta', r.hasta_rt),
                'propia', jsonb_build_object('n', r.np_b, 'x', r.t_b, 'desde', r.desde_bt, 'hasta', r.hasta_bt,
                                             'usable', r.np_b >= v_conf.minimo_base_propia),
                'aula', jsonb_build_object('dias', r.dias_a, 'n', r.np_a, 'x', r.t_a, 'desde', r.desde_a, 'hasta', r.hasta_a));
              v_resultado := app.alerta_registrar(v_ejecucion, p_instante, 'TARDANZAS', v_anio.id, r.aula_id, r.estudiante_id,
                v_nivel, r.desde_rt, r.hasta_rt, v_cifras, app.alerta_explicacion('TARDANZAS', v_cifras));
              if v_resultado = 'NUEVA' then
                v_nuevas := v_nuevas + 1;
                if v_nivel = 'ALTA' then v_altas := v_altas + 1; end if;
              elsif v_resultado = 'ACTUALIZADA' then
                v_actualizadas := v_actualizadas + 1;
              end if;
            end if;
          end if;
        end if;
      end loop;

      -- b) Aulas activas con estudiantes: tasa diaria de faltas frente a su propia línea base.
      for r in
        with num as (
          select ad.aula_id, ad.fecha, ad.n, ad.faltas, ad.atipico,
                 round(100.0 * ad.faltas / ad.n, 1) as tasa,
                 row_number() over (partition by ad.aula_id order by ad.fecha desc) as rn
            from app.alerta_aula_dias(v_anio.id, v_hoy) ad
           where ad.n > 0
        )
        select x.id as aula_id, app.nombre_aula(x.grado, x.seccion) as aula, max(num.fecha) as ultimo,
               count(*) filter (where num.rn <= v_conf.aula_ventana_reciente) as dias_r,
               avg(num.tasa) filter (where num.rn <= v_conf.aula_ventana_reciente) as media_r,
               min(num.fecha) filter (where num.rn <= v_conf.aula_ventana_reciente) as desde_r,
               max(num.fecha) filter (where num.rn <= v_conf.aula_ventana_reciente) as hasta_r,
               count(*) filter (where num.rn > v_conf.aula_ventana_reciente
                                  and num.rn <= v_conf.aula_ventana_reciente + v_conf.aula_ventana_base) as dias_b,
               avg(num.tasa) filter (where num.rn > v_conf.aula_ventana_reciente
                                       and num.rn <= v_conf.aula_ventana_reciente + v_conf.aula_ventana_base) as media_b,
               stddev_samp(num.tasa) filter (where num.rn > v_conf.aula_ventana_reciente
                                               and num.rn <= v_conf.aula_ventana_reciente + v_conf.aula_ventana_base) as sd_b,
               min(num.fecha) filter (where num.rn > v_conf.aula_ventana_reciente
                                        and num.rn <= v_conf.aula_ventana_reciente + v_conf.aula_ventana_base) as desde_b,
               max(num.fecha) filter (where num.rn > v_conf.aula_ventana_reciente
                                        and num.rn <= v_conf.aula_ventana_reciente + v_conf.aula_ventana_base) as hasta_b,
               jsonb_agg(jsonb_build_object('fecha', num.fecha, 'tasa', num.tasa, 'n', num.n, 'faltas', num.faltas, 'atipico', num.atipico)
                         order by num.fecha) filter (where num.rn <= v_conf.aula_ventana_reciente) as detalle
          from app.aula x
          join num on num.aula_id = x.id
         where x.anio_id = v_anio.id and x.estado = 'ACTIVA'
           and exists (select 1 from app.asignacion_estudiante s where s.aula_id = x.id and s.vigencia @> v_hoy)
         group by x.id, x.grado, x.seccion
         order by x.grado, x.seccion
      loop
        v_aulas := v_aulas + 1;
        if r.ultimo < v_hoy - v_conf.vigencia_dias then
          continue;
        end if;
        v_aulas_evaluadas := v_aulas_evaluadas || r.aula_id;
        if r.dias_r >= v_conf.aula_ventana_reciente and r.dias_b >= v_conf.aula_ventana_base then
          v_sd := greatest(coalesce(r.sd_b, 0), v_conf.aula_desviacion_minima);
          v_dif := r.media_r - r.media_b;
          v_z := v_dif / (v_sd / sqrt(r.dias_r));
          if v_z >= v_conf.aula_z and v_dif >= v_conf.aula_diferencia_puntos then
            v_nivel := case when r.media_r >= 2 * r.media_b then 'ALTA' else 'MEDIA' end;
            v_cifras := jsonb_build_object(
              'aula', r.aula,
              'reciente', jsonb_build_object('dias', r.dias_r, 'media', round(r.media_r, 1), 'desde', r.desde_r, 'hasta', r.hasta_r,
                                             'detalle', r.detalle),
              'propia', jsonb_build_object('dias', r.dias_b, 'media', round(r.media_b, 1), 'desviacion', round(v_sd, 1),
                                           'desde', r.desde_b, 'hasta', r.hasta_b),
              'z', round(v_z, 2), 'diferencia', round(v_dif, 1), 'nivel', v_nivel);
            v_resultado := app.alerta_registrar(v_ejecucion, p_instante, 'AULA_FALTAS', v_anio.id, r.aula_id, null,
              v_nivel, r.desde_r, r.hasta_r, v_cifras, app.alerta_explicacion('AULA_FALTAS', v_cifras));
            if v_resultado = 'NUEVA' then
              v_nuevas := v_nuevas + 1;
              if v_nivel = 'ALTA' then v_altas := v_altas + 1; end if;
            elsif v_resultado = 'ACTUALIZADA' then
              v_actualizadas := v_actualizadas + 1;
            end if;
          end if;
        end if;
      end loop;

      -- a2) Análisis adicional (F18 patrones; F19 predicción): un solo punto de extensión,
      --     app.analisis_extra, para no copiar esta función en cada fase. Va antes de c) para
      --     que lo que abra o actualice no caduque en esta misma ejecución.
      select x.nuevas, x.actualizadas into v_extra_nuevas, v_extra_actualizadas
        from app.analisis_extra(v_ejecucion, p_instante, v_anio.id, v_hoy, v_conf, v_evaluados) x;
      v_nuevas := v_nuevas + v_extra_nuevas;
      v_actualizadas := v_actualizadas + v_extra_actualizadas;

      -- c) Caducar (N-206): lo evaluado que ya no se cumple, sin asignación, aula inhabilitada.
      update app.alerta_asistencia a
         set estado = 'CADUCADA', cerrada_en = p_instante, motivo_caducidad = 'YA_NO_SE_CUMPLE'
       where a.estado = 'ABIERTA' and a.anio_id = v_anio.id and a.ejecucion_id is distinct from v_ejecucion
         and ((a.estudiante_id is not null and a.estudiante_id = any (v_evaluados))
              or (a.estudiante_id is null and a.aula_id = any (v_aulas_evaluadas)))
         -- Con los patrones apagados no se evaluaron: se dejan como están (F18, N-236).
         and (v_conf.patrones_activos or a.tipo not in ('DIA_FALTAS', 'DIA_TARDANZAS', 'FALTAN_JUNTOS'));
      get diagnostics v_n = row_count;
      v_caducadas := v_caducadas + v_n;
      update app.alerta_asistencia a
         set estado = 'CADUCADA', cerrada_en = p_instante, motivo_caducidad = 'SIN_ASIGNACION'
       where a.estado = 'ABIERTA' and a.anio_id = v_anio.id and a.estudiante_id is not null
         and not exists (select 1 from app.asignacion_estudiante s
                          where s.estudiante_id = a.estudiante_id and s.anio_id = v_anio.id and s.vigencia @> v_hoy);
      get diagnostics v_n = row_count;
      v_caducadas := v_caducadas + v_n;
      update app.alerta_asistencia a
         set estado = 'CADUCADA', cerrada_en = p_instante, motivo_caducidad = 'AULA_INHABILITADA'
       where a.estado = 'ABIERTA' and a.anio_id = v_anio.id and a.estudiante_id is null
         and exists (select 1 from app.aula x where x.id = a.aula_id and x.estado <> 'ACTIVA');
      get diagnostics v_n = row_count;
      v_caducadas := v_caducadas + v_n;
    end loop;

    -- d) Un aviso resumen por ejecución con alertas nuevas (N-205), a administradores y auxiliares.
    if v_nuevas > 0 then
      insert into app.aviso_interno (destinatario_id, tipo, titulo, referencia, clave)
      select c.id, 'ALERTAS_ASISTENCIA',
             v_nuevas || case when v_nuevas = 1 then ' alerta nueva' else ' alertas nuevas' end || ' de asistencia por revisar'
               || case when v_altas > 0 then ' (' || v_altas || case when v_altas = 1 then ' alta)' else ' altas)' end else '' end,
             jsonb_build_object('ejecucion_id', v_ejecucion, 'fecha', v_hoy, 'nuevas', v_nuevas, 'altas', v_altas),
             'alertas|' || v_ejecucion::text
        from app.cuenta c
       where c.tipo = 'PERSONAL' and c.estado = 'ACTIVA' and app.roles_vigentes(c.id) && array['ADMIN', 'AUXILIAR']
      on conflict (destinatario_id, clave) do nothing;
    end if;

    -- e) Registro de la ejecución y limpieza de las viejas (N-208).
    delete from app.alerta_ejecucion
     where instante < p_instante - make_interval(days => v_conf.ejecuciones_dias) and id <> v_ejecucion;
    update app.alerta_ejecucion
       set estudiantes = v_estudiantes, aulas = v_aulas, nuevas = v_nuevas, actualizadas = v_actualizadas,
           caducadas = v_caducadas,
           duracion_ms = (extract(epoch from (clock_timestamp() - v_inicio)) * 1000)::integer
     where id = v_ejecucion;
  exception when others then
    -- Se deshace todo lo de esta ejecución; queda el fallo y se avisa (como N-81).
    insert into app.alerta_ejecucion (id, instante, fecha, origen, actor_id, estado, error,
                                      duracion_ms)
    values (v_ejecucion, p_instante, v_hoy, p_origen, p_actor_id, 'FALLO', sqlerrm,
            (extract(epoch from (clock_timestamp() - v_inicio)) * 1000)::integer);
    insert into app.aviso_interno (destinatario_id, tipo, titulo, referencia, clave)
    select c.id, 'ALERTAS_FALLO',
           'Falló el cálculo de las alertas de asistencia · ' || pg_catalog.to_char(v_hoy, 'DD/MM/YYYY'),
           jsonb_build_object('ejecucion_id', v_ejecucion, 'fecha', v_hoy),
           'alertas_fallo|' || v_ejecucion::text
      from app.cuenta c
     where c.tipo = 'PERSONAL' and c.estado = 'ACTIVA' and 'ADMIN' = any (app.roles_vigentes(c.id))
    on conflict (destinatario_id, clave) do nothing;
    return jsonb_build_object('ejecucion_id', v_ejecucion, 'estado', 'FALLO', 'fecha', v_hoy, 'error', sqlerrm,
                              'estudiantes', 0, 'aulas', 0, 'nuevas', 0, 'actualizadas', 0, 'caducadas', 0, 'altas', 0);
  end;

  return jsonb_build_object('ejecucion_id', v_ejecucion, 'estado', 'HECHA', 'fecha', v_hoy, 'activa', true,
                            'estudiantes', v_estudiantes, 'aulas', v_aulas, 'nuevas', v_nuevas,
                            'actualizadas', v_actualizadas, 'caducadas', v_caducadas, 'altas', v_altas,
                            'duracion_ms', (extract(epoch from (clock_timestamp() - v_inicio)) * 1000)::integer);
end;
$$;

-- -----------------------------------------------------------------------------
-- 11. Privilegios: todo lo nuevo es interno.
-- -----------------------------------------------------------------------------
revoke all on function app.patron_dias(uuid, date, app.alerta_configuracion) from public, anon, authenticated, service_role;
revoke all on function app.nombre_dia_semana(integer) from public, anon, authenticated, service_role;
revoke all on function app.patron_dia_semana(uuid, date, app.alerta_configuracion, uuid[], uuid[]) from public, anon, authenticated, service_role;
revoke all on function app.patron_faltan_juntos(uuid, date, app.alerta_configuracion, uuid[]) from public, anon, authenticated, service_role;
revoke all on function app.patron_decimal(numeric) from public, anon, authenticated, service_role;
revoke all on function app.patrones_ejecutar(uuid, timestamptz, uuid, date, app.alerta_configuracion, uuid[])
  from public, anon, authenticated, service_role;
revoke all on function app.analisis_extra(uuid, timestamptz, uuid, date, app.alerta_configuracion, uuid[])
  from public, anon, authenticated, service_role;
revoke all on function app.patron_explicacion(text, jsonb) from public, anon, authenticated, service_role;
