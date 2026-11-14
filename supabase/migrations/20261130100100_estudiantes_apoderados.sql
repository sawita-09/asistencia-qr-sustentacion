-- =============================================================================
-- Ver por aula qué estudiantes tienen apoderado vinculado (N-218)
-- Requisitos: RF-EST-07, RF-APO-03 · Base Maestra §5 (matriz), N-210, N-218
--             (pedido por la responsable el 13-11-2026, primer día del piloto)
-- Qué hace:
--   Hasta ahora los apoderados de un estudiante solo se veían en su ficha: para
--   saber a qué familias de un aula les falta registrarse había que cotejar la
--   bandeja de solicitudes contra la nómina, a mano. api.estudiantes_buscar:
--   - devuelve en cada fila «apoderados» = { aprobados, pendientes } (vínculos
--     en estado APROBADO y PENDIENTE; los rechazados y revocados no cuentan);
--   - acepta el filtro p_apoderado: 'CON' (al menos uno aprobado), 'SIN'
--     (ninguno aprobado, tenga o no una solicitud pendiente) o 'PENDIENTE' (al
--     menos una solicitud pendiente);
--   - con un aula elegida devuelve «resumen_apoderados» = { con, sin,
--     pendientes } de los estudiantes de la lista, antes de aplicar ese filtro.
--   Ámbito: el mismo que las solicitudes (N-210). El administrador y el auxiliar
--   lo ven de todos; la tutora o el tutor, solo de los estudiantes de su aula de
--   tutoría (hoy o, antes del primer día del año, la de ese día: N-215); el
--   docente de curso no lo ve. Donde el actor no puede verlo, «apoderados» y el
--   resumen van en null; el filtro solo deja pasar estudiantes visibles y un
--   docente sin tutoría que lo usa recibe 403.
--   Los vínculos son el estado de hoy: no dependen de la fecha consultada.
--   Lo demás de la consulta (búsqueda, aula, año, grado, paginación y lo que ve
--   el docente) no cambia. La firma gana un parámetro con valor por defecto, así
--   que una llamada con los siete parámetros anteriores responde igual.
-- Reversión:  eliminar esta función y recrear api.estudiantes_buscar de siete
--             parámetros desde 20261129100100.
-- =============================================================================

drop function api.estudiantes_buscar(text, uuid, uuid, date, integer, integer, integer);

