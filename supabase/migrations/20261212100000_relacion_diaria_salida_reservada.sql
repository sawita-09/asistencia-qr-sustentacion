-- =============================================================================
-- Relación diaria: la salida del estudiante solo la reciben administrador y auxiliar
-- Requisitos: Base Maestra §5 («el docente común ve solo el ingreso de hoy») · N-58 · N-95
-- Qué corrige (hallado en la revisión del código del 11/12-12-2026):
--   api.relacion_diaria ya reservaba «documento» y «permanencia» a ADMIN y AUXILIAR, pero
--   el objeto «salida» (hora, tipo, motivo escrito, hora programada) se entregaba también
--   al docente. El motivo de una salida anticipada es texto libre («cita médica»…): un
--   dato del menor que el docente no debe ver (N-95: no ve movimientos ni permanencias).
--   Ahora «salida» es null para quien no es ADMIN ni AUXILIAR. Nada más cambia.
-- Misma firma: los privilegios se conservan; se reafirman al final por la regla del proyecto.
-- =============================================================================

CREATE OR REPLACE FUNCTION api.relacion_diaria(p_fecha date, p_aula_id uuid DEFAULT NULL::uuid, p_grado integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor app.cuenta;
  v_sensible boolean;
  v_hoy date := app.fecha_escolar();
  v_alcance text := case when p_aula_id is not null then 'AULA' when p_grado is not null then 'GRADO' else 'SECUNDARIA' end;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_sensible := app.roles_vigentes(v_actor.id) && array['ADMIN', 'AUXILIAR'];
  if p_fecha is null then
    perform app.lanzar('fecha_requerida', 'Indica la fecha.', 422);
  end if;
  if not v_sensible and p_fecha <> v_hoy then
    perform app.lanzar('permiso_denegado', 'El docente solo consulta la asistencia de hoy.', 403);
  end if;

  return jsonb_build_object(
    'fecha', p_fecha,
    'generado_en', clock_timestamp(),
    'aulas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'aula_id', x.id, 'aula', app.nombre_aula(x.grado, x.seccion), 'grado', x.grado, 'seccion', x.seccion,
               'lectivo', (select lectivo from app.dia_escolar(x.id, p_fecha)),
               'cerrada', exists (select 1 from app.cierre_diario c where c.aula_id = x.id and c.fecha = p_fecha and c.deshecho_en is null))
               order by x.grado, x.seccion)
        from app.aulas_del_alcance(v_alcance, p_aula_id, p_grado, p_fecha) x
       where v_sensible or x.id in (select * from app.aulas_asignadas(v_actor.id, p_fecha))), '[]'::jsonb),
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'estudiante_id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres,
               'documento', case when v_sensible then app.documento_principal(e.id) end,
               'aula_id', x.id, 'aula', app.nombre_aula(x.grado, x.seccion), 'grado', x.grado, 'seccion', x.seccion,
               'estado', case
                 when not (select lectivo from app.dia_escolar(x.id, p_fecha)) then 'NO_LECTIVO'
                 when ed.clasificacion_final is not null then ed.clasificacion_final
                 else 'SIN_INGRESO' end,
               'origen', ed.origen,
               'ingreso', (select jsonb_build_object('hora', h.hora_observada, 'origen', h.origen, 'registrada_en', h.registrada_en,
                                                   'diferido', h.diferido)
                             from app.hecho_asistencia h where h.estudiante_id = e.id and h.fecha = p_fecha
                              and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') and h.anulado_en is null),
               'salida', case when v_sensible and u.tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL', 'SALIDA_ANTICIPADA', 'CONFIRMACION_SALIDA',
                                              'SALIDA_AUTOMATICA')
                              then jsonb_build_object('hora', u.hora_observada, 'tipo', u.tipo, 'motivo', u.motivo,
                                                      'hora_programada', u.hora_programada, 'diferido', u.diferido) end,
               'permanencia', case when v_sensible then app.permanencia(e.id, p_fecha) end)
               order by x.grado, x.seccion, e.apellidos, e.nombres, e.numero)
        from app.aulas_del_alcance(v_alcance, p_aula_id, p_grado, p_fecha) x
        join app.asignacion_estudiante s on s.aula_id = x.id and s.vigencia @> p_fecha
        join app.estudiante e on e.id = s.estudiante_id
        left join app.estado_diario ed on ed.estudiante_id = e.id and ed.fecha = p_fecha
        left join lateral app.ultimo_hecho(e.id, p_fecha) u on true
       where v_sensible or x.id in (select * from app.aulas_asignadas(v_actor.id, p_fecha))), '[]'::jsonb));
end;
$function$;

revoke all on function api.relacion_diaria(date, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function api.relacion_diaria(date, uuid, integer) to authenticated;
