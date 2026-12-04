-- F17: «¿mañana hay clases?» con datos (pedido de la responsable, 02-12-2026; Base §6.17).
-- Para cada día de un periodo corto: cuántas de las aulas de quien pregunta tienen clases y qué
-- excepciones del calendario las afectan (con su motivo). Solo lee: el calendario se cambia en
-- su pantalla. Mismas aulas que api.asistente_contexto (administrador y auxiliar, todas las del
-- año activo; el docente, las suyas).

create function api.asistente_calendario(p_desde date, p_hasta date)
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
  if p_desde is null or p_hasta is null or p_desde > p_hasta or p_hasta - p_desde > 31 then
    perform app.lanzar('rango_invalido', 'Indica un periodo de hasta un mes.', 422);
  end if;
  if app.roles_vigentes(v_actor.id) && array['ADMIN', 'AUXILIAR'] then
    v_aulas := array(select x.id from app.aula x
                      where x.anio_id = (app.anio_activo()).id and x.estado = 'ACTIVA');
  else
    v_aulas := array(select app.aulas_asignadas_al_empezar(v_actor.id));
  end if;
  return jsonb_build_object(
    'aulas', cardinality(v_aulas),
    'dias', coalesce((
      select jsonb_agg(jsonb_build_object('fecha', f.fecha, 'lectivas', f.lectivas,
                                          'excepciones', f.excepciones) order by f.fecha)
        from (
          select d.fecha,
                 count(*) filter (where e.lectivo) as lectivas,
                 coalesce(jsonb_agg(jsonb_build_object(
                     'aula', app.nombre_aula(x.grado, x.seccion), 'origen', e.origen, 'tipo', e.tipo,
                     'hora_interrupcion', e.hora_interrupcion, 'motivo', c.motivo)
                   order by x.grado, x.seccion) filter (where e.origen <> 'PATRON'), '[]'::jsonb)
                   as excepciones
            from generate_series(p_desde, p_hasta, interval '1 day') g
            cross join lateral (select g::date as fecha) d
            join app.aula x on x.id = any (v_aulas)
            cross join lateral app.dia_escolar(x.id, d.fecha) e
            left join app.calendario_excepcion c on c.id = e.excepcion_id
           group by d.fecha
        ) f), '[]'::jsonb)
  );
end;
$$;
comment on function api.asistente_calendario(date, date) is
  'F17: por día, cuántas aulas de quien pregunta tienen clases y las excepciones del calendario que las afectan.';

revoke all on function api.asistente_calendario(date, date) from public, anon, authenticated, service_role;
grant execute on function api.asistente_calendario(date, date) to authenticated;
