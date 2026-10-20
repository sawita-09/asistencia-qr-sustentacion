-- =============================================================================
-- Estudiantes: consultas
-- Requisitos: RF-EST-04, RF-ACC-07 · Base Maestra §5 (matriz: documentos y
--             fecha de nacimiento solo ADMIN y AUXILIAR; el docente ve nombre,
--             ID y aula de sus asignaciones), §9.7 (listados con tamaño
--             máximo, orden estable y conteo real) · E-04
-- Qué hace:
--   - api.estudiantes_buscar: búsqueda paginada por nombres, apellidos, ID de
--     estudiante, documento (solo ADMIN y AUXILIAR) y aula. Cada palabra debe
--     aparecer (sin distinguir tildes ni mayúsculas). Orden: apellidos,
--     nombres y número de estudiante (los homónimos salen como filas
--     distintas, con su ID). El docente solo ve, y solo hoy, a los
--     estudiantes de sus aulas asignadas vigentes.
--   - api.estudiante_obtener: ficha completa (ADMIN y AUXILIAR) o resumen sin
--     datos sensibles (docente con el estudiante en sus aulas). Fuera del
--     ámbito responde como si no existiera (404).
--   - api.causas_termino_listar: catálogo para la interfaz.
-- Reversión:  funciones nuevas; se eliminan sin tocar datos.
-- =============================================================================

create function api.estudiantes_buscar(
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
     where (p_aula_id is null or s.aula_id = p_aula_id)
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

create function api.estudiante_obtener(p_estudiante_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_hoy date := app.fecha_escolar();
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  if app.roles_vigentes(v_actor.id) && array['ADMIN', 'AUXILIAR'] then
    if not exists (select 1 from app.estudiante where id = p_estudiante_id) then
      perform app.lanzar('estudiante_no_encontrado', 'No existe ese estudiante.', 404);
    end if;
    return app.detalle_estudiante(p_estudiante_id);
  end if;

  -- Docente: solo estudiantes de sus aulas asignadas vigentes hoy, sin datos sensibles.
  if not exists (select 1 from app.asignacion_estudiante s
                  where s.estudiante_id = p_estudiante_id and s.vigencia @> v_hoy
                    and s.aula_id in (select app.aulas_asignadas(v_actor.id, v_hoy))) then
    perform app.lanzar('estudiante_no_encontrado', 'No existe ese estudiante.', 404);
  end if;
  return app.resumen_estudiante(p_estudiante_id, false, v_hoy);
end;
$$;

create function api.causas_termino_listar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  return (select jsonb_agg(jsonb_build_object('codigo', c.codigo, 'descripcion', c.descripcion,
                                              'manual', c.manual, 'solo_admin', c.solo_admin)
                           order by c.orden)
            from app.causa_termino c);
end;
$$;

revoke all on function api.estudiantes_buscar(text, uuid, uuid, date, integer, integer) from public, anon, authenticated, service_role;
revoke all on function api.estudiante_obtener(uuid) from public, anon, authenticated, service_role;
revoke all on function api.causas_termino_listar() from public, anon, authenticated, service_role;
grant execute on function api.estudiantes_buscar(text, uuid, uuid, date, integer, integer) to authenticated;
grant execute on function api.estudiante_obtener(uuid) to authenticated;
grant execute on function api.causas_termino_listar() to authenticated;
