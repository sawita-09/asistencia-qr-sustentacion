-- =============================================================================
-- Riesgo (F19): «faltas del resto del aula» solo con quienes siguen en el aula
-- Requisitos: RF-PRE-02 · Base Maestra §6.19, N-239 · revisión del 12-12-2026 (hallazgo 43)
-- Qué hace:   app.riesgo_caracteristicas calculaba `tasa_aula` con los últimos 20 días
--             evaluables de CADA estudiante que tuvo días en el aula, incluidos retirados y
--             trasladados (sus días antiguos seguían pesando en la cifra de sus excompañeros).
--             Decisión de la usuaria: cuentan solo los estudiantes con asignación VIGENTE en el
--             aula en la fecha de evaluación (`p_hasta`); de cada uno, sus últimos 20 días
--             evaluables (como en Python, `tasa_aula_otros`). El propio estudiante nunca cuenta.
--             Las otras 7 características no cambian. El mismo cambio, en
--             backend/scripts/riesgo_caracteristicas.py (paridad SQL = Python, N-239).
-- Modelo:     no se reentrena. El simulador con que se entrenó no tiene retiros ni cambios de
--             aula: en sus datos la definición nueva da las mismas cifras que la anterior, así
--             que los coeficientes siguen valiendo.
-- Reversión:  create or replace con la versión de 20261209100000 (no toca datos guardados; la
--             tarea nocturna vuelve a puntuar con la definición vigente).
-- =============================================================================

create or replace function app.riesgo_caracteristicas(p_anio_id uuid, p_hasta date)
returns table (
  estudiante_id uuid, aula_id uuid, fecha date, dias integer,
  f10 integer, f20 integer, f40 integer, racha integer, t20 integer,
  dias_ultima integer, max_dia integer, tasa_aula numeric
)
language sql
stable
set search_path = ''
as $$
  with d as (
    select e.estudiante_id, e.aula_id, e.fecha, e.clasificacion,
           row_number() over (partition by e.estudiante_id order by e.fecha desc) as rn
      from app.alerta_dias_evaluables(p_anio_id, p_hasta) e
     where not e.atipico and extract(isodow from e.fecha) <= 5
  ),
  base as (
    select d.estudiante_id,
           count(*)::integer as n,
           max(d.fecha) as fecha,
           (array_agg(d.aula_id order by d.fecha desc))[1] as aula_id,
           count(*) filter (where d.rn <= 10 and d.clasificacion = 'FALTA')::integer as f10,
           count(*) filter (where d.rn <= 20 and d.clasificacion = 'FALTA')::integer as f20,
           count(*) filter (where d.rn <= 40 and d.clasificacion = 'FALTA')::integer as f40,
           (coalesce(min(d.rn) filter (where d.clasificacion <> 'FALTA'), count(*) + 1) - 1)::integer as racha,
           count(*) filter (where d.rn <= 20 and d.clasificacion = 'TARDANZA')::integer as t20,
           coalesce(min(d.rn) filter (where d.rn <= 40 and d.clasificacion = 'FALTA') - 1, 40)::integer as dias_ultima
      from d
     group by d.estudiante_id
    having count(*) >= 40
  ),
  por_dia as (
    select x.estudiante_id, max(x.c)::integer as max_dia
      from (select d.estudiante_id, extract(isodow from d.fecha) as dow, count(*) as c
              from d where d.rn <= 40 and d.clasificacion = 'FALTA'
             group by d.estudiante_id, extract(isodow from d.fecha)) x
     group by x.estudiante_id
  ),
  -- Últimos 20 días evaluables de cada estudiante.
  propio as (
    select d.estudiante_id, count(*) as n, count(*) filter (where d.clasificacion = 'FALTA') as f
      from d where d.rn <= 20 group by d.estudiante_id
  ),
  -- Aula de la asignación vigente en la fecha de evaluación: retirados y trasladados no
  -- cuentan en el aula que dejaron (hallazgo 43).
  vigente as (
    select s.estudiante_id, s.aula_id
      from app.asignacion_estudiante s
     where s.anio_id = p_anio_id and s.vigencia @> p_hasta
  ),
  aula as (
    select v.aula_id, sum(p.n) as n, sum(p.f) as f
      from propio p join vigente v on v.estudiante_id = p.estudiante_id
     group by v.aula_id
  )
  select b.estudiante_id, b.aula_id, b.fecha, b.n, b.f10, b.f20, b.f40, b.racha, b.t20,
         b.dias_ultima, coalesce(pd.max_dia, 0),
         -- El resto del aula: los vigentes en ella, sin el propio estudiante (si es vigente ahí).
         case when coalesce(a.n, 0) - (case when vb.aula_id = b.aula_id then p.n else 0 end) > 0
              then round((a.f - (case when vb.aula_id = b.aula_id then p.f else 0 end))::numeric
                         / (a.n - (case when vb.aula_id = b.aula_id then p.n else 0 end)), 4)
              else 0 end
    from base b
    left join por_dia pd on pd.estudiante_id = b.estudiante_id
    join propio p on p.estudiante_id = b.estudiante_id
    left join vigente vb on vb.estudiante_id = b.estudiante_id
    left join aula a on a.aula_id = b.aula_id;
$$;
comment on function app.riesgo_caracteristicas(uuid, date) is
  'Características del riesgo de inasistencia (F19, N-239) al cierre de una fecha; igual que riesgo_caracteristicas.py. '
  '«tasa_aula» cuenta solo a los estudiantes con asignación vigente en el aula en esa fecha.';

-- Privilegios: función interna, igual que en 20261209100000 (sin concesiones).
revoke all on function app.riesgo_caracteristicas(uuid, date) from public, anon, authenticated, service_role;
