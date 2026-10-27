-- =============================================================================
-- Solicitudes de apoderados: aviso en la campana al llegar, filtro por aula y conteos
-- Requisitos: RF-APO-03, RF-MES-05 (avisos internos) · Base Maestra §5,
--             N-125, N-181, N-182 · revisión de la usuaria U6 y U8 (F13d)
-- Qué hace:
--   - Disparador app.avisar_solicitud_apoderado: al insertarse una solicitud
--     pendiente, un aviso interno al administrador y a cada auxiliar activo,
--     con la solicitud como referencia. Un disparador (y no un cambio en
--     api.familia_solicitar_vinculo) para no reescribir esa RPC y para que las
--     solicitudes anteriores al cambio no generen avisos. La clave única de
--     app.aviso_interno evita duplicados.
--   - api.vinculos_listar: p_aula_id (al final, las llamadas por posición
--     siguen valiendo) filtra por el aula con la que coincidió la solicitud;
--     'conteos' trae pendientes, aprobados, rechazados, revocados y retirados
--     de toda la institución, sin depender de los filtros. 'pendientes' se
--     conserva.
-- Reversión:  eliminar el disparador y su función; recrear api.vinculos_listar
--             de 20261108100000 (no toca datos).
-- =============================================================================

create function app.avisar_solicitud_apoderado()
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
       and app.roles_vigentes(c.id) && array['ADMIN', 'AUXILIAR']
    on conflict (destinatario_id, clave) do nothing;
  end if;
  return new;
end;
$$;

create trigger vinculo_apoderado_avisar_solicitud
  after insert on app.vinculo_apoderado
  for each row execute function app.avisar_solicitud_apoderado();

drop function api.vinculos_listar(text, text, integer, integer);

create function api.vinculos_listar(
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
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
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
         and (p_aula_id is null or w.aula_id = p_aula_id)
         and (v_busqueda is null
              or app.texto_busqueda(c.nombres || ' ' || c.apellidos || ' ' || e.apellidos || ' ' || e.nombres || ' ' || e.codigo)
                 like '%' || app.texto_busqueda(v_busqueda) || '%')
    ),
    conteos as (
      select estado, count(*) as n from app.vinculo_apoderado group by estado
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

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.avisar_solicitud_apoderado() from public, anon, authenticated, service_role;
revoke all on function api.vinculos_listar(text, text, integer, integer, uuid) from public, anon, authenticated, service_role;
grant execute on function api.vinculos_listar(text, text, integer, integer, uuid) to authenticated;
