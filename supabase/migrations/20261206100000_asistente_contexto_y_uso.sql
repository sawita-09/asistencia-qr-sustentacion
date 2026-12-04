-- =============================================================================
-- Asistente de consultas: contexto, nombres para el filtro, registro de uso,
-- preguntas frecuentes y ranking de faltas (F17-B2)
-- Requisitos: Base Maestra §6.17 (RF-ASE-01, 02, 06, 09, 11; intención 6) · N-231 ·
--             ADR-18 · matriz §5 («Consultar asistencia operativa», «Consultar
--             historial y estadísticas»)
-- Qué hace:
--   - api.asistente_contexto(): lo que el asistente necesita de quien pregunta: la
--     fecha escolar, sus roles, sus aulas del año activo y, si es docente, los
--     estudiantes de sus aulas (el administrador y el auxiliar ven a todos).
--   - api.asistente_nombres(): nombres de TODOS los estudiantes, solo para que el
--     backend los tape antes de enviar la frase (RF-ASE-02). Solo la ejecuta
--     service_role (la clave secreta del backend): un docente no puede pedirla
--     con su sesión y ver los nombres de otras aulas.
--   - app.asistente_uso: una fila por pregunta con la intención y sus parámetros
--     (cuándo, aula, grado, indicador, tema): nunca la frase ni el estudiante
--     (RF-ASE-09). Se guarda un año por cuenta; lo más viejo se borra al registrar.
--   - api.asistente_registrar, api.asistente_valorar («me sirvió») y
--     api.asistente_frecuentes (las 5 más usadas de esa cuenta en 90 días,
--     RF-ASE-11).
--   - api.ranking_faltas(): los estudiantes con más faltas SIN justificar en un
--     periodo del año activo. Administrador y auxiliar, de todas las aulas; el
--     tutor, de sus tutorías; el docente de curso no (403).
-- Reversión:  funciones y tabla nuevas; eliminarlas con otra migración.
-- =============================================================================

create table app.asistente_uso (
  id          uuid primary key default gen_random_uuid(),
  cuenta_id   uuid not null references app.cuenta (id) on delete cascade,
  creado_en   timestamptz not null default clock_timestamp(),
  intencion   text not null,
  parametros  jsonb not null default '{}'::jsonb,
  entendida   boolean not null,
  tiempo_ms   integer not null,
  util        boolean,
  constraint asistente_uso_intencion check (intencion ~ '^[a-z_]{3,40}$'),
  -- Solo estos parámetros: ni la frase, ni el estudiante, ni nada que identifique.
  constraint asistente_uso_parametros check (
    jsonb_typeof(parametros) = 'object'
    and parametros - array['cuando', 'aula', 'grado', 'indicador', 'tema'] = '{}'::jsonb
    and octet_length(parametros::text) <= 300),
  constraint asistente_uso_tiempo check (tiempo_ms between 0 and 600000)
);
comment on table app.asistente_uso is
  'Uso del asistente (RF-ASE-09): intención y parámetros por pregunta; nunca la frase ni el estudiante.';
create index asistente_uso_cuenta on app.asistente_uso (cuenta_id, creado_en desc);
alter table app.asistente_uso enable row level security;

-- -----------------------------------------------------------------------------
-- Contexto de quien pregunta
-- -----------------------------------------------------------------------------
create function api.asistente_contexto()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_roles text[];
  v_todos boolean;
  v_hoy date := app.fecha_escolar();
  v_aulas uuid[];
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_roles := app.roles_vigentes(v_actor.id);
  v_todos := v_roles && array['ADMIN', 'AUXILIAR'];
  if v_todos then
    v_aulas := array(select x.id from app.aula x
                      where x.anio_id = (app.anio_activo()).id and x.estado = 'ACTIVA');
  else
    v_aulas := array(select app.aulas_asignadas_al_empezar(v_actor.id));
  end if;
  return jsonb_build_object(
    'hoy', v_hoy,
    'roles', to_jsonb(v_roles),
    'todos_visibles', v_todos,
    'aulas', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'grado', x.grado, 'seccion', x.seccion,
                                          'nombre', app.nombre_aula(x.grado, x.seccion))
                       order by x.grado, x.seccion)
        from app.aula x where x.id = any (v_aulas)), '[]'::jsonb),
    -- El docente: solo los estudiantes que hoy están en sus aulas (matriz §5).
    'estudiantes', case when v_todos then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'apellidos', e.apellidos, 'nombres', e.nombres,
                                          'aula', app.nombre_aula(x.grado, x.seccion))
                       order by e.apellidos, e.nombres)
        from app.asignacion_estudiante s
        join app.estudiante e on e.id = s.estudiante_id
        join app.aula x on x.id = s.aula_id
       where s.aula_id = any (v_aulas) and s.vigencia @> v_hoy), '[]'::jsonb) end
  );
