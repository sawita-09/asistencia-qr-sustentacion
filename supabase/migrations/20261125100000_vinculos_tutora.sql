-- =============================================================================
-- La tutora aprueba, rechaza y revoca los vínculos de apoderados de su aula
-- Requisitos: RF-APO-03, RF-APO-05 · Base Maestra §5 (matriz), N-210 (decidido
--             el 11-11-2026 por la usuaria: la tutora conoce a los padres)
-- Qué hace:
--   - app.vinculo_ambito(actor): null para el administrador y el auxiliar (todo);
--     para un docente, sus aulas de tutoría vigentes hoy (403 si no tiene).
--   - app.vinculo_visible(estudiante, aulas): el aula vigente del estudiante está
--     en esas aulas (o no hay límite). app.exigir_vinculo_visible lanza 404.
--   - Mismas firmas, con el ámbito: api.vinculo_aprobar, app.cerrar_vinculo
--     (rechazar y revocar), api.vinculos_listar (filas y conteos),
--     api.vinculos_contador (0 para un docente sin tutoría), api.vinculo_detalle
--     y api.estudiante_apoderados. El aviso de solicitud nueva también llega a
--     la tutora del aula del estudiante.
--   - Siguen vigentes N-118 (nadie resuelve su propia solicitud), N-121, N-127,
--     N-128 y N-132; el administrador y el auxiliar no pierden nada.
-- Reversión:  recrear las funciones de 20261108100000 y 20261118100000; eliminar
--             app.vinculo_ambito, app.vinculo_visible y app.exigir_vinculo_visible.
-- =============================================================================

create function app.vinculo_ambito(p_actor app.cuenta)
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
  v_aulas := coalesce((select array_agg(a) from app.aulas_asignadas(p_actor.id, app.fecha_escolar(), 'TUTORIA') a), '{}');
  if cardinality(v_aulas) = 0 then
    perform app.lanzar('permiso_denegado', 'Solo la tutora o el tutor resuelve las solicitudes de su aula.', 403);
  end if;
  return v_aulas;
end;
$$;

create function app.vinculo_visible(p_estudiante_id uuid, p_aulas uuid[])
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_aulas is null or coalesce((app.aula_vigente_estudiante(p_estudiante_id)).id = any (p_aulas), false);
$$;

