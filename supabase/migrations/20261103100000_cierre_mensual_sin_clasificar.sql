-- =============================================================================
-- Cierre mensual: no se congela una casilla en blanco (N-61)
-- Requisitos: RF-MES-01, invariante 11 · Base Maestra §7.8, N-16, N-61
-- Qué hace:   un estudiante incorporado con fecha de un día ya cerrado queda
--             «sin ingreso» (sin falta automática, N-61). Si se cerrara el mes
--             así, su casilla del reporte definitivo saldría en blanco.
--             app.evaluar_cierre_mensual informa esos casos («sin_clasificar»:
--             estudiante y fecha) y el aula queda en SIN_CLASIFICAR, que impide
--             el cierre hasta que se registre su ingreso o se regularice.
-- Reversión:  la función conserva su firma; volver a la definición de
--             20261102100200 con otra migración.
-- =============================================================================

create or replace function app.evaluar_cierre_mensual(p_aula_id uuid, p_mes date)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_inicio date := date_trunc('month', p_mes)::date;
  v_fin date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
  v_cierre app.cierre_mensual;
  v_sin_cerrar jsonb;
  v_pendientes integer;
  v_salidas integer;
  v_sin_clasificar jsonb;
  v_estado text;
begin
  select * into v_cierre from app.cierre_mensual where aula_id = p_aula_id and mes = v_inicio and estado = 'VIGENTE';
  -- Días de clases con estudiantes asignados y sin cierre diario vigente.
  select coalesce(jsonb_agg(d.fecha order by d.fecha), '[]'::jsonb) into v_sin_cerrar
    from (select g::date as fecha from generate_series(v_inicio, v_fin, interval '1 day') g) d
   where (select lectivo from app.dia_escolar(p_aula_id, d.fecha))
     and exists (select 1 from app.asignacion_estudiante s where s.aula_id = p_aula_id and s.vigencia @> d.fecha)
     and not exists (select 1 from app.cierre_diario c where c.aula_id = p_aula_id and c.fecha = d.fecha
                        and c.deshecho_en is null);
  select count(*) into v_pendientes from app.estado_diario e
   where e.aula_id = p_aula_id and e.fecha between v_inicio and v_fin and e.clasificacion_final = 'PENDIENTE';
  select count(*) into v_salidas from app.hecho_asistencia h
   where h.aula_id = p_aula_id and h.fecha between v_inicio and v_fin
     and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') and h.anulado_en is null
     and app.permanencia(h.estudiante_id, h.fecha) <> 'SALIDA_DEFINITIVA';
  -- N-61: estudiantes asignados al aula en un día cerrado y sin clasificación
  -- (p. ej. incorporados después del cierre). Su casilla saldría en blanco.
  select coalesce(jsonb_agg(jsonb_build_object(
           'estudiante_id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres,
           'fecha', c.fecha) order by c.fecha, e.apellidos, e.nombres, e.id), '[]'::jsonb)
    into v_sin_clasificar
    from app.cierre_diario c
    join app.asignacion_estudiante s on s.aula_id = c.aula_id and s.vigencia @> c.fecha
    join app.estudiante e on e.id = s.estudiante_id
   where c.aula_id = p_aula_id and c.fecha between v_inicio and v_fin and c.deshecho_en is null
     and not exists (select 1 from app.estado_diario ed
                      where ed.estudiante_id = s.estudiante_id and ed.fecha = c.fecha and ed.aula_id = p_aula_id);

  v_estado := case
    when v_cierre.id is not null then 'YA_CERRADO'
    -- El mes «termina» en su último día o en el fin del año escolar, lo que ocurra antes.
    when least(v_fin, (select y.fin from app.aula x join app.anio_escolar y on y.id = x.anio_id
                        where x.id = p_aula_id)) >= app.fecha_escolar() then 'MES_EN_CURSO'
    when exists (select 1 from app.aula x join app.anio_escolar a on a.id = x.anio_id
                  where x.id = p_aula_id and a.estado = 'CERRADO') then 'ANIO_CERRADO'
    when jsonb_array_length(v_sin_cerrar) > 0 then 'DIAS_SIN_CERRAR'
    when v_pendientes > 0 then 'PENDIENTES'
    when jsonb_array_length(v_sin_clasificar) > 0 then 'SIN_CLASIFICAR'
    else 'LISTO' end;

  return jsonb_build_object(
    'aula_id', p_aula_id,
    'aula', (select app.nombre_aula(grado, seccion) from app.aula where id = p_aula_id),
    'mes', v_inicio,
    'estado', v_estado,
    'dias_sin_cerrar', v_sin_cerrar,
    'pendientes', v_pendientes,
    'salidas_sin_registrar', v_salidas,
    'sin_clasificar', v_sin_clasificar,
    'estudiantes', (select count(distinct s.estudiante_id) from app.asignacion_estudiante s
                     where s.aula_id = p_aula_id and s.vigencia && daterange(v_inicio, v_fin + 1)),
    'cierre', case when v_cierre.id is null then null else jsonb_build_object(
      'id', v_cierre.id, 'version', v_cierre.version, 'cerrado_en', v_cierre.cerrado_en,
      'cerrado_por', app.nombre_cuenta(v_cierre.cerrado_por)) end,
    'version_anterior', (select max(version) from app.cierre_mensual where aula_id = p_aula_id and mes = v_inicio));
end;
$$;