create function api.estudiantes_buscar(
  p_buscar text default null,
  p_aula_id uuid default null,
  p_anio_id uuid default null,
  p_fecha date default null,
  p_limite integer default 50,
  p_desplazamiento integer default 0,
  p_grado integer default null,
  p_apoderado text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_sensible boolean;
  v_hoy date := app.fecha_escolar();
  v_fecha date;
  v_terminos text[];
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_total integer;
  v_filas jsonb;
  -- N-218: null = ve los vínculos de todos; vacío = de nadie; si no, sus aulas de tutoría.
  v_aulas uuid[];
  v_ve_vinculos boolean;
  v_resumen jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_sensible := app.roles_vigentes(v_actor.id) && array['ADMIN', 'AUXILIAR'];
  -- El docente consulta solo el día de hoy (no puede recorrer otras fechas).
  v_fecha := case when v_sensible then coalesce(p_fecha, v_hoy) else v_hoy end;

  if not v_sensible then
    v_aulas := coalesce((select array_agg(a) from app.aulas_asignadas_al_empezar(v_actor.id, 'TUTORIA') a), '{}');
  end if;
  v_ve_vinculos := v_sensible or cardinality(v_aulas) > 0;
  if p_apoderado is not null then
    if p_apoderado not in ('CON', 'SIN', 'PENDIENTE') then
      perform app.lanzar('filtro_invalido', 'El filtro de apoderado no es válido.', 422);
    end if;
    if not v_ve_vinculos then
      perform app.lanzar('permiso_denegado',
        'Solo el administrador, el auxiliar y la tutora o el tutor del aula ven los apoderados.', 403);
    end if;
  end if;

  if nullif(app.texto_busqueda(p_buscar), '') is not null then
    select array_agg(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(t, '\', '\\'), '%', '\%'), '_', '\_'))
      into v_terminos
      from pg_catalog.regexp_split_to_table(app.texto_busqueda(p_buscar), ' ') as t;
  end if;

  with base as (
    select e.id, e.numero, app.texto_busqueda(e.apellidos) as orden_apellidos,
           app.texto_busqueda(e.nombres) as orden_nombres,
           -- N-218: solo se cuenta donde el actor puede verlo.
           v_ve_vinculos and app.vinculo_visible(e.id, v_aulas) as ve_vinculos,
           (select count(*)::integer from app.vinculo_apoderado w
             where w.estudiante_id = e.id and w.estado = 'APROBADO') as aprobados,
           (select count(*)::integer from app.vinculo_apoderado w
             where w.estudiante_id = e.id and w.estado = 'PENDIENTE') as pendientes
      from app.estudiante e
     -- Aula: vigente en la fecha o próxima (una incorporación con fecha efectiva futura).
     where (p_aula_id is null or exists (select 1 from app.asignacion_estudiante t
                                          where t.estudiante_id = e.id and t.aula_id = p_aula_id
                                            and upper(t.vigencia) > v_fecha))
       and (p_anio_id is null or exists (select 1 from app.asignacion_estudiante t
                                          where t.estudiante_id = e.id and t.anio_id = p_anio_id))
       -- Grado: con la misma regla que el aula (vigente en la fecha o próxima), dentro del año elegido.
       and (p_grado is null or exists (select 1 from app.asignacion_estudiante t
                                        join app.aula x on x.id = t.aula_id
                                        where t.estudiante_id = e.id and x.grado = p_grado
                                          and (p_anio_id is null or t.anio_id = p_anio_id)
                                          and upper(t.vigencia) > v_fecha))
       -- Docente: sus aulas de hoy o, antes del primer día del año, las de ese día (N-216).
       and (v_sensible or app.estudiante_de_mis_aulas(v_actor.id, e.id))
       and (v_terminos is null or not exists (
             select 1 from unnest(v_terminos) as q(termino)
              where not (
                app.texto_busqueda(e.apellidos || ' ' || e.nombres) like '%' || q.termino || '%'
                or pg_catalog.lower(e.codigo) like '%' || q.termino || '%'
                or (v_sensible and exists (
                      select 1 from app.documento_estudiante d
                       where d.estudiante_id = e.id and d.estado = 'VIGENTE'
                         and pg_catalog.lower(d.numero) like '%' || q.termino || '%')))))
  ),
  filtradas as (
    select * from base b
     where p_apoderado is null
        or (b.ve_vinculos and case p_apoderado
                                when 'CON' then b.aprobados > 0
                                when 'SIN' then b.aprobados = 0
                                else b.pendientes > 0
                              end)
  )
  select (select count(*)::integer from filtradas),
         coalesce((select jsonb_agg(
                            app.resumen_estudiante(p.id, v_sensible, v_fecha)
                            || jsonb_build_object('apoderados',
                                 case when p.ve_vinculos
                                      then jsonb_build_object('aprobados', p.aprobados, 'pendientes', p.pendientes)
                                 end)
                            order by p.orden_apellidos, p.orden_nombres, p.numero)
                     from (select * from filtradas
                            order by orden_apellidos, orden_nombres, numero
                            limit v_limite offset v_desplazamiento) p), '[]'::jsonb),
         -- El resumen describe el aula elegida, no lo que deja el filtro de apoderado.
         case when p_aula_id is not null and v_ve_vinculos and exists (select 1 from base where ve_vinculos)
              then (select jsonb_build_object(
                             'con', count(*) filter (where b.aprobados > 0),
                             'sin', count(*) filter (where b.aprobados = 0),
                             'pendientes', count(*) filter (where b.pendientes > 0))
                      from base b where b.ve_vinculos)
         end
    into v_total, v_filas, v_resumen;

  return jsonb_build_object('total', v_total, 'limite', v_limite, 'desplazamiento', v_desplazamiento,
                            'fecha', v_fecha, 'filas', v_filas, 'resumen_apoderados', v_resumen);
end;
$$;

comment on function api.estudiantes_buscar(text, uuid, uuid, date, integer, integer, integer, text) is
  'Lista de estudiantes con filtros (RF-EST-07). N-218: conteo de apoderados por fila, filtro y resumen por aula, con el ámbito de las solicitudes.';

revoke all on function api.estudiantes_buscar(text, uuid, uuid, date, integer, integer, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function api.estudiantes_buscar(text, uuid, uuid, date, integer, integer, integer, text) to authenticated;
