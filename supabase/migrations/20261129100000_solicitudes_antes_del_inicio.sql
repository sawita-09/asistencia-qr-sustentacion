-- =============================================================================
-- Solicitudes de apoderados antes del primer día de clases
-- Requisitos: RF-APO-01, RF-APO-03, RF-APO-05 · Base Maestra §6.11, N-215
--             (decidido el 12-11-2026 al preparar el piloto; precisa N-99,
--             N-127 y N-210)
-- Qué hace:
--   Con la nómina cargada para un año que todavía no empieza, el estudiante y
--   la tutora no tienen aula «hoy»: el apoderado no podía solicitar el vínculo
--   («no verificado») y nadie podía aprobarlo. Desde ahora:
--   - app.aula_de_referencia(estudiante, fecha): el aula vigente en esa fecha
--     o, si no tiene, la próxima (la asignación que todavía no empieza), en un
--     año no cerrado. app.aula_vigente_estudiante la usa con la fecha de hoy,
--     así que la bandeja, el detalle, la aprobación, el aviso al personal y el
--     nombre del aula en el portal de la familia la siguen sin cambiar.
--   - app.identificar_estudiante compara el grado y la sección con esa aula.
--   - app.aulas_asignadas_al_empezar(cuenta, tipo): las aulas del docente
--     vigentes hoy o, si el año del aula todavía no empieza, las que rigen su
--     primer día. Con el tipo TUTORIA la usan app.vinculo_ambito,
--     api.vinculos_contador y el aviso de solicitud nueva.
--   - app.resumen_asignacion_docente agrega «vigente_al_empezar» (misma regla)
--     para que el menú de la tutora muestre «Solicitudes de apoderados».
--   Con el año ya empezado y sin asignaciones futuras todo responde igual que
--   antes. No cambia la asistencia. Lo que el docente ve de sus estudiantes y
--   los carnets de la tutora van en la migración siguiente (N-216).
-- Reversión:  recrear app.aula_vigente_estudiante (20261108100000),
--             app.identificar_estudiante (20261107100100), app.vinculo_ambito,
--             api.vinculos_contador y app.avisar_solicitud_apoderado
--             (20261125100000) y app.resumen_asignacion_docente
--             (20261020100400); eliminar app.aula_de_referencia y
--             app.aulas_asignadas_al_empezar.
-- =============================================================================

-- Aula del estudiante en una fecha: la vigente o, si no tiene, la próxima.
create function app.aula_de_referencia(p_estudiante_id uuid, p_fecha date)
returns app.aula
language sql
stable
set search_path = ''
as $$
  select x.* from app.asignacion_estudiante s
    join app.aula x on x.id = s.aula_id
    join app.anio_escolar a on a.id = x.anio_id and a.estado <> 'CERRADO'
   where s.estudiante_id = p_estudiante_id and upper(s.vigencia) > p_fecha
   order by lower(s.vigencia)
   limit 1;
$$;
comment on function app.aula_de_referencia(uuid, date) is
  'N-215: aula vigente del estudiante en la fecha o, si no tiene, la de su próxima asignación; solo años no cerrados.';

create or replace function app.aula_vigente_estudiante(p_estudiante_id uuid)
returns app.aula
language sql
stable
set search_path = ''
as $$
  select x.* from app.aula_de_referencia(p_estudiante_id, app.fecha_escolar()) x where x.id is not null;
$$;

create or replace function app.identificar_estudiante(
  p_identificador text, p_fecha_nacimiento date, p_grado smallint, p_seccion text, p_fecha date
)
returns table (estudiante_id uuid, aula_id uuid, identificado_con text)
language plpgsql
stable
set search_path = ''
as $$
declare
  v text := pg_catalog.upper(pg_catalog.regexp_replace(coalesce(p_identificador, ''), '[[:space:].-]', '', 'g'));
  v_numero bigint;
begin
  if v = '' or p_fecha_nacimiento is null or p_grado is null or coalesce(p_seccion, '') = '' then
    return;
  end if;
  -- ID del carnet: «EST000123», «EST-000123» o hasta 7 dígitos («123», «000123»).
  if v ~ '^EST[0-9]{1,10}$' then
    v_numero := pg_catalog.substr(v, 4)::bigint;
  elsif v ~ '^[0-9]{1,7}$' then
    v_numero := v::bigint;
  end if;

  return query
    with candidatos as (
      select e.id, 'ID_ESTUDIANTE'::text as via from app.estudiante e where v_numero is not null and e.numero = v_numero
      union all
      select d.estudiante_id, d.tipo from app.documento_estudiante d where d.estado = 'VIGENTE' and d.numero = v
    )
    select distinct c.id, x.id, c.via
      from candidatos c
      join app.estudiante e on e.id = c.id and e.fecha_nacimiento = p_fecha_nacimiento
      cross join lateral app.aula_de_referencia(e.id, p_fecha) x
     where x.estado = 'ACTIVA'
       and x.grado = p_grado and x.seccion = pg_catalog.upper(pg_catalog.btrim(p_seccion))
     limit 1;
end;
$$;
comment on function app.identificar_estudiante(text, date, smallint, text, date) is
  'N-99, N-215: estudiante que coincide en documento o ID, fecha de nacimiento, grado y sección, con '
  'asignación vigente o próxima en p_fecha. Ninguna fila si algo no coincide (sin decir qué).';

