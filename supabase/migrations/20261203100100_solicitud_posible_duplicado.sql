-- =============================================================================
-- Marca de «posible duplicado» en las solicitudes de apoderados
-- Requisitos: RF-APO-03 · Base Maestra N-107, N-99, N-220
-- Qué hace:   una persona puede registrarse dos veces con correos distintos y
--             dejar dos solicitudes del mismo estudiante. La bandeja y el
--             detalle marcan una solicitud PENDIENTE cuando otra cuenta con el
--             MISMO documento tiene otra solicitud pendiente o ya aprobada del
--             mismo estudiante. Solo lo ve el personal que revisa: el registro
--             no se bloquea ni revela nada a quien se registra (N-99).
-- Reversión:  volver a crear api.vinculos_listar y api.vinculo_detalle como en
--             20261125100000 y eliminar app.vinculo_posible_duplicado.
-- =============================================================================

create index if not exists vinculo_apoderado_estudiante_estado_idx
  on app.vinculo_apoderado (estudiante_id, estado);

-- La otra solicitud (la más antigua) del mismo estudiante hecha por otra cuenta
-- con el mismo documento. Solo se calcula para solicitudes pendientes.
create function app.vinculo_posible_duplicado(p_vinculo_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('id', o.id, 'estado', o.estado, 'solicitado_en', o.solicitado_en)
    from app.vinculo_apoderado w
    join app.apoderado a on a.cuenta_id = w.apoderado_id
    join app.vinculo_apoderado o
      on o.estudiante_id = w.estudiante_id
     and o.apoderado_id <> w.apoderado_id
     and o.estado in ('PENDIENTE', 'APROBADO')
    join app.apoderado b
      on b.cuenta_id = o.apoderado_id
     and b.tipo_documento = a.tipo_documento
     and b.numero_documento = a.numero_documento
   where w.id = p_vinculo_id and w.estado = 'PENDIENTE'
   order by o.solicitado_en, o.id
   limit 1;
$$;

comment on function app.vinculo_posible_duplicado(uuid) is
  'N-220: otra solicitud pendiente o aprobada del mismo estudiante, de otra cuenta con el mismo documento.';

revoke all on function app.vinculo_posible_duplicado(uuid) from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- api.vinculo_detalle y api.vinculos_listar: las mismas de 20261125100000, con
-- el campo «posible_duplicado».
-- -----------------------------------------------------------------------------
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
    'posible_duplicado', app.vinculo_posible_duplicado(v.id),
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
                 'propia', f.apoderado_id = v_actor.id,
                 'posible_duplicado', app.vinculo_posible_duplicado(f.id) is not null)
               order by case when p_estado = 'PENDIENTE' then f.solicitado_en end asc,
                        coalesce(f.resuelto_en, f.solicitado_en) desc, f.id)
          from (select * from filas
                 order by case when p_estado = 'PENDIENTE' then filas.solicitado_en end asc,
                          coalesce(filas.resuelto_en, filas.solicitado_en) desc, filas.id
                 limit v_limite offset greatest(coalesce(p_desplazamiento, 0), 0)) f), '[]'::jsonb)));
end;
$$;

revoke all on function api.vinculo_detalle(uuid) from public, anon, authenticated, service_role;
grant execute on function api.vinculo_detalle(uuid) to authenticated;
revoke all on function api.vinculos_listar(text, text, integer, integer, uuid) from public, anon, authenticated, service_role;
grant execute on function api.vinculos_listar(text, text, integer, integer, uuid) to authenticated;
