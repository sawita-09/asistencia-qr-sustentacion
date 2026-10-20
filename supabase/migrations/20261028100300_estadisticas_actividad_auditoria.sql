-- =============================================================================
-- Estadísticas de asistencia, resumen de actividad y consulta de auditoría
-- Requisitos: RF-REP-05, RF-REP-06, RF-REP-07, RF-REP-08, RF-AUD-01 · Base
--             Maestra §5 (matriz), §9.4 · escenario E-20
-- Qué hace:
--   - api.estadisticas: conteos por secundaria, grado, aula y (en un aula)
--     estudiante, desde el estado diario (la misma fuente que el reporte).
--     Se suman conteos (nunca se promedian porcentajes) y cada día cuenta en
--     el aula donde estaba el estudiante (un traslado no duplica).
--     % = (puntuales + T + U) / (puntuales + T + U + F), un decimal; J queda
--     fuera; sin denominador, «sin días evaluables» (null). Los pendientes se
--     informan aparte (RF-REP-07). ADMIN: cualquier año; AUXILIAR: años no
--     cerrados; DOCENTE: solo sus tutorías vigentes, año actual.
--   - api.actividad_resumen: por persona, ingresos, salidas, correcciones y
--     cierres confirmados (los reintentos no suman: cada hecho tiene su
--     operation_id); los procesos automáticos aparte. No califica. ADMIN ve a
--     todos; el auxiliar, solo lo suyo.
--   - api.auditoria_consultar: actor o sistema, acción, entidad, motivo,
--     cambios, instante y request_id, paginada. ADMIN: toda; AUXILIAR: solo
--     su propia actividad.
-- Reversión:  funciones nuevas; se eliminan sin tocar datos.
-- =============================================================================

-- Conteos de un conjunto de estados diarios → jsonb con el porcentaje (RF-REP-06).
create function app.conteo_asistencia(p_puntuales bigint, p_tardanzas bigint, p_tardanzas_just bigint,
                                      p_faltas bigint, p_justificadas bigint, p_pendientes bigint)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'puntuales', p_puntuales, 'tardanzas', p_tardanzas, 'tardanzas_justificadas', p_tardanzas_just,
    'faltas', p_faltas, 'justificadas', p_justificadas, 'pendientes', p_pendientes,
    'porcentaje', case when p_puntuales + p_tardanzas + p_tardanzas_just + p_faltas = 0 then null
                       else round(100.0 * (p_puntuales + p_tardanzas + p_tardanzas_just)
                                  / (p_puntuales + p_tardanzas + p_tardanzas_just + p_faltas), 1) end);
$$;

create function api.estadisticas(
  p_desde date,
  p_hasta date,
  p_alcance text,
  p_aula_id uuid default null,
  p_grado integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

-- RF-REP-08: resumen de actividad (conteos confirmados; sin calificar).
create function api.actividad_resumen(p_desde date, p_hasta date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_todos boolean;
  v_inicio timestamptz;
  v_fin timestamptz;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  v_todos := app.roles_vigentes(v_actor.id) && array['ADMIN'];
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 400 then
    perform app.lanzar('rango_invalido', 'Indica un rango de fechas válido (hasta un año).', 422);
  end if;
  v_inicio := (p_desde::timestamp) at time zone (select zona_horaria from app.institucion);
  v_fin := ((p_hasta + 1)::timestamp) at time zone (select zona_horaria from app.institucion);

  return jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta,
    'personas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'cuenta_id', c.id, 'nombre', c.nombres || ' ' || c.apellidos,
               'ingresos_qr', (select count(*) from app.hecho_asistencia h where h.actor_id = c.id and h.origen = 'QR'
                                 and h.tipo = 'INGRESO' and h.registrada_en >= v_inicio and h.registrada_en < v_fin),
               'ingresos_manuales', (select count(*) from app.hecho_asistencia h where h.actor_id = c.id and h.origen = 'MANUAL'
                                       and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA')
                                       and h.registrada_en >= v_inicio and h.registrada_en < v_fin),
               'salidas', (select count(*) from app.hecho_asistencia h where h.actor_id = c.id
                             and h.tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL')
                             and h.registrada_en >= v_inicio and h.registrada_en < v_fin),
               'correcciones', (select count(*) from app.regularizacion r where r.actor_id = c.id
                                  and r.creada_en >= v_inicio and r.creada_en < v_fin)
                             + (select count(*) from app.justificacion j where j.creada_por = c.id
                                  and j.creada_en >= v_inicio and j.creada_en < v_fin)
                             + (select count(*) from app.hecho_asistencia h where h.anulado_por = c.id
                                  and h.anulado_en >= v_inicio and h.anulado_en < v_fin),
               'cierres_diarios', (select count(*) from app.cierre_diario d where d.responsable_id = c.id
                                     and d.hora_efectiva >= v_inicio and d.hora_efectiva < v_fin),
               'cierres_mensuales', (select count(*) from app.cierre_mensual m where m.cerrado_por = c.id
                                       and m.cerrado_en >= v_inicio and m.cerrado_en < v_fin))
             order by c.apellidos, c.nombres)
        from app.cuenta c
       where c.tipo = 'PERSONAL' and (v_todos or c.id = v_actor.id)
         and (app.roles_vigentes(c.id) && array['ADMIN', 'AUXILIAR'] or c.id = v_actor.id)), '[]'::jsonb),
    -- Los procesos automáticos (E2) aparecen aparte, no como una persona.
    'automaticos', case when v_todos then jsonb_build_object(
      'cierres_diarios', (select count(*) from app.cierre_diario d where d.modalidad = 'AUTOMATICO'
                            and d.hora_efectiva >= v_inicio and d.hora_efectiva < v_fin)) end);
