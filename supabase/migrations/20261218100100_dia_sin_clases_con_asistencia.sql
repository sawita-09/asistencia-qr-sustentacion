-- =============================================================================
-- Día sin clases sobre un día con asistencia: se rechaza si ya llegó un tercio del aula,
-- y los días no lectivos dejan de contar en los conteos
-- Requisitos: RF-CAL (excepciones del calendario), RF-REP-05/06 · Base §7.2 · revisión del
--             código del 11/12-12-2026, hallazgo 34
-- Qué corrige:
--   1. api.calendario_excepcion_crear permitía declarar NO_LECTIVO un día en el que un aula ya
--      tenía su asistencia tomada; solo abría un caso en «Registros por revisar» y las faltas
--      de ese día seguían contando. Ahora (decisión de la responsable) se rechaza con 409
--      «dia_con_asistencia» si en ALGUNA aula afectada marcaron ingreso (no anulado) un tercio o
--      más de sus estudiantes asignados ese día. «Afectada» = aula cuyo día pasa a decidirlo
--      esta regla (app.dia_escolar después de insertarla, en la misma transacción): una regla
--      de aula manda sobre una de grado o institución. Por debajo de un tercio se permite como
--      antes y abre el caso de siempre. También vale para «Varios días» (crear_rango llama a
--      esta función por cada día: si uno choca, no se guarda ninguno).
--   2. api.estadisticas, api.ranking_faltas, app.conteo_familia y app.conteo_estudiante_aulas
--      ya no cuentan los estados de un día que hoy es no lectivo para su aula
--      (app.dia_escolar(aula, fecha).lectivo). «dias_sin_cerrar» de api.estadisticas usa los
--      mismos estados: un día sin clases ya no se informa como «sin cerrar».
-- Mismas firmas: se conservan los privilegios; se reafirman al final por la regla del proyecto.
-- Reversión: reaplicar las versiones de 20261027100100 (calendario_excepcion_crear),
--            20261214100000 (estadisticas), 20261206100000 (ranking_faltas),
--            20261109100000 (conteo_familia) y 20261204100000 (conteo_estudiante_aulas).
-- =============================================================================

