-- =============================================================================
-- Datos del reporte mensual (preliminar o definitivo)
-- Requisitos: RF-REP-01 a RF-REP-04, RF-REP-07, RF-MES-02 · Base Maestra
--             §6.10.1, §9.4 · N-29 a N-31 · escenario E-21
-- Qué hace:   api.reporte_mensual devuelve, por aula del alcance, el
--             encabezado institucional y la matriz del mes. Si el mes está
--             cerrado, sale de su versión VIGENTE tal como se guardó
--             (DEFINITIVO, con su número de versión; los nombres y documentos
--             no cambian aunque se corrijan después). Si no, se calcula en
--             vivo (PRELIMINAR). La pantalla y el Excel usan esta misma
--             respuesta (§9.4). ADMIN y AUXILIAR.
-- Reversión:  función nueva; se elimina sin tocar datos.
-- =============================================================================

create function app.reporte_aula(p_aula_id uuid, p_mes date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with aula as (
    select x.id, x.grado, x.seccion, g.nombre as grado_nombre, a.anio
      from app.aula x join app.grado g on g.numero = x.grado join app.anio_escolar a on a.id = x.anio_id
     where x.id = p_aula_id
  ),
  cierre as (
    select * from app.cierre_mensual
     where aula_id = p_aula_id and mes = date_trunc('month', p_mes)::date and estado = 'VIGENTE'
  ),
  vivo as (
    select app.matriz_mensual(p_aula_id, p_mes) as m where not exists (select 1 from cierre)
  )
  select jsonb_build_object(
    'aula_id', aula.id, 'aula', app.nombre_aula(aula.grado, aula.seccion),
    'grado', aula.grado, 'grado_nombre', aula.grado_nombre, 'seccion', aula.seccion, 'anio', aula.anio,
    'tipo', case when exists (select 1 from cierre) then 'DEFINITIVO' else 'PRELIMINAR' end,
    'version', (select version from cierre),
    'cerrado_en', (select cerrado_en from cierre),
    'dias', coalesce((select dias from cierre), (select m -> 'dias' from vivo)),
    'filas', coalesce(
      (select jsonb_agg(jsonb_build_object('orden', f.orden, 'estudiante_id', f.estudiante_id, 'codigo', f.codigo,
                                           'apellidos', f.apellidos, 'nombres', f.nombres, 'documento', f.documento,
                                           'celdas', f.celdas) order by f.orden)
         from app.cierre_mensual_fila f join cierre on cierre.id = f.cierre_id),
      (select m -> 'filas' from vivo), '[]'::jsonb))
  from aula;
$$;

create function api.reporte_mensual(p_mes date, p_alcance text, p_aula_id uuid default null, p_grado integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  perform app.validar_alcance_mensual(p_alcance, p_aula_id, p_grado, p_mes);
  return jsonb_build_object(
    'mes', date_trunc('month', p_mes)::date,
    'generado_en', clock_timestamp(),
    'institucion', (select jsonb_build_object(
                      'numero_ie', i.numero_ie, 'nombre_ie', i.nombre_ie, 'codigo_modular', i.codigo_modular,
                      'dre_codigo', i.dre_codigo, 'dre_nombre', i.dre_nombre,
                      'ugel_codigo', i.ugel_codigo, 'ugel_nombre', i.ugel_nombre,
                      'gestion', i.gestion, 'nivel', i.nivel, 'zona_horaria', i.zona_horaria)
                      from app.institucion i),
    'aulas', coalesce((select jsonb_agg(app.reporte_aula(x.id, p_mes) order by x.grado, x.seccion)
                         from app.aulas_del_mes(p_alcance, p_aula_id, p_grado, p_mes) x), '[]'::jsonb));
end;
$$;

revoke all on function app.reporte_aula(uuid, date) from public, anon, authenticated, service_role;
revoke all on function api.reporte_mensual(date, text, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function api.reporte_mensual(date, text, uuid, integer) to authenticated;