create function app.exigir_vinculo_visible(p_vinculo app.vinculo_apoderado, p_aulas uuid[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not app.vinculo_visible(p_vinculo.estudiante_id, p_aulas) then
    perform app.lanzar('vinculo_no_encontrado', 'La solicitud no existe.', 404);
  end if;
end;
$$;

create or replace function api.vinculo_aprobar(p_operation_id uuid, p_vinculo_id uuid, p_verificacion text, p_verificacion_otro text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v app.vinculo_apoderado;
  v_otro text := nullif(pg_catalog.btrim(coalesce(p_verificacion_otro, '')), '');
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
  v_aulas uuid[];
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], true);
  v_aulas := app.vinculo_ambito(v_actor);
  if p_verificacion is null or p_verificacion not in ('PRESENCIAL', 'LLAMADA', 'FICHA_MATRICULA', 'OTRO') then
    perform app.lanzar('verificacion_requerida', 'Indica cómo confirmaste que es el apoderado.', 422);
  end if;
  if p_verificacion = 'OTRO' and (v_otro is null or pg_catalog.char_length(v_otro) not between 3 and 200) then
    perform app.lanzar('verificacion_requerida', 'Describe cómo lo confirmaste (entre 3 y 200 caracteres).', 422);
  end if;
  v_contenido := jsonb_build_object('vinculo_id', p_vinculo_id, 'verificacion', p_verificacion,
    'verificacion_otro', case when p_verificacion = 'OTRO' then v_otro end);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'vinculo.aprobar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v := app.vinculo_o_error(p_vinculo_id);
  perform app.exigir_vinculo_visible(v, v_aulas);
  perform app.exigir_vinculo_resoluble(v, array['PENDIENTE'], v_actor.id);
  if (app.aula_vigente_estudiante(v.estudiante_id)).id is null then
    perform app.lanzar('estudiante_sin_aula',
      'El estudiante ya no tiene un aula vigente: no se puede aprobar. Rechaza la solicitud.', 409);
  end if;
  if not exists (select 1 from auth.users u where u.id = v.apoderado_id and u.email_confirmed_at is not null) then
    perform app.lanzar('correo_sin_confirmar',
      'El apoderado todavía no confirmó su correo. Podrás aprobarla cuando lo haga.', 409);
  end if;

  update app.vinculo_apoderado
     set estado = 'APROBADO', aprobado_por = v_actor.id, aprobado_en = clock_timestamp(),
         verificacion = p_verificacion, verificacion_otro = case when p_verificacion = 'OTRO' then v_otro end,
         resuelto_por = v_actor.id, resuelto_en = clock_timestamp()
   where id = p_vinculo_id;
  v_resultado := app.resumen_vinculo(p_vinculo_id);
  perform app.auditar('vinculo.aprobar', 'vinculo_apoderado', p_vinculo_id::text, null,
    jsonb_build_object('verificacion', p_verificacion, 'estudiante_id', v.estudiante_id, 'apoderado_id', v.apoderado_id));
  perform app.idempotencia_registrar(p_operation_id, 'vinculo.aprobar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create or replace function app.cerrar_vinculo(
  p_operation_id uuid, p_vinculo_id uuid, p_motivo text, p_desde text, p_hasta text, p_comando text
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v app.vinculo_apoderado;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
  v_aulas uuid[];
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], true);
  v_aulas := app.vinculo_ambito(v_actor);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('vinculo_id', p_vinculo_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, p_comando, v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  v := app.vinculo_o_error(p_vinculo_id);
  perform app.exigir_vinculo_visible(v, v_aulas);
  perform app.exigir_vinculo_resoluble(v, array[p_desde], v_actor.id);
  update app.vinculo_apoderado
     set estado = p_hasta, motivo = v_motivo, resuelto_por = v_actor.id, resuelto_en = clock_timestamp()
   where id = p_vinculo_id;
  v_resultado := app.resumen_vinculo(p_vinculo_id);
  perform app.auditar(p_comando, 'vinculo_apoderado', p_vinculo_id::text, null,
    jsonb_build_object('estado', p_hasta, 'estudiante_id', v.estudiante_id, 'apoderado_id', v.apoderado_id), v_motivo);
  perform app.idempotencia_registrar(p_operation_id, p_comando, v_contenido, v_resultado);
  return v_resultado;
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
     and not exists (select 1 from app.aulas_asignadas(v_actor.id, app.fecha_escolar(), 'TUTORIA')) then
    return jsonb_build_object('pendientes', 0);
  end if;
  v_aulas := app.vinculo_ambito(v_actor);
  return jsonb_build_object('pendientes', (
    select count(*) from app.vinculo_apoderado w
     where w.estado = 'PENDIENTE' and app.vinculo_visible(w.estudiante_id, v_aulas)));
end;
$$;

create or replace function api.vinculo_detalle(p_vinculo_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v app.vinculo_apoderado;
  v_aula app.aula;
  v_aulas uuid[];
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_aulas := app.vinculo_ambito(v_actor);
  select * into v from app.vinculo_apoderado where id = p_vinculo_id;
  if not found or not app.vinculo_visible(v.estudiante_id, v_aulas) then
    perform app.lanzar('vinculo_no_encontrado', 'La solicitud no existe.', 404);
  end if;
  v_aula := app.aula_vigente_estudiante(v.estudiante_id);
  return app.resumen_vinculo(v.id) || jsonb_build_object(
    'propia', v.apoderado_id = v_actor.id,
    'acciones', jsonb_build_object(
      'aprobar', v.estado = 'PENDIENTE' and v.apoderado_id <> v_actor.id and v_aula.id is not null,
      'rechazar', v.estado = 'PENDIENTE' and v.apoderado_id <> v_actor.id,
      'revocar', v.estado = 'APROBADO' and v.apoderado_id <> v_actor.id),
    'solicitante', (select jsonb_build_object(
        'nombres', c.nombres, 'apellidos', c.apellidos, 'correo', u.email,
        'correo_confirmado', u.email_confirmed_at is not null,
        'tipo_documento', a.tipo_documento, 'numero_documento', a.numero_documento, 'telefono', a.telefono,
        'es_personal', c.tipo = 'PERSONAL')
      from app.cuenta c join app.apoderado a on a.cuenta_id = c.id left join auth.users u on u.id = c.id
      where c.id = v.apoderado_id),
    'estudiante_detalle', (select jsonb_build_object(
        'fecha_nacimiento', e.fecha_nacimiento,
        'documento', (select jsonb_build_object('tipo', d.tipo, 'numero', d.numero)
                        from app.documento_estudiante d where d.estudiante_id = e.id and d.estado = 'VIGENTE'
                       order by case d.tipo when 'DNI' then 1 when 'CE' then 2 when 'PASAPORTE' then 3 else 4 end limit 1),
        'aula_actual', case when v_aula.id is not null then app.nombre_aula(v_aula.grado, v_aula.seccion) end,
        -- N-127: cambió de aula desde que se pidió.
        'cambio_de_aula', v_aula.id is not null and (v_aula.grado <> v.grado or v_aula.seccion <> v.seccion))
      from app.estudiante e where e.id = v.estudiante_id),
    'otros_apoderados', coalesce((
      select jsonb_agg(jsonb_build_object('nombre', c.nombres || ' ' || c.apellidos, 'parentesco', o.parentesco,
                                          'parentesco_otro', o.parentesco_otro, 'estado', o.estado)
             order by o.solicitado_en)
        from app.vinculo_apoderado o join app.cuenta c on c.id = o.apoderado_id
       where o.estudiante_id = v.estudiante_id and o.id <> v.id and o.estado in ('PENDIENTE', 'APROBADO')), '[]'::jsonb),
    'otras_solicitudes', coalesce((
      select jsonb_agg(jsonb_build_object('estudiante', e.apellidos || ', ' || e.nombres, 'codigo', e.codigo,
                                          'estado', o.estado, 'solicitado_en', o.solicitado_en)
             order by o.solicitado_en)
        from app.vinculo_apoderado o join app.estudiante e on e.id = o.estudiante_id
       where o.apoderado_id = v.apoderado_id and o.id <> v.id), '[]'::jsonb),
    -- N-123: antecedentes de la misma persona con el mismo estudiante.
    'antecedentes', coalesce((
      select jsonb_agg(jsonb_build_object('estado', o.estado, 'resuelto_en', o.resuelto_en, 'motivo', o.motivo)
             order by o.resuelto_en)
        from app.vinculo_apoderado o
       where o.apoderado_id = v.apoderado_id and o.estudiante_id = v.estudiante_id and o.id <> v.id
         and o.estado in ('RECHAZADO', 'REVOCADO', 'RETIRADO')), '[]'::jsonb));
end;
$$;

create or replace function api.estudiante_apoderados(p_estudiante_id uuid)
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
  v_aulas := app.vinculo_ambito(v_actor);
  if not app.vinculo_visible(p_estudiante_id, v_aulas) then
    perform app.lanzar('permiso_denegado', 'Solo ves los apoderados de los estudiantes de tu aula de tutoría.', 403);
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', w.id, 'estado', w.estado, 'parentesco', w.parentesco, 'parentesco_otro', w.parentesco_otro,
             'nombre', c.nombres || ' ' || c.apellidos, 'telefono', a.telefono,
             'solicitado_en', w.solicitado_en, 'aprobado_en', w.aprobado_en,
             'puede_revocar', w.estado = 'APROBADO' and w.apoderado_id <> v_actor.id)
           order by w.estado, w.solicitado_en)
      from app.vinculo_apoderado w
      join app.cuenta c on c.id = w.apoderado_id
      join app.apoderado a on a.cuenta_id = w.apoderado_id
     where w.estudiante_id = p_estudiante_id and w.estado in ('PENDIENTE', 'APROBADO')), '[]'::jsonb);