end;
$$;
comment on function api.asistente_contexto() is
  'F17: fecha escolar, roles, aulas y (docente) estudiantes visibles de quien pregunta al asistente.';

-- -----------------------------------------------------------------------------
-- Nombres de todos los estudiantes, solo para el filtro del backend
-- -----------------------------------------------------------------------------
create function api.asistente_nombres()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', e.id, 'apellidos', e.apellidos, 'nombres', e.nombres,
           'aula', (select app.nombre_aula(x.grado, x.seccion)
                      from app.asignacion_estudiante s join app.aula x on x.id = s.aula_id
                     where s.estudiante_id = e.id and s.vigencia @> app.fecha_escolar()
                     limit 1))), '[]'::jsonb)
    from app.estudiante e;
$$;
comment on function api.asistente_nombres() is
  'F17 (RF-ASE-02): nombres de todos los estudiantes para taparlos en la frase. Solo service_role.';

-- -----------------------------------------------------------------------------
-- Registro de uso, valoración y preguntas frecuentes
-- -----------------------------------------------------------------------------
create function api.asistente_registrar(
  p_intencion text,
  p_parametros jsonb,
  p_entendida boolean,
  p_tiempo_ms integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_id uuid;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], true);
  if p_intencion is null or p_intencion !~ '^[a-z_]{3,40}$' then
    perform app.lanzar('intencion_invalida', 'La intención no es válida.', 422);
  end if;
  if p_parametros is not null and (jsonb_typeof(p_parametros) <> 'object'
      or p_parametros - array['cuando', 'aula', 'grado', 'indicador', 'tema'] <> '{}'::jsonb
      or octet_length(p_parametros::text) > 300) then
    perform app.lanzar('parametros_no_permitidos',
      'Solo se registran cuándo, aula, grado, indicador y tema.', 422);
  end if;
  delete from app.asistente_uso
   where cuenta_id = v_actor.id and creado_en < clock_timestamp() - interval '1 year';
  insert into app.asistente_uso (cuenta_id, intencion, parametros, entendida, tiempo_ms)
  values (v_actor.id, p_intencion, coalesce(p_parametros, '{}'::jsonb), coalesce(p_entendida, false),
          least(greatest(coalesce(p_tiempo_ms, 0), 0), 600000))
  returning id into v_id;
  return v_id;
end;
$$;

create function api.asistente_valorar(p_id uuid, p_util boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], true);
  update app.asistente_uso set util = p_util where id = p_id and cuenta_id = v_actor.id;
  if not found then
    perform app.lanzar('pregunta_no_encontrada', 'No existe esa pregunta.', 404);
  end if;
end;
$$;

create function api.asistente_frecuentes(p_limite integer default 5)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  return coalesce((
    select jsonb_agg(jsonb_build_object('intencion', f.intencion, 'parametros', f.parametros,
                                        'veces', f.veces)
                     order by f.veces desc, f.ultima desc)
      from (select u.intencion, u.parametros, count(*) as veces, max(u.creado_en) as ultima
              from app.asistente_uso u
             where u.cuenta_id = v_actor.id and u.entendida
               and u.creado_en > clock_timestamp() - interval '90 days'
               and u.intencion not in ('no_entendida', 'no_permitida')
             group by u.intencion, u.parametros
             order by count(*) desc, max(u.creado_en) desc
             limit least(greatest(coalesce(p_limite, 5), 1), 10)) f), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- Ranking de faltas sin justificar (intención 6)
-- -----------------------------------------------------------------------------
create function api.ranking_faltas(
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
comment on function api.ranking_faltas(date, date, uuid, integer, integer) is
  'F17 (intención 6): estudiantes con más faltas sin justificar en un periodo del año activo.';

-- -----------------------------------------------------------------------------
-- Permisos
-- -----------------------------------------------------------------------------
revoke all on table app.asistente_uso from public, anon, authenticated, service_role;
revoke all on function api.asistente_contexto() from public, anon, authenticated, service_role;
revoke all on function api.asistente_nombres() from public, anon, authenticated, service_role;
revoke all on function api.asistente_registrar(text, jsonb, boolean, integer) from public, anon, authenticated, service_role;
revoke all on function api.asistente_valorar(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function api.asistente_frecuentes(integer) from public, anon, authenticated, service_role;
revoke all on function api.ranking_faltas(date, date, uuid, integer, integer) from public, anon, authenticated, service_role;

grant execute on function api.asistente_contexto() to authenticated;
grant execute on function api.asistente_registrar(text, jsonb, boolean, integer) to authenticated;
grant execute on function api.asistente_valorar(uuid, boolean) to authenticated;
grant execute on function api.asistente_frecuentes(integer) to authenticated;
grant execute on function api.ranking_faltas(date, date, uuid, integer, integer) to authenticated;
-- Solo el backend con su clave secreta (RF-ASE-02): nunca un usuario con su sesión.
grant execute on function api.asistente_nombres() to service_role;
