-- =============================================================================
-- Incidencias docentes (E2, F10e): consultas
-- Requisitos: RF-INC-01 a RF-INC-04 · Base Maestra §5, N-88, N-89, N-92, N-93, N-96
-- Qué hace:
--   - app.acciones_incidencia(cuenta, incidencia): qué puede hacer la cuenta
--     con el caso (la RPC de cada comando lo vuelve a comprobar).
--   - api.incidencias_listar(vista, estado): el administrador ve todas, el
--     auxiliar las que recibe y el docente las suyas (matriz §5). Abiertas
--     primero.
--   - api.incidencia_detalle(id): el caso, sus acciones y su historial; si se
--     puede reasignar, los auxiliares activos.
--   - api.incidencias_contador(): pendientes que el auxiliar puede asumir, para
--     el menú (N-93).
--   - api.incidencia_duplicados(aula, fecha, estudiantes): aviso previo de
--     posible duplicado mientras el docente llena el formulario (N-92).
--   - api.incidencia_opciones(fecha): aulas asignadas del docente en esa fecha
--     con sus estudiantes (nombre e ID, nunca el documento) y los auxiliares
--     activos.
-- Reversión:  funciones nuevas (borrarlas con otra migración).
-- =============================================================================

create function app.acciones_incidencia(p_cuenta_id uuid, p_incidencia_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'editar', i.estado = 'PENDIENTE' and es_autor,
    'cancelar', i.estado = 'PENDIENTE' and es_autor,
    'anadir_nota', i.estado = 'EN_ATENCION' and es_autor,
    'asumir', i.estado = 'PENDIENTE' and es_auxiliar and es_destinatario,
    'resolver', i.estado = 'EN_ATENCION' and es_auxiliar and i.responsable_id = p_cuenta_id,
    'reasignar', (es_admin and i.estado in ('PENDIENTE', 'EN_ATENCION'))
                 or (i.estado = 'EN_ATENCION' and es_auxiliar and i.responsable_id = p_cuenta_id))
  from app.incidencia i
  cross join lateral (select app.roles_vigentes(p_cuenta_id) as roles) r
  cross join lateral (select
    i.autor_id = p_cuenta_id and 'DOCENTE' = any (r.roles) as es_autor,
    'AUXILIAR' = any (r.roles) as es_auxiliar,
    'ADMIN' = any (r.roles) as es_admin,
    exists (select 1 from app.incidencia_destinatario d
             where d.incidencia_id = i.id and d.cuenta_id = p_cuenta_id) as es_destinatario) f
  cross join lateral (select 1 from app.aula x join app.anio_escolar a on a.id = x.anio_id
                       where x.id = i.aula_id and a.estado <> 'CERRADO') abierto
  where i.id = p_incidencia_id;
$$;
comment on function app.acciones_incidencia(uuid, uuid) is
  'Acciones que la cuenta puede hacer con la incidencia; en un año cerrado, ninguna (N-94).';