end;
$$;

-- RF-AUD-01: consulta de auditoría (ADMIN: institucional; AUXILIAR: la propia).
create function api.auditoria_consultar(
  p_desde date,
  p_hasta date,
  p_accion text default null,
  p_entidad text default null,
  p_entidad_id text default null,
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
  v_todos boolean;
  v_inicio timestamptz;
  v_fin timestamptz;
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_accion text := nullif(pg_catalog.btrim(coalesce(p_accion, '')), '');
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  v_todos := app.roles_vigentes(v_actor.id) && array['ADMIN'];
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 400 then
    perform app.lanzar('rango_invalido', 'Indica un rango de fechas válido (hasta un año).', 422);
  end if;
  v_inicio := (p_desde::timestamp) at time zone (select zona_horaria from app.institucion);
  v_fin := ((p_hasta + 1)::timestamp) at time zone (select zona_horaria from app.institucion);

  return (
    with filtradas as (
      select a.* from app.auditoria a
       where a.ocurrido_en >= v_inicio and a.ocurrido_en < v_fin
         and (v_todos or a.actor_id = v_actor.id)
         and (v_accion is null or a.accion like v_accion || '%')
         and (p_entidad is null or a.entidad = p_entidad)
         and (p_entidad_id is null or a.entidad_id = p_entidad_id)
    )
    select jsonb_build_object(
      'total', (select count(*) from filtradas),
      'limite', v_limite, 'desplazamiento', v_desplazamiento,
      'filas', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', f.id, 'ocurrido_en', f.ocurrido_en, 'tipo_actor', f.tipo_actor,
                  'actor', case when f.tipo_actor = 'SISTEMA' then f.actor_sistema else app.nombre_cuenta(f.actor_id) end,
                  'accion', f.accion, 'entidad', f.entidad, 'entidad_id', f.entidad_id, 'motivo', f.motivo,
                  'antes', f.antes, 'despues', f.despues, 'request_id', f.request_id) order by f.ocurrido_en desc, f.id desc)
                 from (select * from filtradas order by ocurrido_en desc, id desc
                        limit v_limite offset v_desplazamiento) f), '[]'::jsonb)));
end;
$$;

revoke all on function app.conteo_asistencia(bigint, bigint, bigint, bigint, bigint, bigint) from public, anon, authenticated, service_role;
revoke all on function api.estadisticas(date, date, text, uuid, integer) from public, anon, authenticated, service_role;
revoke all on function api.actividad_resumen(date, date) from public, anon, authenticated, service_role;
revoke all on function api.auditoria_consultar(date, date, text, text, text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function api.estadisticas(date, date, text, uuid, integer) to authenticated;
grant execute on function api.actividad_resumen(date, date) to authenticated;
grant execute on function api.auditoria_consultar(date, date, text, text, text, integer, integer) to authenticated;
