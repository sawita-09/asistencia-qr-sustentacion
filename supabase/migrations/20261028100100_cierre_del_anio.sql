-- =============================================================================
-- Cerrar y reabrir el año escolar
-- Requisitos: RF-ANO-01, RF-MES-04 · Base Maestra §5, §7.9 · escenario E-19
-- Qué hace:
--   - api.anio_cerrar (solo ADMIN): ACTIVO, EN_CIERRE o REABIERTO → CERRADO,
--     solo si todos sus meses con estudiantes están cerrados en todas las
--     aulas (E-19); si no, informa cuáles faltan. Un año cerrado no admite
--     ningún cambio.
--   - api.anio_reabrir (solo ADMIN, con motivo): CERRADO → REABIERTO. Sus
--     meses siguen cerrados: solo se corrigen los que el administrador
--     reabra explícitamente (§7.9); para volver a cerrar el año, todos deben
--     estar cerrados otra vez.
--   - Corrección: un mes se considera terminado en su último día o en el fin
--     del año escolar, lo que ocurra antes (así diciembre se cierra cuando
--     terminan las clases, no en enero).
-- Reversión:  no aplica (funciones nuevas; dos funciones del cierre mensual se
--             reemplazan con la misma firma).
-- =============================================================================

-- Meses del año con aulas (con estudiantes en ese mes) sin cierre mensual vigente.
create function app.meses_abiertos_del_anio(p_anio_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('mes', t.mes, 'aulas', t.aulas) order by t.mes), '[]'::jsonb)
    from (select m.mes, jsonb_agg(app.nombre_aula(x.grado, x.seccion) order by x.grado, x.seccion) as aulas
            from app.anio_escolar a
            join app.aula x on x.anio_id = a.id
            cross join lateral (select g::date as mes
                                  from generate_series(date_trunc('month', a.inicio), date_trunc('month', a.fin),
                                                       interval '1 month') g) m
           where a.id = p_anio_id
             and exists (select 1 from app.asignacion_estudiante s where s.aula_id = x.id
                            and s.vigencia && daterange(m.mes, (m.mes + interval '1 month')::date))
             and not app.mes_cerrado(x.id, m.mes)
           group by m.mes) t;
$$;