-- 1. Crear una excepción del calendario ----------------------------------------------------
create or replace function api.calendario_excepcion_crear(
  p_operation_id uuid,
  p_anio_id uuid,
  p_fecha date,
  p_alcance text,
  p_grado integer,
  p_aula_id uuid,
  p_tipo text,
  p_hora_interrupcion time,
  p_motivo text,
  p_categoria text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_anio app.anio_escolar;
  v_aula app.aula;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_resultado jsonb;
  v_con_asistencia text;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_fecha is null then
    perform app.lanzar('fecha_requerida', 'Indica la fecha.', 422);
  end if;
  if p_alcance is null or p_alcance not in ('INSTITUCION', 'GRADO', 'AULA') then
    perform app.lanzar('alcance_invalido', 'El alcance debe ser INSTITUCION, GRADO o AULA.', 422);
  end if;
  if p_tipo is null or p_tipo not in ('NO_LECTIVO', 'JORNADA_ESPECIAL', 'INTERRUPCION') then
    perform app.lanzar('tipo_invalido', 'El tipo debe ser NO_LECTIVO, JORNADA_ESPECIAL o INTERRUPCION.', 422);
  end if;
  if (p_tipo = 'INTERRUPCION') <> (p_hora_interrupcion is not null) then
    perform app.lanzar('hora_interrupcion_invalida', 'La interrupción lleva hora; los demás tipos, no.', 422);
  end if;
  if p_alcance = 'GRADO' and (p_grado is null or not exists (select 1 from app.grado where numero = p_grado)) then
    perform app.lanzar('grado_invalido', 'El grado debe estar entre 1 y 5.', 422);
  end if;
  if p_categoria is not null and (p_tipo <> 'NO_LECTIVO' or p_categoria not in ('FERIADO', 'VACACIONES', 'SIN_CLASES')) then
    perform app.lanzar('categoria_invalida',
      'La categoría (FERIADO, VACACIONES o SIN_CLASES) solo se indica en un día no lectivo.', 422);
  end if;
  if p_alcance = 'AULA' and p_aula_id is null then
    perform app.lanzar('aula_requerida', 'Indica el aula.', 422);
  end if;

  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'fecha', p_fecha, 'alcance', p_alcance,
    'grado', case when p_alcance = 'GRADO' then p_grado end,
    'aula_id', case when p_alcance = 'AULA' then p_aula_id end,
    'tipo', p_tipo, 'hora_interrupcion', p_hora_interrupcion, 'motivo', v_motivo, 'categoria', p_categoria);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'calendario.excepcion_crear', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_anio := app.anio_o_error(p_anio_id);
  perform app.exigir_anio_modificable(v_anio);
  if p_fecha < v_anio.inicio or p_fecha > v_anio.fin then
    perform app.lanzar('fecha_fuera_del_anio', 'La fecha debe estar dentro del año escolar.', 422);
  end if;
  if p_alcance = 'AULA' then
    v_aula := app.aula_o_error(p_aula_id);
    if v_aula.anio_id <> p_anio_id then
      perform app.lanzar('aula_de_otro_anio', 'El aula no pertenece a ese año escolar.', 422);
    end if;
  end if;
  if exists (select 1 from app.calendario_excepcion
              where fecha = p_fecha and alcance = p_alcance
                and coalesce(grado, 0) = coalesce(case when p_alcance = 'GRADO' then p_grado end, 0)
                and coalesce(aula_id, '00000000-0000-0000-0000-000000000000'::uuid)
                    = coalesce(case when p_alcance = 'AULA' then p_aula_id end, '00000000-0000-0000-0000-000000000000'::uuid)) then
    perform app.lanzar('excepcion_duplicada',
      'Ya existe una regla con el mismo alcance para esa fecha. Elimínala antes de crear otra.', 409);
  end if;

  insert into app.calendario_excepcion (anio_id, fecha, alcance, grado, aula_id, tipo, hora_interrupcion, motivo, creada_por, categoria)
  values (p_anio_id, p_fecha, p_alcance,
          case when p_alcance = 'GRADO' then p_grado end,
          case when p_alcance = 'AULA' then p_aula_id end,
          p_tipo, p_hora_interrupcion, v_motivo, v_actor.id, p_categoria)
  returning id into v_id;

  -- Hallazgo 34: un día sin clases no se declara sobre un aula en la que ya llegó un tercio o
  -- más de sus estudiantes. Se mira después de insertar: así app.dia_escolar dice qué aulas
  -- pasan a depender de esta regla (la de aula manda sobre la de grado o institución). El
  -- error deshace la inserción.
  if p_tipo = 'NO_LECTIVO' then
    select string_agg(t.aula || ' (' || t.llegaron || ' de ' || t.asignados || ' estudiantes)', ', '
                      order by t.grado, t.seccion)
      into v_con_asistencia
      from (select x.grado, x.seccion, app.nombre_aula(x.grado, x.seccion) as aula,
                   (select count(*) from app.asignacion_estudiante s
                     where s.aula_id = x.id and s.vigencia @> p_fecha) as asignados,
                   (select count(distinct h.estudiante_id) from app.hecho_asistencia h
                     where h.aula_id = x.id and h.fecha = p_fecha
                       and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') and h.anulado_en is null) as llegaron
              from app.aula x
             where x.anio_id = p_anio_id
               and (select d.excepcion_id from app.dia_escolar(x.id, p_fecha) d) = v_id) t
     where t.asignados > 0 and t.llegaron * 3 >= t.asignados;
    if v_con_asistencia is not null then
      perform app.lanzar('dia_con_asistencia',
        'El ' || pg_catalog.to_char(p_fecha, 'DD/MM/YYYY') || ' ya tiene asistencia registrada en '
        || v_con_asistencia || '. No se puede declarar sin clases.', 409);
    end if;
  end if;

  v_resultado := app.resumen_calendario_excepcion(v_id);
  perform app.auditar('calendario.excepcion_crear', 'calendario_excepcion', v_id::text, null, v_resultado, v_motivo);
  -- §7.2: sobre fechas con registros, caso en revisión; nada se recalcula en silencio.
  v_resultado := v_resultado || jsonb_build_object('caso_revision_id', app.revisar_cambio_calendario(v_resultado, 'CREAR'));
  perform app.idempotencia_registrar(p_operation_id, 'calendario.excepcion_crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- 2. Estadísticas (versión de 20261214100000 + filtro de días lectivos) ---------------------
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
         -- Hallazgo 34: un día declarado sin clases después de tener registros no cuenta.
         and (select d.lectivo from app.dia_escolar(e.aula_id, e.fecha) d)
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


-- 3. Ranking de faltas (versión de 20261206100000 + filtro de días lectivos) -----------------
create or replace function api.ranking_faltas(
  p_desde date,
  p_hasta date,
  p_aula_id uuid default null,
  p_grado integer default null,
  p_limite integer default 5
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_aulas uuid[];  -- null: todas (administrador y auxiliar)
  v_anio app.anio_escolar;
  v_desde date;
  v_hasta date;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  if p_desde is null or p_hasta is null or p_desde > p_hasta then
    perform app.lanzar('rango_invalido', 'Indica un periodo válido.', 422);
  end if;
  if not (app.roles_vigentes(v_actor.id) && array['ADMIN', 'AUXILIAR']) then
    -- Matriz §5: el historial lo consulta el tutor, de sus tutorías.
    v_aulas := array(select app.aulas_asignadas_al_empezar(v_actor.id, 'TUTORIA'));
    if cardinality(v_aulas) = 0 then
      perform app.lanzar('permiso_denegado',
        'El ranking de faltas lo ven el administrador, el auxiliar y el tutor de sus aulas.', 403);
    end if;
    if p_aula_id is not null and not (p_aula_id = any (v_aulas)) then
      perform app.lanzar('permiso_denegado', 'Solo puedes consultar tus aulas de tutoría.', 403);
    end if;
  end if;
  v_anio := app.anio_activo();
  if v_anio.id is null then
    perform app.lanzar('sin_anio_activo', 'No hay un año escolar activo.', 409);
  end if;
  v_desde := greatest(p_desde, v_anio.inicio);
  v_hasta := least(p_hasta, v_anio.fin);
  return jsonb_build_object(
    'desde', v_desde,
    'hasta', v_hasta,
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object('estudiante_id', r.id, 'apellidos', r.apellidos,
                                          'nombres', r.nombres, 'aula', r.aula, 'faltas', r.faltas)
                       order by r.faltas desc, r.apellidos, r.nombres)
        from (select e.id, e.apellidos, e.nombres, count(*) as faltas,
                     (select app.nombre_aula(x2.grado, x2.seccion)
                        from app.asignacion_estudiante s join app.aula x2 on x2.id = s.aula_id
                       where s.estudiante_id = e.id and s.vigencia @> app.fecha_escolar()
                       limit 1) as aula
                from app.estado_diario d
                join app.estudiante e on e.id = d.estudiante_id
                join app.aula x on x.id = d.aula_id
               where d.fecha between v_desde and v_hasta
                 and d.clasificacion_final = 'FALTA'
                 -- Hallazgo 34: las faltas de un día que hoy es sin clases no cuentan.
                 and (select dd.lectivo from app.dia_escolar(d.aula_id, d.fecha) dd)
                 and x.anio_id = v_anio.id
                 and (v_aulas is null or d.aula_id = any (v_aulas))
                 and (p_aula_id is null or d.aula_id = p_aula_id)
                 and (p_grado is null or x.grado = p_grado)
               group by e.id, e.apellidos, e.nombres
               order by count(*) desc, e.apellidos, e.nombres
               limit least(greatest(coalesce(p_limite, 5), 1), 20)) r), '[]'::jsonb)
  );