-- -----------------------------------------------------------------------------
-- Lista (matriz §5)
-- -----------------------------------------------------------------------------
create function api.incidencias_listar(p_vista text default null, p_estado text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_roles text[];
  v_vista text;
  v_sin_acciones constant jsonb := jsonb_build_object('editar', false, 'cancelar', false, 'anadir_nota', false,
    'asumir', false, 'resolver', false, 'reasignar', false);
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_roles := app.roles_vigentes(v_actor.id);
  v_vista := coalesce(p_vista, case when 'ADMIN' = any (v_roles) then 'TODAS'
                                    when 'AUXILIAR' = any (v_roles) then 'RECIBIDAS'
                                    else 'PROPIAS' end);
  if v_vista not in ('TODAS', 'RECIBIDAS', 'PROPIAS')
     or (v_vista = 'TODAS' and not 'ADMIN' = any (v_roles))
     or (v_vista = 'RECIBIDAS' and not 'AUXILIAR' = any (v_roles))
     or (v_vista = 'PROPIAS' and not 'DOCENTE' = any (v_roles)) then
    perform app.lanzar('permiso_denegado', 'No tienes permiso para realizar esta operación.', 403);
  end if;
  if p_estado is not null and p_estado not in ('PENDIENTE', 'EN_ATENCION', 'RESUELTA', 'CANCELADA') then
    perform app.lanzar('estado_invalido', 'El estado elegido no existe.', 422);
  end if;

  return jsonb_build_object(
    'vista', v_vista,
    'incidencias', coalesce((
      select jsonb_agg(app.resumen_incidencia(i.id)
                       || jsonb_build_object('acciones',
                            coalesce(app.acciones_incidencia(v_actor.id, i.id), v_sin_acciones))
             order by case i.estado when 'PENDIENTE' then 0 when 'EN_ATENCION' then 1 else 2 end,
                      i.fecha desc, i.hora desc, i.creada_en desc)
        from (select * from app.incidencia i
               where (p_estado is null or i.estado = p_estado)
                 and case v_vista
                       when 'TODAS' then true
                       when 'PROPIAS' then i.autor_id = v_actor.id
                       else exists (select 1 from app.incidencia_destinatario d
                                     where d.incidencia_id = i.id and d.cuenta_id = v_actor.id) end
               order by case i.estado when 'PENDIENTE' then 0 when 'EN_ATENCION' then 1 else 2 end,
                        i.fecha desc, i.hora desc, i.creada_en desc
               limit 200) i), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Detalle con historial
-- -----------------------------------------------------------------------------
create function api.incidencia_detalle(p_incidencia_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_acciones jsonb;
  v_autor uuid;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  select autor_id into v_autor from app.incidencia where id = p_incidencia_id;
  if not found or not app.incidencia_visible(v_actor.id, p_incidencia_id) then
    perform app.lanzar('incidencia_no_encontrada', 'La incidencia no existe.', 404);
  end if;
  v_acciones := coalesce(app.acciones_incidencia(v_actor.id, p_incidencia_id), jsonb_build_object(
    'editar', false, 'cancelar', false, 'anadir_nota', false, 'asumir', false, 'resolver', false, 'reasignar', false));

  return app.resumen_incidencia(p_incidencia_id) || jsonb_build_object(
    'acciones', v_acciones,
    'historial', coalesce((
      select jsonb_agg(jsonb_build_object('tipo', e.tipo, 'actor', app.nombre_cuenta(e.actor_id), 'texto', e.texto,
                                          'datos', e.datos, 'creado_en', e.creado_en)
             order by e.creado_en, e.id)
        from app.incidencia_evento e where e.incidencia_id = p_incidencia_id), '[]'::jsonb),
    'auxiliares', case when (v_acciones ->> 'reasignar')::boolean then coalesce((
      select jsonb_agg(jsonb_build_object('id', a, 'nombre', app.nombre_cuenta(a)) order by app.nombre_cuenta(a), a)
        from app.auxiliares_activos() a where a <> v_autor), '[]'::jsonb) end);
end;
$$;

-- -----------------------------------------------------------------------------
-- Contador del menú (N-93)
-- -----------------------------------------------------------------------------
create function api.incidencias_contador()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  return jsonb_build_object('por_asumir', case when 'AUXILIAR' = any (app.roles_vigentes(v_actor.id)) then (
    select count(*) from app.incidencia i join app.incidencia_destinatario d on d.incidencia_id = i.id
     where d.cuenta_id = v_actor.id and i.estado = 'PENDIENTE') else 0 end);
end;
$$;

-- -----------------------------------------------------------------------------
-- Aviso previo de posible duplicado (N-92): solo en un aula asignada al docente
-- en esa fecha, para no consultar aulas ajenas.
-- -----------------------------------------------------------------------------
create function api.incidencia_duplicados(
  p_aula_id uuid, p_fecha date, p_estudiantes uuid[], p_incidencia_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_personal(array['DOCENTE'], false);
  if p_aula_id is null or p_fecha is null
     or not exists (select 1 from app.aulas_asignadas(v_actor.id, p_fecha) a where a = p_aula_id) then
    perform app.lanzar('aula_no_asignada', 'No tenías asignada esa aula en esa fecha.', 403);
  end if;
  return jsonb_build_object('advertencias', app.advertencias_incidencia(
    p_aula_id, p_fecha, coalesce(p_estudiantes, '{}'::uuid[]), p_incidencia_id));
end;
$$;

-- -----------------------------------------------------------------------------
-- Opciones del formulario del docente
-- -----------------------------------------------------------------------------
create function api.incidencia_opciones(p_fecha date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_fecha date := coalesce(p_fecha, app.fecha_escolar());
begin
  v_actor := app.exigir_personal(array['DOCENTE'], false);
  return jsonb_build_object(
    'fecha', v_fecha,
    'aulas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'nombre', app.nombre_aula(x.grado, x.seccion),
               'estudiantes', coalesce((
                 select jsonb_agg(jsonb_build_object('estudiante_id', e.id, 'codigo', e.codigo,
                                                     'apellidos', e.apellidos, 'nombres', e.nombres)
                        order by e.apellidos, e.nombres, e.id)
                   from app.asignacion_estudiante s join app.estudiante e on e.id = s.estudiante_id
                  where s.aula_id = x.id and s.vigencia @> v_fecha), '[]'::jsonb))
             order by x.grado, x.seccion)
        from app.aula x where x.id in (select app.aulas_asignadas(v_actor.id, v_fecha))), '[]'::jsonb),
    'auxiliares', coalesce((
      select jsonb_agg(jsonb_build_object('id', a, 'nombre', app.nombre_cuenta(a)) order by app.nombre_cuenta(a), a)
        from app.auxiliares_activos() a where a <> v_actor.id), '[]'::jsonb));
end;
$$;

revoke all on function app.acciones_incidencia(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function api.incidencias_listar(text, text) from public, anon, authenticated, service_role;
revoke all on function api.incidencia_detalle(uuid) from public, anon, authenticated, service_role;
revoke all on function api.incidencias_contador() from public, anon, authenticated, service_role;
revoke all on function api.incidencia_duplicados(uuid, date, uuid[], uuid) from public, anon, authenticated, service_role;
revoke all on function api.incidencia_opciones(date) from public, anon, authenticated, service_role;

grant execute on function api.incidencias_listar(text, text) to authenticated;
grant execute on function api.incidencia_detalle(uuid) to authenticated;
grant execute on function api.incidencias_contador() to authenticated;
grant execute on function api.incidencia_duplicados(uuid, date, uuid[], uuid) to authenticated;
grant execute on function api.incidencia_opciones(date) to authenticated;