create function api.anio_cerrar(p_operation_id uuid, p_anio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_anio app.anio_escolar;
  v_abiertos jsonb;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_contenido := jsonb_build_object('anio_id', p_anio_id);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'anio.cerrar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  perform 1 from app.anio_escolar order by anio for update;
  v_anio := app.anio_o_error(p_anio_id);
  if v_anio.estado = 'CERRADO' then
    perform app.lanzar('anio_cerrado', 'El año escolar ya está cerrado.', 409);
  end if;
  if v_anio.estado = 'PREPARACION' then
    perform app.lanzar('anio_no_cerrable', 'Un año en preparación no se cierra: todavía no empezó.', 409);
  end if;
  v_abiertos := app.meses_abiertos_del_anio(p_anio_id);
  if jsonb_array_length(v_abiertos) > 0 then
    perform app.lanzar('meses_abiertos',
      'Para cerrar el año, todos sus meses deben estar cerrados. Faltan ' || jsonb_array_length(v_abiertos)
      || ' mes(es): revísalos en Cierre mensual.', 409);
  end if;

  v_antes := app.resumen_anio(p_anio_id);
  update app.anio_escolar set estado = 'CERRADO' where id = p_anio_id;
  v_resultado := app.resumen_anio(p_anio_id);
  perform app.auditar('anio.cerrar', 'anio_escolar', p_anio_id::text, v_antes, v_resultado);
  perform app.idempotencia_registrar(p_operation_id, 'anio.cerrar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.anio_reabrir(p_operation_id uuid, p_anio_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text;
  v_anio app.anio_escolar;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'anio.reabrir', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  perform 1 from app.anio_escolar order by anio for update;
  v_anio := app.anio_o_error(p_anio_id);
  if v_anio.estado <> 'CERRADO' then
    perform app.lanzar('anio_no_cerrado', 'Solo se reabre un año cerrado.', 409);
  end if;
  v_antes := app.resumen_anio(p_anio_id);
  update app.anio_escolar set estado = 'REABIERTO' where id = p_anio_id;
  v_resultado := app.resumen_anio(p_anio_id);
  perform app.auditar('anio.reabrir', 'anio_escolar', p_anio_id::text, v_antes, v_resultado, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'anio.reabrir', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- Lo que falta para cerrar el año (para la pantalla de años).
create function api.anio_meses_abiertos(p_anio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  perform app.anio_o_error(p_anio_id);
  return app.meses_abiertos_del_anio(p_anio_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Fin de mes según el fin del año escolar
-- -----------------------------------------------------------------------------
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
     and not exists (select 1 from app.hecho_asistencia s
                      where s.estudiante_id = h.estudiante_id and s.fecha = h.fecha and s.anulado_en is null
                        and s.tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL'));

  v_estado := case
    when v_cierre.id is not null then 'YA_CERRADO'
    -- El mes «termina» en su último día o en el fin del año escolar, lo que ocurra antes.
    when least(v_fin, (select y.fin from app.aula x join app.anio_escolar y on y.id = x.anio_id
                        where x.id = p_aula_id)) >= app.fecha_escolar() then 'MES_EN_CURSO'
    when exists (select 1 from app.aula x join app.anio_escolar a on a.id = x.anio_id
                  where x.id = p_aula_id and a.estado = 'CERRADO') then 'ANIO_CERRADO'
    when jsonb_array_length(v_sin_cerrar) > 0 then 'DIAS_SIN_CERRAR'
    when v_pendientes > 0 then 'PENDIENTES'
    else 'LISTO' end;

  return jsonb_build_object(
    'aula_id', p_aula_id,
    'aula', (select app.nombre_aula(grado, seccion) from app.aula where id = p_aula_id),
    'mes', v_inicio,
    'estado', v_estado,
    'dias_sin_cerrar', v_sin_cerrar,
    'pendientes', v_pendientes,
    'salidas_sin_registrar', v_salidas,
    'estudiantes', (select count(distinct s.estudiante_id) from app.asignacion_estudiante s
                     where s.aula_id = p_aula_id and s.vigencia && daterange(v_inicio, v_fin + 1)),
    'cierre', case when v_cierre.id is null then null else jsonb_build_object(
      'id', v_cierre.id, 'version', v_cierre.version, 'cerrado_en', v_cierre.cerrado_en,
      'cerrado_por', app.nombre_cuenta(v_cierre.cerrado_por)) end,
    'version_anterior', (select max(version) from app.cierre_mensual where aula_id = p_aula_id and mes = v_inicio));
end;
$$;

create or replace function api.meses_pendientes_cierre()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hoy date := app.fecha_escolar();
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  return coalesce((
    select jsonb_agg(jsonb_build_object('mes', t.mes, 'aulas', t.aulas) order by t.mes)
      from (select m.mes, jsonb_agg(app.nombre_aula(x.grado, x.seccion) order by x.grado, x.seccion) as aulas
              from app.anio_escolar a
              join app.aula x on x.anio_id = a.id
              cross join lateral (select g::date as mes from generate_series(date_trunc('month', a.inicio), date_trunc('month', a.fin),
                                                                            interval '1 month') g) m
             where a.estado in ('ACTIVO', 'EN_CIERRE', 'REABIERTO')
               and least((m.mes + interval '1 month - 1 day')::date, a.fin) < v_hoy
               and exists (select 1 from app.asignacion_estudiante s where s.aula_id = x.id
                              and s.vigencia && daterange(m.mes, (m.mes + interval '1 month')::date))
               and not app.mes_cerrado(x.id, m.mes)
             group by m.mes) t), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.meses_abiertos_del_anio(uuid) from public, anon, authenticated, service_role;
revoke all on function api.anio_cerrar(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function api.anio_reabrir(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.anio_meses_abiertos(uuid) from public, anon, authenticated, service_role;
grant execute on function api.anio_cerrar(uuid, uuid) to authenticated;
grant execute on function api.anio_reabrir(uuid, uuid, text) to authenticated;
grant execute on function api.anio_meses_abiertos(uuid) to authenticated;
