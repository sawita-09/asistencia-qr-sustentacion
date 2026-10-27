-- =============================================================================
-- Lo que hay que mirar hoy, en Inicio: suspendidos y justificaciones recientes
-- Requisitos: RF-SUS-01, RF-JUS-01 · Base Maestra §5 (matriz), N-180 ·
--             revisión de la usuaria U12 y U13 (F13c-2)
-- Qué hace:
--   - api.suspensiones_vigentes(fecha): las suspensiones que rigen ese día
--     (por defecto, hoy) en toda la institución, con el estudiante y su aula
--     vigente. Alimenta la caja «Suspendidos hoy» y su lista.
--   - api.justificaciones_listar: justificaciones de toda la institución,
--     con filtros por estado (por defecto, las vigentes), por fecha
--     justificada y por aula del estudiante; la registrada más recientemente
--     primero; paginada. Alimenta «Últimas justificaciones» y «Ver todas».
--   Solo leen: ADMIN y AUXILIAR (§5).
-- Reversión:  funciones nuevas; se eliminan sin tocar datos.
-- =============================================================================

-- El estudiante con el aula que tiene en una fecha (null si ese día no tiene).
create function app.estudiante_con_aula(p_estudiante_id uuid, p_fecha date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres,
    'aula', (select app.nombre_aula(x.grado, x.seccion)
               from app.asignacion_estudiante s join app.aula x on x.id = s.aula_id
              where s.estudiante_id = e.id and s.vigencia @> p_fecha
              limit 1))
  from app.estudiante e where e.id = p_estudiante_id;
$$;

create function api.suspensiones_vigentes(p_fecha date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fecha date := coalesce(p_fecha, app.fecha_escolar());
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  return jsonb_build_object(
    'fecha', v_fecha,
    'total', (select count(*) from app.suspension s
               where s.desde <= v_fecha and app.suspension_hasta_efectivo(s) >= v_fecha),
    'filas', coalesce((
      select jsonb_agg(app.resumen_suspension(s.id)
                       || jsonb_build_object('estudiante', app.estudiante_con_aula(s.estudiante_id, v_fecha))
                       order by e.apellidos, e.nombres)
        from app.suspension s join app.estudiante e on e.id = s.estudiante_id
       where s.desde <= v_fecha and app.suspension_hasta_efectivo(s) >= v_fecha), '[]'::jsonb));
end;
$$;

create function api.justificaciones_listar(
  p_estado text default 'ACTIVA',
  p_desde date default null,
  p_hasta date default null,
  p_aula_id uuid default null,
  p_limite integer default 20,
  p_desplazamiento integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado text := coalesce(p_estado, 'ACTIVA');
  v_limite integer := least(greatest(coalesce(p_limite, 20), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  if v_estado not in ('ACTIVA', 'ANULADA', 'TODAS') then
    perform app.lanzar('estado_invalido', 'El estado debe ser ACTIVA, ANULADA o TODAS.', 422);
  end if;
  if p_desde is not null and p_hasta is not null and p_hasta < p_desde then
    perform app.lanzar('rango_invalido', 'Indica un rango de fechas válido.', 422);
  end if;
  return (
    with filtradas as (
      select j.*
        from app.justificacion j
       where (v_estado = 'TODAS' or j.estado = v_estado)
         -- Por fecha justificada: alguna de sus fechas cae en el rango.
         and (p_desde is null and p_hasta is null
              or exists (select 1 from app.justificacion_fecha f
                          where f.justificacion_id = j.id
                            and (p_desde is null or f.fecha >= p_desde)
                            and (p_hasta is null or f.fecha <= p_hasta)))
         -- Por aula: el estudiante tiene esa aula en alguna de las fechas justificadas.
         and (p_aula_id is null
              or exists (select 1 from app.justificacion_fecha f
                           join app.asignacion_estudiante s on s.estudiante_id = f.estudiante_id and s.vigencia @> f.fecha
                          where f.justificacion_id = j.id and s.aula_id = p_aula_id))
    )
    select jsonb_build_object(
      'total', (select count(*) from filtradas),
      'limite', v_limite, 'desplazamiento', v_desplazamiento,
      'filas', coalesce((
        select jsonb_agg(app.resumen_justificacion(f.id)
                         || jsonb_build_object('estudiante', app.estudiante_con_aula(f.estudiante_id, app.fecha_escolar()))
                         order by f.creada_en desc, f.id desc)
          from (select * from filtradas order by creada_en desc, id desc limit v_limite offset v_desplazamiento) f),
        '[]'::jsonb)));
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.estudiante_con_aula(uuid, date) from public, anon, authenticated, service_role;
revoke all on function api.suspensiones_vigentes(date) from public, anon, authenticated, service_role;
revoke all on function api.justificaciones_listar(text, date, date, uuid, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function api.suspensiones_vigentes(date) to authenticated;
grant execute on function api.justificaciones_listar(text, date, date, uuid, integer, integer) to authenticated;
