-- =============================================================================
-- Auditoría legible: filtros por tema, persona y procesos automáticos
-- Requisitos: RF-AUD-01 · Base Maestra §5 (matriz), N-176 · revisión de la
--             usuaria U4 (F13b)
-- Qué hace:
--   - app.etiqueta_auditoria(entidad, id): «sobre qué» en palabras: el
--     estudiante (con el aula del hecho, si la tiene; también el de un carnet),
--     la cuenta, el aula, la asignación docente (docente · aula) o el año.
--     Nunca el DNI. Si la entidad no se reconoce o ya no existe, null (la
--     interfaz usa el tipo).
--   - api.auditoria_consultar: la firma cambia. «Acción empieza con» se
--     reemplaza por una lista de temas (lo que va antes del punto en el código
--     de la acción) y se añaden los filtros por persona y por procesos
--     automáticos. Cada fila trae actor_id (para abrir la ficha) y objeto.
--     El auxiliar sigue viendo solo su actividad (§5): pedir a otra persona o
--     a los procesos automáticos se rechaza con 403, no se responde vacío.
-- Reversión:  recrear la versión de la migración 20261028100300 y eliminar
--             app.etiqueta_auditoria (no toca datos).
-- =============================================================================

create function app.etiqueta_auditoria(p_entidad text, p_entidad_id text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_id uuid;
  v_estudiante uuid;
  v_aula uuid;
  v_texto text;
begin
  if p_entidad_id is null
     or p_entidad_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  v_id := p_entidad_id::uuid;

  case p_entidad
    when 'cuenta', 'usuario' then
      return app.nombre_cuenta(v_id);
    when 'aula' then
      return (select app.nombre_aula(x.grado, x.seccion) from app.aula x where x.id = v_id);
    when 'anio_escolar' then
      return (select 'Año ' || a.anio from app.anio_escolar a where a.id = v_id);
    when 'asignacion_docente' then
      return (select app.nombre_cuenta(d.cuenta_id) || ' · ' || app.nombre_aula(x.grado, x.seccion)
                from app.asignacion_docente d join app.aula x on x.id = d.aula_id where d.id = v_id);
    when 'incidencia' then
      return (select app.nombre_aula(x.grado, x.seccion)
                from app.incidencia i join app.aula x on x.id = i.aula_id where i.id = v_id);
    when 'estudiante' then
      v_estudiante := v_id;
    when 'hecho_asistencia' then
      select h.estudiante_id, h.aula_id into v_estudiante, v_aula from app.hecho_asistencia h where h.id = v_id;
    when 'caso_revision' then
      select c.estudiante_id, c.aula_id into v_estudiante, v_aula from app.caso_revision c where c.id = v_id;
    when 'vinculo_apoderado' then
      select v.estudiante_id, v.aula_id into v_estudiante, v_aula from app.vinculo_apoderado v where v.id = v_id;
    when 'asignacion_estudiante' then
      select s.estudiante_id, s.aula_id into v_estudiante, v_aula from app.asignacion_estudiante s where s.id = v_id;
    when 'suspension' then
      select s.estudiante_id into v_estudiante from app.suspension s where s.id = v_id;
    when 'justificacion' then
      select j.estudiante_id into v_estudiante from app.justificacion j where j.id = v_id;
    when 'regularizacion' then
      select r.estudiante_id into v_estudiante from app.regularizacion r where r.id = v_id;
    when 'documento_estudiante' then
      select d.estudiante_id into v_estudiante from app.documento_estudiante d where d.id = v_id;
    when 'credencial' then
      select c.estudiante_id into v_estudiante from app.credencial c where c.id = v_id;
    else
      return null;
  end case;

  select e.apellidos || ', ' || e.nombres into v_texto from app.estudiante e where e.id = v_estudiante;
  if v_texto is not null and v_aula is not null then
    v_texto := v_texto || ' (' || (select app.nombre_aula(x.grado, x.seccion) from app.aula x where x.id = v_aula) || ')';
  end if;
  return v_texto;
end;
$$;

drop function api.auditoria_consultar(date, date, text, text, text, integer, integer);

create function api.auditoria_consultar(
  p_desde date,
  p_hasta date,
  p_temas text[] default null,
  p_actor_id uuid default null,
  p_solo_sistema boolean default false,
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
  v_temas text[] := case when cardinality(p_temas) > 0 then p_temas end;
  v_sistema boolean := coalesce(p_solo_sistema, false);
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  v_todos := app.roles_vigentes(v_actor.id) && array['ADMIN'];
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 400 then
    perform app.lanzar('rango_invalido', 'Indica un rango de fechas válido (hasta un año).', 422);
  end if;
  if cardinality(v_temas) > 40
     or exists (select 1 from unnest(v_temas) t where t is null or t !~ '^[a-z_]{2,40}$') then
    perform app.lanzar('tema_invalido', 'Alguno de los temas elegidos no es válido.', 422);
  end if;
  if p_actor_id is not null and v_sistema then
    perform app.lanzar('filtros_incompatibles', 'Elige una persona o los procesos automáticos, no ambos.', 422);
  end if;
  -- El auxiliar solo consulta su propia actividad (§5).
  if not v_todos and (v_sistema or (p_actor_id is not null and p_actor_id <> v_actor.id)) then
    perform app.lanzar('permiso_denegado', 'Solo puedes consultar tu propia actividad.', 403);
  end if;
  v_inicio := (p_desde::timestamp) at time zone (select zona_horaria from app.institucion);
  v_fin := ((p_hasta + 1)::timestamp) at time zone (select zona_horaria from app.institucion);

  return (
    with filtradas as (
      select a.* from app.auditoria a
       where a.ocurrido_en >= v_inicio and a.ocurrido_en < v_fin
         and (v_todos or a.actor_id = v_actor.id)
         and (p_actor_id is null or a.actor_id = p_actor_id)
         and (not v_sistema or a.tipo_actor = 'SISTEMA')
         and (v_temas is null or pg_catalog.split_part(a.accion, '.', 1) = any (v_temas))
         and (p_entidad is null or a.entidad = p_entidad)
         and (p_entidad_id is null or a.entidad_id = p_entidad_id)
    )
    select jsonb_build_object(
      'total', (select count(*) from filtradas),
      'limite', v_limite, 'desplazamiento', v_desplazamiento,
      'filas', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', f.id, 'ocurrido_en', f.ocurrido_en, 'tipo_actor', f.tipo_actor, 'actor_id', f.actor_id,
                  'actor', case when f.tipo_actor = 'SISTEMA' then f.actor_sistema else app.nombre_cuenta(f.actor_id) end,
                  'accion', f.accion, 'entidad', f.entidad, 'entidad_id', f.entidad_id,
                  'objeto', app.etiqueta_auditoria(f.entidad, f.entidad_id), 'motivo', f.motivo,
                  'antes', f.antes, 'despues', f.despues, 'request_id', f.request_id) order by f.ocurrido_en desc, f.id desc)
                 from (select * from filtradas order by ocurrido_en desc, id desc
                        limit v_limite offset v_desplazamiento) f), '[]'::jsonb)));
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.etiqueta_auditoria(text, text) from public, anon, authenticated, service_role;
revoke all on function api.auditoria_consultar(date, date, text[], uuid, boolean, text, text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function api.auditoria_consultar(date, date, text[], uuid, boolean, text, text, integer, integer)
  to authenticated;
