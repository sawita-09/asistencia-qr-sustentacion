-- Medición de F19 en la pila de demostración (datos SIMULADOS), «mirando atrás»: qué habría dicho
-- el modelo al cierre de una fecha y qué pasó de verdad en los 20 días evaluables siguientes.
-- Solo lectura; nunca contra otra base.
--   docker exec -i -e PGPASSWORD=postgres supabase_db_asistencia-qr-e2e \
--     psql -X -U postgres -d postgres -h 127.0.0.1 -v hasta=2026-10-30 < supabase/demo/riesgo_mirar_atras.sql
\set ON_ERROR_STOP on
\pset footer off
with anio as (select id from app.anio_escolar where estado = 'ACTIVO'),
ev as (
  select * from app.riesgo_evaluar((select id from anio), :'hasta'::date)
),
futuro as (
  select d.estudiante_id, count(*) filter (where d.clasificacion = 'FALTA') as faltas
    from (select e.*, row_number() over (partition by e.estudiante_id order by e.fecha) as rn
            from app.alerta_dias_evaluables((select id from anio), app.fecha_escolar()) e
           where not e.atipico and extract(isodow from e.fecha) <= 5 and e.fecha > :'hasta'::date) d
   where d.rn <= 20
   group by d.estudiante_id
  having count(*) >= 20
),
todo as (
  select ev.estudiante_id, ev.nivel, ev.probabilidad, (ev.caracteristicas ->> 'f20')::int >= 2 as regla,
         f.faltas >= 3 as positivo, v.perfil
    from ev join futuro f using (estudiante_id)
    left join simulacion.verdad v on v.estudiante_id = ev.estudiante_id
)
select 'Nivel ' || nivel as grupo, count(*) as estudiantes, count(*) filter (where positivo) as con_3_o_mas_faltas,
       round(100.0 * count(*) filter (where positivo) / count(*), 0) as precision_pct
  from todo group by nivel
union all
select 'Regla simple (f20 ≥ 2)', count(*) filter (where regla), count(*) filter (where regla and positivo),
       round(100.0 * count(*) filter (where regla and positivo) / nullif(count(*) filter (where regla), 0), 0)
  from todo
union all
select 'Todos (prevalencia)', count(*), count(*) filter (where positivo), round(100.0 * count(*) filter (where positivo) / count(*), 0)
  from todo
order by 1;

-- Exhaustividad: de los que sí tuvieron 3 o más faltas, cuántos estaban en alto o medio.
with anio as (select id from app.anio_escolar where estado = 'ACTIVO'),
ev as (select * from app.riesgo_evaluar((select id from anio), :'hasta'::date)),
futuro as (
  select d.estudiante_id, count(*) filter (where d.clasificacion = 'FALTA') as faltas
    from (select e.*, row_number() over (partition by e.estudiante_id order by e.fecha) as rn
            from app.alerta_dias_evaluables((select id from anio), app.fecha_escolar()) e
           where not e.atipico and extract(isodow from e.fecha) <= 5 and e.fecha > :'hasta'::date) d
   where d.rn <= 20 group by d.estudiante_id having count(*) >= 20
)
select count(*) as positivos,
       count(*) filter (where ev.nivel = 'ALTO') as en_alto,
       count(*) filter (where ev.nivel in ('ALTO', 'MEDIO')) as en_alto_o_medio,
       count(*) filter (where (ev.caracteristicas ->> 'f20')::int >= 2) as marcados_por_la_regla
  from ev join futuro f using (estudiante_id)
 where f.faltas >= 3;

-- Por perfil simulado: quiénes son los de riesgo alto.
with anio as (select id from app.anio_escolar where estado = 'ACTIVO'),
ev as (select * from app.riesgo_evaluar((select id from anio), :'hasta'::date))
select v.perfil, count(*) as en_alto
  from ev join simulacion.verdad v on v.estudiante_id = ev.estudiante_id
 where ev.nivel = 'ALTO'
 group by v.perfil order by 2 desc;