end;
$$;

-- 4. Conteos de la familia y de la ficha del estudiante ----------------------------------------
create or replace function app.conteo_familia(p_estudiante_id uuid, p_desde date, p_hasta date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.conteo_asistencia(
    count(*) filter (where e.clasificacion_final = 'PUNTUAL'),
    count(*) filter (where e.clasificacion_final = 'TARDANZA'),
    count(*) filter (where e.clasificacion_final = 'TARDANZA_JUSTIFICADA'),
    count(*) filter (where e.clasificacion_final = 'FALTA'),
    count(*) filter (where e.clasificacion_final = 'JUSTIFICADA'),
    count(*) filter (where e.clasificacion_final = 'PENDIENTE'))
  from app.estado_diario e
  where e.estudiante_id = p_estudiante_id and e.fecha between p_desde and p_hasta
    -- Hallazgo 34: un día declarado sin clases después de tener registros no cuenta.
    and (select d.lectivo from app.dia_escolar(e.aula_id, e.fecha) d);
$$;

create or replace function app.conteo_estudiante_aulas(p_estudiante_id uuid, p_desde date, p_hasta date, p_aulas uuid[])
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.conteo_asistencia(
    count(*) filter (where e.clasificacion_final = 'PUNTUAL'),
    count(*) filter (where e.clasificacion_final = 'TARDANZA'),
    count(*) filter (where e.clasificacion_final = 'TARDANZA_JUSTIFICADA'),
    count(*) filter (where e.clasificacion_final = 'FALTA'),
    count(*) filter (where e.clasificacion_final = 'JUSTIFICADA'),
    count(*) filter (where e.clasificacion_final = 'PENDIENTE'))
  from app.estado_diario e
  where e.estudiante_id = p_estudiante_id and e.fecha between p_desde and p_hasta
    and (p_aulas is null or e.aula_id = any (p_aulas))
    -- Hallazgo 34: un día declarado sin clases después de tener registros no cuenta.
    and (select d.lectivo from app.dia_escolar(e.aula_id, e.fecha) d);
$$;

-- 5. Privilegios ---------------------------------------------------------------------------
revoke all on function api.calendario_excepcion_crear(uuid, uuid, date, text, integer, uuid, text, time, text, text) from public, anon, authenticated, service_role;
revoke all on function api.estadisticas(date, date, text, uuid, integer) from public, anon, authenticated, service_role;
revoke all on function api.ranking_faltas(date, date, uuid, integer, integer) from public, anon, authenticated, service_role;
revoke all on function app.conteo_familia(uuid, date, date) from public, anon, authenticated, service_role;
revoke all on function app.conteo_estudiante_aulas(uuid, date, date, uuid[]) from public, anon, authenticated, service_role;
grant execute on function api.calendario_excepcion_crear(uuid, uuid, date, text, integer, uuid, text, time, text, text) to authenticated;
grant execute on function api.estadisticas(date, date, text, uuid, integer) to authenticated;
grant execute on function api.ranking_faltas(date, date, uuid, integer, integer) to authenticated;
