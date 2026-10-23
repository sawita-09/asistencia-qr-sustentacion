-- =============================================================================
-- Pendientes de salida (E2, F10c)
-- Requisitos: RF-SAL-08 · Base Maestra §7.10, N-66, N-69, N-70
-- Qué hace:   api.pendientes_salida(fecha, aula | grado | secundaria): quién no
--             terminó el día con una salida, por categoría:
--               - TEMPORAL_SIN_RETORNO: salida temporal sin retorno (hoy, con el
--                 retraso hasta ahora);
--               - PERMANENCIA_VENCIDA: con permanencia autorizada, pasada su hora
--                 límite sin salida (N-66);
--               - SIN_SALIDA: dentro sin permanencia; hoy solo después de
--                 fin_salida (antes es normal que esté dentro, N-69);
--               - AUTOMATICA_SIN_CONFIRMAR: salida automática sin confirmar
--                 (vacía hasta F10d).
--             En fechas pasadas cuenta todo el que no terminó con una salida
--             definitiva. ADMIN y AUXILIAR.
-- Reversión:  no aplica (función nueva).
-- =============================================================================

create function api.pendientes_salida(p_fecha date, p_aula_id uuid default null, p_grado integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz := clock_timestamp();
  v_hoy date := app.fecha_escolar(v_ahora);
  v_hora time := app.hora_escolar(v_ahora);
  v_alcance text := case when p_aula_id is not null then 'AULA' when p_grado is not null then 'GRADO' else 'SECUNDARIA' end;
  v_filas jsonb;
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  if p_fecha is null then
    perform app.lanzar('fecha_requerida', 'Indica la fecha.', 422);
  end if;
  if p_fecha > v_hoy then
    perform app.lanzar('fecha_futura', 'No se consultan fechas futuras.', 422);
  end if;

  with base as (
    select e.id as estudiante_id, e.codigo, e.apellidos, e.nombres, x.id as aula_id,
           app.nombre_aula(x.grado, x.seccion) as aula, x.grado, x.seccion,
           app.permanencia(e.id, p_fecha) as estado,
           app.ultimo_hecho(e.id, p_fecha) as ultimo,
           app.permanencia_vigente(e.id, p_fecha) as permiso,
           (select h.fin_salida from app.horario_efectivo(x.id, p_fecha, v_ahora) h) as fin_salida
      from app.aulas_del_alcance(v_alcance, p_aula_id, p_grado, p_fecha) x
      join app.asignacion_estudiante s on s.aula_id = x.id and s.vigencia @> p_fecha
      join app.estudiante e on e.id = s.estudiante_id
  ),
  clasificados as (
    select b.*,
           case
             when b.estado = 'FUERA_TEMPORAL' then 'TEMPORAL_SIN_RETORNO'
             when b.estado = 'SALIDA_AUTOMATICA_NO_CONFIRMADA' then 'AUTOMATICA_SIN_CONFIRMAR'
             when b.estado <> 'DENTRO' then null
             when (b.permiso).id is not null then
               case when p_fecha < v_hoy or v_hora > (b.permiso).hora_limite then 'PERMANENCIA_VENCIDA' end
             when p_fecha < v_hoy or v_hora >= b.fin_salida then 'SIN_SALIDA'
           end as categoria
      from base b
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'estudiante_id', c.estudiante_id, 'codigo', c.codigo, 'apellidos', c.apellidos, 'nombres', c.nombres,
           'aula_id', c.aula_id, 'aula', c.aula, 'categoria', c.categoria,
           'ingreso', (select jsonb_build_object('hora', h.hora_observada, 'origen', h.origen)
                         from app.ingreso_vigente(c.estudiante_id, p_fecha) h where h.id is not null),
           'ultimo', app.resumen_hecho((c.ultimo).id),
           'minutos_retraso', case when c.categoria = 'TEMPORAL_SIN_RETORNO' and p_fecha = v_hoy then
               greatest(0, floor(extract(epoch from (v_hora - (select m.hora_prevista_retorno from app.autorizacion_movimiento m
                                                                where m.id = (c.ultimo).autorizacion_id))) / 60))::integer end,
           'permanencia', case when c.categoria = 'PERMANENCIA_VENCIDA' then jsonb_build_object(
               'id', (c.permiso).id, 'motivo', (c.permiso).motivo, 'responsable', (c.permiso).responsable,
               'hora_limite', (c.permiso).hora_limite) end)
           order by c.categoria, c.grado, c.seccion, c.apellidos, c.nombres, c.estudiante_id), '[]'::jsonb)
    into v_filas
    from clasificados c
   where c.categoria is not null;

  return jsonb_build_object(
    'fecha', p_fecha,
    'generado_en', v_ahora,
    'alcance', v_alcance,
    'conteos', jsonb_build_object(
      'SIN_SALIDA', (select count(*) from jsonb_array_elements(v_filas) f where f ->> 'categoria' = 'SIN_SALIDA'),
      'TEMPORAL_SIN_RETORNO', (select count(*) from jsonb_array_elements(v_filas) f where f ->> 'categoria' = 'TEMPORAL_SIN_RETORNO'),
      'PERMANENCIA_VENCIDA', (select count(*) from jsonb_array_elements(v_filas) f where f ->> 'categoria' = 'PERMANENCIA_VENCIDA'),
      'AUTOMATICA_SIN_CONFIRMAR', (select count(*) from jsonb_array_elements(v_filas) f where f ->> 'categoria' = 'AUTOMATICA_SIN_CONFIRMAR')),
    'filas', v_filas);
end;
$$;

revoke all on function api.pendientes_salida(date, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function api.pendientes_salida(date, uuid, integer) to authenticated;
