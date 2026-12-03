-- Medición de F18 contra la verdad simulada (solo en la pila de demostración, nunca en otra base).
-- Saca en CSV la cola corregida de TODOS los candidatos a patrón (P1 y P3), sin aplicar el umbral,
-- con el perfil y lo esperado de cada estudiante; el umbral se aplica después en
-- backend/scripts/medir_patrones.py. No cambia nada en la base: pasa a las funciones una copia de
-- la configuración con los umbrales abiertos.
--   docker exec -i -e PGPASSWORD=postgres supabase_db_asistencia-qr-e2e \
--     psql -X -U postgres -d postgres -h 127.0.0.1 -q -At < supabase/demo/colas_patrones.sql > colas.csv
create temp view colas as
  with conf as (
    select jsonb_populate_record(c, '{"patron_umbral": 0.999, "juntos_umbral": 0.999}'::jsonb) as c
      from app.alerta_configuracion c
  ),
  anio as (select id from app.anio_escolar where estado = 'ACTIVO')
  select 'P1' as patron, v.clave, v.perfil, coalesce(v.intensidad, '') as intensidad,
         array_to_string(v.esperado, ' ') as esperado, p.tipo || ':' || (d ->> 'dia') as que,
         (d ->> 'cola_ajustada')::numeric as cola
    from app.patron_dia_semana((select id from anio), app.fecha_escolar(), (select c from conf)) p
    join simulacion.verdad v on v.estudiante_id = p.estudiante_id,
         jsonb_array_elements(p.cifras -> 'dias') d
  union all
  select 'P3', v.clave, v.perfil, coalesce(v.intensidad, ''), array_to_string(v.esperado, ' '), w.clave,
         (c ->> 'cola_ajustada')::numeric
    from app.patron_faltan_juntos((select id from anio), app.fecha_escolar(), (select c from conf)) j
    join simulacion.verdad v on v.estudiante_id = j.estudiante_id,
         jsonb_array_elements(j.cifras -> 'companeros') c
    join simulacion.verdad w on w.estudiante_id = (c ->> 'estudiante_id')::uuid;
\copy (select * from colas order by patron, clave, que) to stdout with csv header
