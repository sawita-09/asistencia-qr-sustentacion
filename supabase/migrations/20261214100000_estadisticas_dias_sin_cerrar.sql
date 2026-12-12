-- =============================================================================
-- Estadísticas: avisar de los días que siguen sin cerrar
-- Requisitos: RF-REP-05/06 (estadísticas) · Base §7.7 (cierre del día)
-- Qué corrige (hallado en la revisión del código del 11/12-12-2026):
--   Las faltas nacen al cerrar el día. Mientras un aula no cierra, sus únicos estados son
--   los de quienes llegaron, y el porcentaje (P+T+U)/(P+T+U+F) da 100 % aunque falte media
--   aula: «Asistencia de hoy 100,0 %» en Inicio durante toda la jornada, y periodos
--   inflados en Estadísticas cuando quedan días sin cerrar.
--   No cambia la fórmula ni ningún conteo: api.estadisticas agrega «dias_sin_cerrar»
--   (días del periodo, hasta hoy, con ingresos en un aula sin cierre vigente) para que las
--   pantallas lo digan en vez de mostrar el porcentaje como definitivo.
-- Misma firma: los privilegios se conservan; se reafirman al final por la regla del proyecto.
-- =============================================================================

CREATE OR REPLACE FUNCTION api.estadisticas(p_desde date, p_hasta date, p_alcance text, p_aula_id uuid DEFAULT NULL::uuid, p_grado integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor app.cuenta;
  v_roles text[];
  v_hoy date := app.fecha_escolar();
  v_aulas uuid[];
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_roles := app.roles_vigentes(v_actor.id);
  if p_desde is null or p_hasta is null or p_hasta < p_desde then
    perform app.lanzar('rango_invalido', 'Indica el rango de fechas (el fin no puede ser anterior al inicio).', 422);
  end if;
  if p_hasta - p_desde > 400 then
    perform app.lanzar('rango_invalido', 'El rango no puede superar un año escolar.', 422);
  end if;
  if p_alcance is null or p_alcance not in ('AULA', 'GRADO', 'SECUNDARIA') then
    perform app.lanzar('alcance_invalido', 'El alcance debe ser AULA, GRADO o SECUNDARIA.', 422);
  end if;
  if p_alcance = 'AULA' then
    perform app.aula_o_error(p_aula_id);
  end if;

  select array_agg(x.id) into v_aulas
    from app.aula x join app.anio_escolar a on a.id = x.anio_id
   where daterange(a.inicio, a.fin + 1) && daterange(p_desde, p_hasta + 1)
     and (p_alcance = 'SECUNDARIA' or (p_alcance = 'GRADO' and x.grado = p_grado) or (p_alcance = 'AULA' and x.id = p_aula_id))
     -- Matriz §5: el auxiliar consulta el año actual (no cerrado); el docente, sus tutorías del año actual.
     and (v_roles && array['ADMIN']
          or (v_roles && array['AUXILIAR'] and a.estado <> 'CERRADO')
          or (a.estado <> 'CERRADO' and x.id in (select app.aulas_asignadas(v_actor.id, v_hoy, 'TUTORIA'))));
  if not (v_roles && array['ADMIN', 'AUXILIAR']) and (p_alcance <> 'AULA' or v_aulas is null) then
    perform app.lanzar('permiso_denegado', 'El docente consulta las estadísticas de sus aulas de tutoría.', 403);
  end if;

  return (
    with estados as (
      select e.*, x.grado
        from app.estado_diario e join app.aula x on x.id = e.aula_id
       where e.aula_id = any (coalesce(v_aulas, '{}')) and e.fecha between p_desde and p_hasta
    ),
    por_aula as (
      select x.id, x.grado, x.seccion,
             count(e.*) filter (where e.clasificacion_final = 'PUNTUAL') p,
             count(e.*) filter (where e.clasificacion_final = 'TARDANZA') t,
             count(e.*) filter (where e.clasificacion_final = 'TARDANZA_JUSTIFICADA') u,
             count(e.*) filter (where e.clasificacion_final = 'FALTA') f,
             count(e.*) filter (where e.clasificacion_final = 'JUSTIFICADA') j,
             count(e.*) filter (where e.clasificacion_final = 'PENDIENTE') pe
        from app.aula x left join estados e on e.aula_id = x.id
       where x.id = any (coalesce(v_aulas, '{}'))
       group by x.id, x.grado, x.seccion
    )
    select jsonb_build_object(
      'desde', p_desde, 'hasta', p_hasta, 'alcance', p_alcance,
      -- Días del periodo que ya tienen ingresos en un aula cuyo cierre todavía no se hizo: ahí
      -- nadie tiene falta aún, así que el porcentaje solo cuenta a quienes llegaron.
      'dias_sin_cerrar', (select count(distinct e.fecha) from estados e
                           where e.fecha <= v_hoy
                             and e.clasificacion_final in ('PUNTUAL', 'TARDANZA', 'TARDANZA_JUSTIFICADA')
                             and not exists (select 1 from app.cierre_diario c
                                              where c.aula_id = e.aula_id and c.fecha = e.fecha
                                                and c.deshecho_en is null)),
      'total', (select app.conteo_asistencia(coalesce(sum(p), 0)::bigint, coalesce(sum(t), 0)::bigint, coalesce(sum(u), 0)::bigint,
                                             coalesce(sum(f), 0)::bigint, coalesce(sum(j), 0)::bigint, coalesce(sum(pe), 0)::bigint) from por_aula),
      'grados', coalesce((select jsonb_agg(jsonb_build_object('grado', g.grado) ||
                                  app.conteo_asistencia(g.p, g.t, g.u, g.f, g.j, g.pe) order by g.grado)
                            from (select grado, sum(p)::bigint p, sum(t)::bigint t, sum(u)::bigint u, sum(f)::bigint f,
                                         sum(j)::bigint j, sum(pe)::bigint pe from por_aula group by grado) g), '[]'::jsonb),
      'aulas', coalesce((select jsonb_agg(jsonb_build_object('aula_id', a.id, 'aula', app.nombre_aula(a.grado, a.seccion)) ||
                                 app.conteo_asistencia(a.p, a.t, a.u, a.f, a.j, a.pe) order by a.grado, a.seccion)
                           from por_aula a), '[]'::jsonb),
      'estudiantes', case when p_alcance = 'AULA' then coalesce((
        select jsonb_agg(jsonb_build_object('estudiante_id', s.id, 'codigo', s.codigo, 'apellidos', s.apellidos,
                                            'nombres', s.nombres) ||
                         app.conteo_asistencia(s.p, s.t, s.u, s.f, s.j, s.pe)
                         order by app.texto_busqueda(s.apellidos), app.texto_busqueda(s.nombres), s.numero)
          from (select es.id, es.codigo, es.apellidos, es.nombres, es.numero,
                       count(*) filter (where e.clasificacion_final = 'PUNTUAL') p,
                       count(*) filter (where e.clasificacion_final = 'TARDANZA') t,
                       count(*) filter (where e.clasificacion_final = 'TARDANZA_JUSTIFICADA') u,
                       count(*) filter (where e.clasificacion_final = 'FALTA') f,
                       count(*) filter (where e.clasificacion_final = 'JUSTIFICADA') j,
                       count(*) filter (where e.clasificacion_final = 'PENDIENTE') pe
                  from estados e join app.estudiante es on es.id = e.estudiante_id
                 group by es.id, es.codigo, es.apellidos, es.nombres, es.numero) s), '[]'::jsonb) end));
end;
$function$;

revoke all on function api.estadisticas(date, date, text, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function api.estadisticas(date, date, text, uuid, integer) to authenticated;