-- Aulas de un docente «al empezar»: las vigentes hoy o, si el año del aula
-- todavía no empieza, las vigentes su primer día. Con el año empezado es lo
-- mismo que app.aulas_asignadas(cuenta, hoy, tipo).
create function app.aulas_asignadas_al_empezar(p_cuenta_id uuid, p_tipo text default null)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select distinct d.aula_id
    from app.asignacion_docente d
    join app.aula x on x.id = d.aula_id
    join app.anio_escolar a on a.id = x.anio_id
   where d.cuenta_id = p_cuenta_id
     and d.vigencia @> greatest(app.fecha_escolar(), a.inicio)
     and (p_tipo is null or d.tipo = p_tipo);
$$;
comment on function app.aulas_asignadas_al_empezar(uuid, text) is
  'N-215: aulas asignadas vigentes hoy o, si su año todavía no empieza, vigentes el primer día.';

create or replace function app.resumen_asignacion_docente(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', d.id,
    'cuenta', jsonb_build_object('id', c.id, 'nombres', c.nombres, 'apellidos', c.apellidos, 'correo', u.email),
    'aula', jsonb_build_object('id', x.id, 'anio_id', x.anio_id, 'anio', a.anio,
                               'nombre', app.nombre_aula(x.grado, x.seccion), 'estado', x.estado),
    'tipo', d.tipo,
    'inicio', lower(d.vigencia),
    'fin', upper(d.vigencia) - 1,
    'vigente', d.vigencia @> app.fecha_escolar(),
    -- N-215: vigente hoy o, si el año todavía no empieza, su primer día.
    'vigente_al_empezar', d.vigencia @> greatest(app.fecha_escolar(), a.inicio),
    'motivo_termino', d.motivo_termino,
    'creada_en', d.creada_en
  )
  from app.asignacion_docente d
  join app.cuenta c on c.id = d.cuenta_id
  join auth.users u on u.id = c.id
  join app.aula x on x.id = d.aula_id
  join app.anio_escolar a on a.id = x.anio_id
  where d.id = p_id;
$$;

create or replace function app.vinculo_ambito(p_actor app.cuenta)
returns uuid[]
language plpgsql
set search_path = ''
as $$
declare
  v_aulas uuid[];
begin
  if app.roles_vigentes(p_actor.id) && array['ADMIN', 'AUXILIAR'] then
    return null;
  end if;
  v_aulas := coalesce((select array_agg(a) from app.aulas_asignadas_al_empezar(p_actor.id, 'TUTORIA') a), '{}');
  if cardinality(v_aulas) = 0 then
    perform app.lanzar('permiso_denegado', 'Solo la tutora o el tutor resuelve las solicitudes de su aula.', 403);
  end if;
  return v_aulas;
end;
$$;

create or replace function api.vinculos_contador()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_aulas uuid[];
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  -- Un docente sin tutoría no tiene solicitudes: cero, sin error (el menú lo consulta).
  if not (app.roles_vigentes(v_actor.id) && array['ADMIN', 'AUXILIAR'])
     and not exists (select 1 from app.aulas_asignadas_al_empezar(v_actor.id, 'TUTORIA')) then
    return jsonb_build_object('pendientes', 0);
  end if;
  v_aulas := app.vinculo_ambito(v_actor);
  return jsonb_build_object('pendientes', (
    select count(*) from app.vinculo_apoderado w
     where w.estado = 'PENDIENTE' and app.vinculo_visible(w.estudiante_id, v_aulas)));
end;
$$;

create or replace function app.avisar_solicitud_apoderado()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.estado = 'PENDIENTE' then
    insert into app.aviso_interno (destinatario_id, tipo, titulo, referencia, clave)
    select c.id, 'SOLICITUD_APODERADO',
           'Nueva solicitud de apoderado: ' || e.apellidos || ', ' || e.nombres
             || coalesce(' (' || app.nombre_aula(x.grado, x.seccion) || ')', ''),
           jsonb_build_object('vinculo_id', new.id, 'estudiante_id', new.estudiante_id),
           'solicitud_apoderado|' || new.id::text
      from app.estudiante e
      left join app.aula x on x.id = new.aula_id
      cross join app.cuenta c
     where e.id = new.estudiante_id
       and c.tipo = 'PERSONAL' and c.estado = 'ACTIVA'
       and (app.roles_vigentes(c.id) && array['ADMIN', 'AUXILIAR']
            -- N-210, N-215: también la tutora del aula del estudiante (vigente o del primer día).
            or (app.roles_vigentes(c.id) && array['DOCENTE']
                and (app.aula_vigente_estudiante(new.estudiante_id)).id in (
                      select app.aulas_asignadas_al_empezar(c.id, 'TUTORIA'))))
    on conflict (destinatario_id, clave) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function app.aula_de_referencia(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.aulas_asignadas_al_empezar(uuid, text) from public, anon, authenticated, service_role;
revoke all on function app.aula_vigente_estudiante(uuid) from public, anon, authenticated, service_role;
revoke all on function app.identificar_estudiante(text, date, smallint, text, date) from public, anon, authenticated, service_role;
revoke all on function app.resumen_asignacion_docente(uuid) from public, anon, authenticated, service_role;
revoke all on function app.vinculo_ambito(app.cuenta) from public, anon, authenticated, service_role;
revoke all on function app.avisar_solicitud_apoderado() from public, anon, authenticated, service_role;
revoke all on function api.vinculos_contador() from public, anon, authenticated, service_role;
grant execute on function api.vinculos_contador() to authenticated;
