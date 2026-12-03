-- Medición de F18 contra la verdad simulada (solo en la pila de demostración, nunca en otra base).
-- Saca en CSV la cola corregida de TODOS los candidatos a patrón (P1 y P3), sin aplicar el umbral,
-- con el perfil y lo esperado de cada estudiante; el umbral se aplica después en
-- backend/scripts/medir_patrones.py. Sube los umbrales un momento y los deja como estaban.
--   docker exec -i -e PGPASSWORD=postgres supabase_db_asistencia-qr-e2e \
--     psql -X -U postgres -d postgres -h 127.0.0.1 -q -At < supabase/demo/colas_patrones.sql > colas.csv
create temp table umbrales as select patron_umbral, juntos_umbral from app.alerta_configuracion;
update app.alerta_configuracion set patron_umbral = 0.999, juntos_umbral = 0.999;
\copy (select 'P1' as patron, v.clave, v.perfil, coalesce(v.intensidad, '') as intensidad, array_to_string(v.esperado, ' ') as esperado, p.tipo || ':' || (d ->> 'nombre') as que, (d ->> 'cola_ajustada')::numeric as cola from app.patron_dia_semana((select id from app.anio_escolar where estado = 'ACTIVO'), app.fecha_escolar(), (select c from app.alerta_configuracion c)) p join simulacion.verdad v on v.estudiante_id = p.estudiante_id, jsonb_array_elements(p.cifras -> 'dias') d union all select 'P3', v.clave, v.perfil, coalesce(v.intensidad, ''), array_to_string(v.esperado, ' '), w.clave, (c ->> 'cola_ajustada')::numeric from app.patron_faltan_juntos((select id from app.anio_escolar where estado = 'ACTIVO'), app.fecha_escolar(), (select c from app.alerta_configuracion c)) j join simulacion.verdad v on v.estudiante_id = j.estudiante_id, jsonb_array_elements(j.cifras -> 'companeros') c join simulacion.verdad w on w.estudiante_id = (c ->> 'estudiante_id')::uuid) to stdout with csv header
update app.alerta_configuracion c set patron_umbral = u.patron_umbral, juntos_umbral = u.juntos_umbral from umbrales u;
