-- =============================================================================
-- Estudiantes sin asignación vigente (RF-EST-10) para preparar el año (RF-EST-09)
-- Requisitos: RF-EST-09, RF-EST-10 · Base Maestra §5, §6.3 · N-36, N-37
-- Qué hace:   api.estudiantes_sin_asignacion(año, fecha) lista, paginada, a los
--             estudiantes sin asignación vigente en esa fecha del año:
--               - alcance (N-36): con alguna asignación en el año consultado o en
--                 el año anterior, o sin ninguna aula registrada;
--               - quien tiene una asignación vigente o futura en el año no figura;
--               - situación: AUN_NO_ASIGNADO o ASIGNACION_TERMINADA (con su causa,
--                 la de la última asignación terminada del año);
--               - última aula (de cualquier año) o null = «Sin aula anterior
--                 registrada».
--             Solo ADMIN y AUXILIAR (ven el documento); el auxiliar no consulta
--             años cerrados (§5, «año actual»). La fecha, si no se indica, es hoy
--             dentro del rango del año (su inicio si todavía no empezó).
--             Para preparar el año nuevo (N-37) la interfaz incorpora a cada
--             estudiante con la RPC existente api.estudiante_incorporar.
-- Reversión:  drop function api.estudiantes_sin_asignacion.
-- =============================================================================

create function api.estudiantes_sin_asignacion(
  p_anio_id uuid,
  p_fecha date default null,
  p_buscar text default null,
  p_situacion text default null,
  p_grado integer default null,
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
  v_anio app.anio_escolar;
  v_anterior uuid;
  v_fecha date;
  v_terminos text[];
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_total integer;
  v_filas jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  if p_anio_id is null then
    perform app.lanzar('anio_requerido', 'Indica el año escolar.', 422);
  end if;
  select * into v_anio from app.anio_escolar where id = p_anio_id;
  if not found then
    perform app.lanzar('anio_no_encontrado', 'No existe ese año escolar.', 404);
  end if;
  if v_anio.estado = 'CERRADO' and not ('ADMIN' = any (app.roles_vigentes(v_actor.id))) then
    perform app.lanzar('permiso_denegado', 'Solo el administrador consulta años cerrados.', 403);
  end if;
  if p_situacion is not null and p_situacion not in ('AUN_NO_ASIGNADO', 'ASIGNACION_TERMINADA') then
    perform app.lanzar('situacion_invalida', 'La situación debe ser AUN_NO_ASIGNADO o ASIGNACION_TERMINADA.', 422);
  end if;
  if p_grado is not null and not exists (select 1 from app.grado where numero = p_grado) then
    perform app.lanzar('grado_invalido', 'El grado debe estar entre 1 y 5.', 422);
  end if;
  v_fecha := coalesce(p_fecha, least(greatest(app.fecha_escolar(), v_anio.inicio), v_anio.fin));
  if v_fecha < v_anio.inicio or v_fecha > v_anio.fin then
    perform app.lanzar('fecha_fuera_del_anio', 'La fecha debe estar dentro del año escolar.', 422);
  end if;
  select id into v_anterior from app.anio_escolar where anio = v_anio.anio - 1;

  if nullif(app.texto_busqueda(p_buscar), '') is not null then
    select array_agg(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(t, '\', '\\'), '%', '\%'), '_', '\_'))
      into v_terminos
      from pg_catalog.regexp_split_to_table(app.texto_busqueda(p_buscar), ' ') as t;
  end if;

  with base as (
    select e.id, e.numero, e.codigo, e.apellidos, e.nombres,
           -- Última asignación terminada del año consultado (su causa).
           (select t.causa_termino from app.asignacion_estudiante t
             where t.estudiante_id = e.id and t.anio_id = p_anio_id and upper(t.vigencia) <= v_fecha
             order by upper(t.vigencia) desc limit 1) as causa,
           exists (select 1 from app.asignacion_estudiante t
                    where t.estudiante_id = e.id and t.anio_id = p_anio_id and upper(t.vigencia) <= v_fecha) as terminada,
           -- Última aula hasta la fecha, de cualquier año.
           (select t.id from app.asignacion_estudiante t
             where t.estudiante_id = e.id and lower(t.vigencia) <= v_fecha
             order by upper(t.vigencia) desc limit 1) as ultima_id
      from app.estudiante e
     where (exists (select 1 from app.asignacion_estudiante t
                     where t.estudiante_id = e.id and (t.anio_id = p_anio_id or t.anio_id = v_anterior))
            or not exists (select 1 from app.asignacion_estudiante t where t.estudiante_id = e.id))
       -- Sin asignación vigente ni futura en el año consultado.
       and not exists (select 1 from app.asignacion_estudiante t
                        where t.estudiante_id = e.id and t.anio_id = p_anio_id and upper(t.vigencia) > v_fecha)
       and (v_terminos is null or not exists (
             select 1 from unnest(v_terminos) as q(termino)
              where not (
                app.texto_busqueda(e.apellidos || ' ' || e.nombres) like '%' || q.termino || '%'
                or pg_catalog.lower(e.codigo) like '%' || q.termino || '%'
                or exists (select 1 from app.documento_estudiante d
                            where d.estudiante_id = e.id and d.estado = 'VIGENTE'
                              and pg_catalog.lower(d.numero) like '%' || q.termino || '%'))))
  ),
  filtradas as (
    select b.*, case when b.terminada then 'ASIGNACION_TERMINADA' else 'AUN_NO_ASIGNADO' end as situacion,
           x.grado, x.seccion, x.id as aula_id, a.anio as anio_aula, upper(s.vigencia) - 1 as hasta,
           app.texto_busqueda(b.apellidos) as orden_apellidos, app.texto_busqueda(b.nombres) as orden_nombres
      from base b
      left join app.asignacion_estudiante s on s.id = b.ultima_id
      left join app.aula x on x.id = s.aula_id
      left join app.anio_escolar a on a.id = x.anio_id
     where (p_situacion is null or p_situacion = case when b.terminada then 'ASIGNACION_TERMINADA' else 'AUN_NO_ASIGNADO' end)
       and (p_grado is null or x.grado = p_grado)
  )
  select (select count(*)::integer from filtradas),
         coalesce((select jsonb_agg(jsonb_build_object(
                     'id', f.id, 'codigo', f.codigo, 'apellidos', f.apellidos, 'nombres', f.nombres,
                     'documento', app.documento_principal(f.id),
                     'situacion', f.situacion,
                     'causa', f.causa,
                     'causa_descripcion', (select c.descripcion from app.causa_termino c where c.codigo = f.causa),
                     'ultima_aula', case when f.aula_id is null then null else jsonb_build_object(
                       'id', f.aula_id, 'nombre', app.nombre_aula(f.grado, f.seccion), 'anio', f.anio_aula,
                       'hasta', f.hasta) end)
                     order by f.grado nulls last, f.seccion, f.orden_apellidos, f.orden_nombres, f.numero)
                     from (select * from filtradas
                            order by grado nulls last, seccion, orden_apellidos, orden_nombres, numero
                            limit v_limite offset v_desplazamiento) f), '[]'::jsonb)
    into v_total, v_filas;

  return jsonb_build_object('anio_id', p_anio_id, 'fecha', v_fecha, 'total', v_total, 'limite', v_limite,
                            'desplazamiento', v_desplazamiento, 'filas', v_filas);
end;
$$;

revoke all on function api.estudiantes_sin_asignacion(uuid, date, text, text, integer, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function api.estudiantes_sin_asignacion(uuid, date, text, text, integer, integer, integer) to authenticated;