end;
$$;

create or replace function api.vinculos_listar(
  p_estado text default 'PENDIENTE', p_busqueda text default null, p_limite integer default 50, p_desplazamiento integer default 0,
  p_aula_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_hoy date := app.fecha_escolar();
  v_busqueda text := nullif(pg_catalog.btrim(coalesce(p_busqueda, '')), '');
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_aulas uuid[];
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_aulas := app.vinculo_ambito(v_actor);
  if p_estado is not null and p_estado not in ('PENDIENTE', 'APROBADO', 'RECHAZADO', 'REVOCADO', 'RETIRADO') then
    perform app.lanzar('estado_invalido', 'El estado elegido no existe.', 422);
  end if;
  return (
    with filas as (
      select w.*, c.nombres || ' ' || c.apellidos as solicitante, e.codigo, e.apellidos as e_apellidos, e.nombres as e_nombres
        from app.vinculo_apoderado w
        join app.cuenta c on c.id = w.apoderado_id
        join app.estudiante e on e.id = w.estudiante_id
       where (p_estado is null or w.estado = p_estado)
         and app.vinculo_visible(w.estudiante_id, v_aulas)
         and (p_aula_id is null or w.aula_id = p_aula_id)
         and (v_busqueda is null
              or app.texto_busqueda(c.nombres || ' ' || c.apellidos || ' ' || e.apellidos || ' ' || e.nombres || ' ' || e.codigo)
                 like '%' || app.texto_busqueda(v_busqueda) || '%')
    ),
    conteos as (
      select estado, count(*) as n from app.vinculo_apoderado w
       where app.vinculo_visible(w.estudiante_id, v_aulas) group by estado
    )
    select jsonb_build_object(
      'total', (select count(*) from filas),
      'pendientes', (select coalesce(sum(n), 0) from conteos where estado = 'PENDIENTE'),
      'conteos', jsonb_build_object(
        'pendientes', (select coalesce(sum(n), 0) from conteos where estado = 'PENDIENTE'),
        'aprobados', (select coalesce(sum(n), 0) from conteos where estado = 'APROBADO'),
        'rechazados', (select coalesce(sum(n), 0) from conteos where estado = 'RECHAZADO'),
        'revocados', (select coalesce(sum(n), 0) from conteos where estado = 'REVOCADO'),
        'retirados', (select coalesce(sum(n), 0) from conteos where estado = 'RETIRADO')),
      'filas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', f.id, 'estado', f.estado, 'parentesco', f.parentesco, 'parentesco_otro', f.parentesco_otro,
                 'grado', f.grado, 'seccion', f.seccion, 'solicitado_en', f.solicitado_en, 'resuelto_en', f.resuelto_en,
                 'dias_habiles_espera', case when f.estado = 'PENDIENTE'
                                             then app.dias_habiles(app.fecha_escolar(f.solicitado_en), v_hoy) end,
                 'solicitante', f.solicitante,
                 'estudiante', jsonb_build_object('codigo', f.codigo, 'apellidos', f.e_apellidos, 'nombres', f.e_nombres),
                 'propia', f.apoderado_id = v_actor.id)
               order by case when p_estado = 'PENDIENTE' then f.solicitado_en end asc,
                        coalesce(f.resuelto_en, f.solicitado_en) desc, f.id)
          from (select * from filas
                 order by case when p_estado = 'PENDIENTE' then filas.solicitado_en end asc,
                          coalesce(filas.resuelto_en, filas.solicitado_en) desc, filas.id
                 limit v_limite offset greatest(coalesce(p_desplazamiento, 0), 0)) f), '[]'::jsonb)));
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
            -- N-210: también la tutora del aula del estudiante.
            or (app.roles_vigentes(c.id) && array['DOCENTE']
                and (app.aula_vigente_estudiante(new.estudiante_id)).id in (
                      select app.aulas_asignadas(c.id, app.fecha_escolar(), 'TUTORIA'))))
    on conflict (destinatario_id, clave) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function app.vinculo_ambito(app.cuenta) from public, anon, authenticated, service_role;
revoke all on function app.vinculo_visible(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function app.exigir_vinculo_visible(app.vinculo_apoderado, uuid[]) from public, anon, authenticated, service_role;
revoke all on function app.cerrar_vinculo(uuid, uuid, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function app.avisar_solicitud_apoderado() from public, anon, authenticated, service_role;
