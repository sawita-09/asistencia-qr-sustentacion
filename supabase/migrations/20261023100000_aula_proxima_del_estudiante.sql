-- =============================================================================
-- Aula próxima del estudiante
-- Requisitos: RF-EST-04, RF-EST-06 · Base Maestra §6.3
-- Qué hace:   un estudiante incorporado con fecha efectiva futura aparecía como
--             «sin aula» hasta esa fecha, aunque su aula ya estaba registrada
--             (observado en la nube: una importación con fecha efectiva de
--             mañana). Ahora:
--               - app.resumen_estudiante agrega `proxima_aula` (la primera
--                 asignación que empieza después de la fecha consultada) cuando
--                 no hay aula vigente;
--               - api.estudiantes_buscar filtra por aula vigente o próxima.
--             No cambia ninguna regla: la asistencia se sigue exigiendo desde la
--             fecha efectiva.
-- Reversión:  volver a las versiones de 20261021100100 y 20261021100200.
-- =============================================================================

create or replace function app.resumen_estudiante(p_estudiante_id uuid, p_sensible boolean, p_fecha date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id,
    'codigo', e.codigo,
    'apellidos', e.apellidos,
    'nombres', e.nombres,
    'aula', (select jsonb_build_object('id', x.id, 'nombre', app.nombre_aula(x.grado, x.seccion),
                                       'anio', a.anio, 'asignacion_id', s.id)
               from app.asignacion_estudiante s
               join app.aula x on x.id = s.aula_id
               join app.anio_escolar a on a.id = s.anio_id
              where s.estudiante_id = e.id and s.vigencia @> p_fecha),
    'proxima_aula', (select jsonb_build_object('id', x.id, 'nombre', app.nombre_aula(x.grado, x.seccion),
                                               'anio', a.anio, 'asignacion_id', s.id, 'desde', lower(s.vigencia))
                       from app.asignacion_estudiante s
                       join app.aula x on x.id = s.aula_id
                       join app.anio_escolar a on a.id = s.anio_id
                      where s.estudiante_id = e.id and lower(s.vigencia) > p_fecha
                        and not exists (select 1 from app.asignacion_estudiante v
                                         where v.estudiante_id = e.id and v.vigencia @> p_fecha)
                      order by lower(s.vigencia)
                      limit 1)
  ) || case when p_sensible then jsonb_build_object(
         'fecha_nacimiento', e.fecha_nacimiento,
         'documento', app.documento_principal(e.id))
       else '{}'::jsonb end
  from app.estudiante e
  where e.id = p_estudiante_id;
$$;

create or replace function api.estudiantes_buscar(
  p_buscar text default null,
  p_aula_id uuid default null,
  p_anio_id uuid default null,
  p_fecha date default null,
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
  v_sensible boolean;
  v_hoy date := app.fecha_escolar();
  v_fecha date;
  v_terminos text[];
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_total integer;
  v_filas jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_sensible := app.roles_vigentes(v_actor.id) && array['ADMIN', 'AUXILIAR'];
  -- El docente consulta solo el día de hoy (no puede recorrer otras fechas).
  v_fecha := case when v_sensible then coalesce(p_fecha, v_hoy) else v_hoy end;

  if nullif(app.texto_busqueda(p_buscar), '') is not null then
    select array_agg(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(t, '\', '\\'), '%', '\%'), '_', '\_'))
      into v_terminos
      from pg_catalog.regexp_split_to_table(app.texto_busqueda(p_buscar), ' ') as t;
  end if;

  with filtradas as (
    select e.id, e.numero, app.texto_busqueda(e.apellidos) as orden_apellidos,
           app.texto_busqueda(e.nombres) as orden_nombres
      from app.estudiante e
      left join app.asignacion_estudiante s on s.estudiante_id = e.id and s.vigencia @> v_fecha
     -- Aula: vigente en la fecha o próxima (una incorporación con fecha efectiva futura).
     where (p_aula_id is null or exists (select 1 from app.asignacion_estudiante t
                                          where t.estudiante_id = e.id and t.aula_id = p_aula_id
                                            and upper(t.vigencia) > v_fecha))
       and (p_anio_id is null or exists (select 1 from app.asignacion_estudiante t
                                          where t.estudiante_id = e.id and t.anio_id = p_anio_id))
       and (v_sensible or s.aula_id in (select app.aulas_asignadas(v_actor.id, v_hoy)))
       and (v_terminos is null or not exists (
             select 1 from unnest(v_terminos) as q(termino)
              where not (
                app.texto_busqueda(e.apellidos || ' ' || e.nombres) like '%' || q.termino || '%'
                or pg_catalog.lower(e.codigo) like '%' || q.termino || '%'
                or (v_sensible and exists (
                      select 1 from app.documento_estudiante d
                       where d.estudiante_id = e.id and d.estado = 'VIGENTE'
                         and pg_catalog.lower(d.numero) like '%' || q.termino || '%')))))
  )
  select (select count(*)::integer from filtradas),
         coalesce((select jsonb_agg(app.resumen_estudiante(p.id, v_sensible, v_fecha)
                                    order by p.orden_apellidos, p.orden_nombres, p.numero)
                     from (select * from filtradas
                            order by orden_apellidos, orden_nombres, numero
                            limit v_limite offset v_desplazamiento) p), '[]'::jsonb)
    into v_total, v_filas;

  return jsonb_build_object('total', v_total, 'limite', v_limite, 'desplazamiento', v_desplazamiento,
                            'fecha', v_fecha, 'filas', v_filas);
end;
$$;

revoke all on function app.resumen_estudiante(uuid, boolean, date) from public, anon, authenticated, service_role;
revoke all on function api.estudiantes_buscar(text, uuid, uuid, date, integer, integer) from public, anon, authenticated, service_role;
grant execute on function api.estudiantes_buscar(text, uuid, uuid, date, integer, integer) to authenticated;
