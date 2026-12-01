-- =============================================================================
-- Calendario de asistencia del estudiante para el personal
-- Requisitos: RF-REP-09 · Base Maestra §5 («Consultar historial y estadísticas»),
--             N-230 (pedido por el asesor de la responsable; decidido el 29-11-2026)
-- Qué hace:
--   Hasta ahora el personal solo veía, en la ficha del estudiante, la estadística
--   del periodo; para saber qué días asistió había que abrir el reporte mensual
--   del aula (y el tutor no puede). La familia ya tenía un calendario del mes.
--   - api.estudiante_mes(estudiante, mes): el mismo calendario que ve la familia
--     (app.dia_familia: estado, horas de ingreso y salida, movimientos y si una
--     justificación lo cubre; nunca quién registró, motivos ni autorizaciones),
--     con el resumen del mes y el del año. Solo el año escolar actual, como la
--     familia (N-138): los años cerrados siguen en el reporte mensual.
--   - Quién: el administrador y el auxiliar, de cualquier estudiante; el docente,
--     solo si es tutor del aula del estudiante (tutorías vigentes, N-215), y solo
--     ve los días en que el estudiante estuvo en esa aula: los demás salen como
--     OTRA_AULA, sin detalle, y no entran en los resúmenes. Al docente de curso
--     se le niega (403); un estudiante que no está en sus aulas «no existe» (404),
--     como en la ficha.
--   - app.conteo_estudiante_aulas: el conteo de app.conteo_familia limitado a
--     unas aulas (null: todas).
-- Reversión:  funciones nuevas; eliminarlas con otra migración.
-- =============================================================================

create function app.conteo_estudiante_aulas(p_estudiante_id uuid, p_desde date, p_hasta date, p_aulas uuid[])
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
    and (p_aulas is null or e.aula_id = any (p_aulas));
$$;
comment on function app.conteo_estudiante_aulas(uuid, date, date, uuid[]) is
  'N-230: conteo de asistencia del estudiante (RF-REP-06) limitado a unas aulas; null, todas.';

create function api.estudiante_mes(p_estudiante_id uuid, p_mes date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_estudiante app.estudiante;
  v_anio app.anio_escolar;
  -- Aulas cuyos días puede ver; null: todas (administrador y auxiliar).
  v_aulas uuid[];
  v_mes date := date_trunc('month', coalesce(p_mes, app.fecha_escolar()))::date;
  v_inicio date;
  v_fin date;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  select * into v_estudiante from app.estudiante where id = p_estudiante_id;
  if not found then
    perform app.lanzar('estudiante_no_encontrado', 'No existe ese estudiante.', 404);
  end if;

  if not (app.roles_vigentes(v_actor.id) && array['ADMIN', 'AUXILIAR']) then
    -- Matriz §5: el docente consulta el historial de sus tutorías.
    v_aulas := array(select app.aulas_asignadas_al_empezar(v_actor.id, 'TUTORIA'));
    if not exists (select 1 from app.asignacion_estudiante s
                    where s.estudiante_id = p_estudiante_id and s.aula_id = any (v_aulas)) then
      if app.estudiante_de_mis_aulas(v_actor.id, p_estudiante_id) then
        perform app.lanzar('permiso_denegado',
          'El calendario de asistencia lo ve el tutor del aula del estudiante.', 403);
      end if;
      perform app.lanzar('estudiante_no_encontrado', 'No existe ese estudiante.', 404);
    end if;
  end if;

  v_anio := app.anio_consulta_familia();
  if v_anio.id is null or v_mes > v_anio.fin or (v_mes + interval '1 month - 1 day')::date < v_anio.inicio then
    perform app.lanzar('fuera_del_anio', 'Solo se consulta el año escolar actual.', 422);
  end if;
  v_inicio := greatest(v_mes, v_anio.inicio);
  v_fin := least((v_mes + interval '1 month - 1 day')::date, v_anio.fin);

  return jsonb_build_object(
    'estudiante', jsonb_build_object('id', v_estudiante.id, 'codigo', v_estudiante.codigo,
                                     'apellidos', v_estudiante.apellidos, 'nombres', v_estudiante.nombres),
    'aula', (select app.nombre_aula(x.grado, x.seccion) from app.aula_vigente_estudiante(v_estudiante.id) x
              where x.id is not null),
    'anio', jsonb_build_object('anio', v_anio.anio, 'inicio', v_anio.inicio, 'fin', v_anio.fin),
    'mes', v_mes,
    'dias', (select jsonb_agg(
                      case when v_aulas is null or s.aula_id is null or s.aula_id = any (v_aulas)
                           then app.dia_familia(v_estudiante.id, d.fecha)
                           else jsonb_build_object('fecha', d.fecha, 'estado', 'OTRA_AULA') end
                      order by d.fecha)
               from (select g::date as fecha from generate_series(v_inicio, v_fin, interval '1 day') g) d
               left join lateral (select (app.asignacion_en_fecha(v_estudiante.id, d.fecha)).aula_id) s(aula_id)
                 on true),
    'resumen_mes', app.conteo_estudiante_aulas(v_estudiante.id, v_inicio, v_fin, v_aulas),
    'resumen_anio', app.conteo_estudiante_aulas(v_estudiante.id, v_anio.inicio,
                                                least(v_anio.fin, app.fecha_escolar()), v_aulas));
end;
$$;
comment on function api.estudiante_mes(uuid, date) is
  'N-230: calendario del mes de un estudiante para el personal (RF-REP-09); el tutor, solo los días en sus aulas.';

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.conteo_estudiante_aulas(uuid, date, date, uuid[]) from public, anon, authenticated, service_role;
revoke all on function api.estudiante_mes(uuid, date) from public, anon, authenticated, service_role;

grant execute on function api.estudiante_mes(uuid, date) to authenticated;
