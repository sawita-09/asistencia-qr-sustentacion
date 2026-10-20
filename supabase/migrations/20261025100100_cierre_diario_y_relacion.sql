-- =============================================================================
-- Cierre diario, relación diaria y avisos (Corte 1)
-- Requisitos: RF-ASI-08 a RF-ASI-12, RF-EST-08 (N-16), invariantes 7, 8 ·
--             Base Maestra §5, §6.6, §7.4, §7.7 · escenarios E-13, E-14
-- Qué hace:
--   - api.cierre_diario_vista_previa / api.cierre_diario_ejecutar: por aula,
--     grado o toda la secundaria, con resultado por aula (CERRADA, YA_CERRADA,
--     NO_LECTIVO, ANTES_DE_HORA). Hoy solo después de entrada + tolerancia
--     (en el instante exacto se rechaza, E-14); días pasados siempre; nunca
--     días futuros. Convierte en F (vía recálculo) a quienes no tienen ingreso;
--     excluye días no lectivos y estudiantes sin asignación. Idempotente.
--   - api.relacion_diaria: por fecha y aula o grado; antes del cierre «sin
--     ingreso registrado», después F. Columnas de N-07. El docente solo hoy y
--     sus aulas, sin documento.
--   - api.cierres_pendientes: aulas lectivas sin cierre cuando ya terminó la
--     ventana de ingreso (RF-ASI-12). El aviso no cierra nada.
--   - app.aula_tiene_registros_entre ahora mira hechos y cierres (N-16): una
--     incorporación retroactiva abre un caso en revisión solo si los hay.
-- Reversión:  no aplica (funciones nuevas; la de N-16 se reemplaza).
-- =============================================================================

create or replace function app.aula_tiene_registros_entre(p_aula_id uuid, p_desde date, p_hasta date)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_aula_id is null or p_desde is null or p_hasta is null or p_desde > p_hasta then
    return false;
  end if;
  return exists (select 1 from app.hecho_asistencia h where h.aula_id = p_aula_id and h.fecha between p_desde and p_hasta)
      or exists (select 1 from app.cierre_diario c where c.aula_id = p_aula_id and c.fecha between p_desde and p_hasta
                    and c.deshecho_en is null);
end;
$$;

-- Aulas activas que abarca un alcance en una fecha.
create function app.aulas_del_alcance(p_alcance text, p_aula_id uuid, p_grado integer, p_fecha date)
returns setof app.aula
language sql
stable
set search_path = ''
as $$
  select x.* from app.aula x
  join app.anio_escolar a on a.id = x.anio_id
  where x.estado = 'ACTIVA'
    and p_fecha between a.inicio and a.fin
    and (p_alcance = 'SECUNDARIA'
         or (p_alcance = 'GRADO' and x.grado = p_grado)
         or (p_alcance = 'AULA' and x.id = p_aula_id))
  order by x.grado, x.seccion;
$$;

-- Evaluación de un aula para el cierre: estado y conteos (misma consulta para vista previa y cierre).
create function app.evaluar_cierre_aula(p_aula_id uuid, p_fecha date, p_instante timestamptz)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_hoy date := app.fecha_escolar(p_instante);
  v_hora time := app.hora_escolar(p_instante);
  v_dia record;
  v_h record;
  v_estado text;
  v_con_ingreso integer;
  v_sin_ingreso integer;
  v_cierre app.cierre_diario;
begin
  select * into v_dia from app.dia_escolar(p_aula_id, p_fecha);
  select * into v_cierre from app.cierre_diario where aula_id = p_aula_id and fecha = p_fecha and deshecho_en is null;
  select count(*) filter (where h.id is not null), count(*) filter (where h.id is null)
    into v_con_ingreso, v_sin_ingreso
    from app.asignacion_estudiante s
    left join app.hecho_asistencia h on h.estudiante_id = s.estudiante_id and h.fecha = p_fecha
         and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA')
   where s.aula_id = p_aula_id and s.vigencia @> p_fecha;

  if v_cierre.id is not null then
    v_estado := 'YA_CERRADA';
  elsif not v_dia.lectivo then
    v_estado := 'NO_LECTIVO';
  elsif p_fecha = v_hoy then
    select * into v_h from app.horario_efectivo(p_aula_id, p_fecha, p_instante);
    if v_h.origen = 'SIN_HORARIO' then
      v_estado := 'SIN_HORARIO';
    elsif v_hora <= v_h.entrada + make_interval(mins => v_h.tolerancia_minutos) then
      v_estado := 'ANTES_DE_HORA';
    else
      v_estado := 'LISTA';
    end if;
  else
    v_estado := 'LISTA';
  end if;

  return jsonb_build_object(
    'aula_id', p_aula_id,
    'aula', (select app.nombre_aula(grado, seccion) from app.aula where id = p_aula_id),
    'estado', v_estado,
    'con_ingreso', v_con_ingreso,
    'sin_ingreso', v_sin_ingreso,
    'cierre', case when v_cierre.id is null then null else jsonb_build_object(
      'id', v_cierre.id, 'hora_efectiva', v_cierre.hora_efectiva, 'faltas', v_cierre.faltas, 'presentes', v_cierre.presentes) end);
end;
$$;

create function app.validar_alcance_cierre(p_alcance text, p_aula_id uuid, p_grado integer, p_fecha date, p_instante timestamptz)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_alcance is null or p_alcance not in ('AULA', 'GRADO', 'SECUNDARIA') then
    perform app.lanzar('alcance_invalido', 'El alcance debe ser AULA, GRADO o SECUNDARIA.', 422);
  end if;
  if p_alcance = 'AULA' and p_aula_id is null then
    perform app.lanzar('aula_requerida', 'Indica el aula.', 422);
  end if;
  if p_alcance = 'GRADO' and (p_grado is null or not exists (select 1 from app.grado where numero = p_grado)) then
    perform app.lanzar('grado_invalido', 'El grado debe estar entre 1 y 5.', 422);
  end if;
  if p_fecha is null then
    perform app.lanzar('fecha_requerida', 'Indica la fecha.', 422);
  end if;
  if p_fecha > app.fecha_escolar(p_instante) then
    perform app.lanzar('fecha_futura', 'No se cierran días futuros.', 422);
  end if;
end;
$$;

create function api.cierre_diario_vista_previa(p_alcance text, p_fecha date, p_aula_id uuid default null, p_grado integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz := clock_timestamp();
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  perform app.validar_alcance_cierre(p_alcance, p_aula_id, p_grado, p_fecha, v_ahora);
  return jsonb_build_object(
    'fecha', p_fecha,
    'alcance', p_alcance,
    'aulas', coalesce((select jsonb_agg(app.evaluar_cierre_aula(x.id, p_fecha, v_ahora))
                         from app.aulas_del_alcance(p_alcance, p_aula_id, p_grado, p_fecha) x), '[]'::jsonb));
end;
$$;

create function api.cierre_diario_ejecutar(
  p_operation_id uuid,
  p_alcance text,
  p_fecha date,
  p_aula_id uuid default null,
  p_grado integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ahora timestamptz := clock_timestamp();
  v_contenido jsonb;
  v_previo jsonb;
  v_aula app.aula;
  v_eval jsonb;
  v_cierre_id uuid;
  v_est record;
  v_faltas integer;
  v_presentes integer;
  v_resultados jsonb := '[]'::jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  perform app.validar_alcance_cierre(p_alcance, p_aula_id, p_grado, p_fecha, v_ahora);
  v_contenido := jsonb_build_object('alcance', p_alcance, 'fecha', p_fecha, 'aula_id', p_aula_id, 'grado', p_grado);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'cierre_diario.ejecutar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  if p_alcance = 'AULA' then
    perform app.aula_o_error(p_aula_id);
  end if;

  for v_aula in select * from app.aulas_del_alcance(p_alcance, p_aula_id, p_grado, p_fecha) loop
    -- Serializa el cierre del aula frente a otro cierre simultáneo.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cierre|' || v_aula.id::text || '|' || p_fecha::text, 7));
    v_eval := app.evaluar_cierre_aula(v_aula.id, p_fecha, v_ahora);
    if v_eval ->> 'estado' <> 'LISTA' then
      v_resultados := v_resultados || v_eval;
      continue;
    end if;

    insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id, hora_efectiva)
    values (v_aula.id, p_fecha, 'MANUAL', v_actor.id, v_ahora)
    returning id into v_cierre_id;

    -- El cierre inserta F solo donde no hay estado; un ingreso simultáneo gana
    -- porque el recálculo bloquea por estudiante y fecha (E-13).
    v_faltas := 0; v_presentes := 0;
    for v_est in select s.estudiante_id from app.asignacion_estudiante s
                  where s.aula_id = v_aula.id and s.vigencia @> p_fecha loop
      if (app.recalcular_estado_diario(v_est.estudiante_id, p_fecha)).origen = 'CIERRE' then
        v_faltas := v_faltas + 1;
      else
        v_presentes := v_presentes + 1;
      end if;
    end loop;
    update app.cierre_diario set faltas = v_faltas, presentes = v_presentes where id = v_cierre_id;
    perform app.auditar('cierre_diario.ejecutar', 'cierre_diario', v_cierre_id::text, null,
      jsonb_build_object('aula_id', v_aula.id, 'fecha', p_fecha, 'faltas', v_faltas, 'presentes', v_presentes));
    v_resultados := v_resultados || (app.evaluar_cierre_aula(v_aula.id, p_fecha, v_ahora) || jsonb_build_object('estado', 'CERRADA'));
  end loop;

  v_previo := jsonb_build_object('fecha', p_fecha, 'alcance', p_alcance, 'aulas', v_resultados);
  perform app.idempotencia_registrar(p_operation_id, 'cierre_diario.ejecutar', v_contenido, v_previo);
  return v_previo;
end;
$$;

-- -----------------------------------------------------------------------------
-- Relación diaria (RF-ASI-11, N-07)
-- -----------------------------------------------------------------------------
create function api.relacion_diaria(p_fecha date, p_aula_id uuid default null, p_grado integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
               'ingreso', (select jsonb_build_object('hora', h.hora_observada, 'origen', h.origen, 'registrada_en', h.registrada_en)
                             from app.hecho_asistencia h where h.estudiante_id = e.id and h.fecha = p_fecha
                              and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA')),
               'salida', (select jsonb_build_object('hora', h.hora_observada, 'tipo', h.tipo, 'motivo', h.motivo)
                            from app.hecho_asistencia h where h.estudiante_id = e.id and h.fecha = p_fecha
                             and h.tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL')))
               order by x.grado, x.seccion, e.apellidos, e.nombres, e.numero)
        from app.aulas_del_alcance(v_alcance, p_aula_id, p_grado, p_fecha) x
        join app.asignacion_estudiante s on s.aula_id = x.id and s.vigencia @> p_fecha
        join app.estudiante e on e.id = s.estudiante_id
        left join app.estado_diario ed on ed.estudiante_id = e.id and ed.fecha = p_fecha
       where v_sensible or x.id in (select * from app.aulas_asignadas(v_actor.id, p_fecha))), '[]'::jsonb));
end;
$$;

-- Aulas lectivas sin cierre cuando ya pasó la ventana de ingreso (RF-ASI-12).
create function api.cierres_pendientes(p_fecha date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz := clock_timestamp();
  v_fecha date := coalesce(p_fecha, app.fecha_escolar(v_ahora));
  v_hora time := app.hora_escolar(v_ahora);
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  if v_fecha > app.fecha_escolar(v_ahora) then
    return jsonb_build_object('fecha', v_fecha, 'aulas', '[]'::jsonb);
  end if;
  return jsonb_build_object('fecha', v_fecha, 'aulas', coalesce((
    select jsonb_agg(jsonb_build_object('aula_id', x.id, 'aula', app.nombre_aula(x.grado, x.seccion),
                                        'sin_ingreso', (app.evaluar_cierre_aula(x.id, v_fecha, v_ahora) ->> 'sin_ingreso')::int)
                     order by x.grado, x.seccion)
      from app.aulas_del_alcance('SECUNDARIA', null, null, v_fecha) x
     where (select lectivo from app.dia_escolar(x.id, v_fecha))
       and not exists (select 1 from app.cierre_diario c where c.aula_id = x.id and c.fecha = v_fecha and c.deshecho_en is null)
       and (v_fecha < app.fecha_escolar(v_ahora)
            or v_hora >= coalesce((select limite_qr from app.horario_efectivo(x.id, v_fecha, v_ahora)), time '23:59'))),
    '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.aulas_del_alcance(text, uuid, integer, date) from public, anon, authenticated, service_role;
revoke all on function app.evaluar_cierre_aula(uuid, date, timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.validar_alcance_cierre(text, uuid, integer, date, timestamptz) from public, anon, authenticated, service_role;
revoke all on function api.cierre_diario_vista_previa(text, date, uuid, integer) from public, anon, authenticated, service_role;
revoke all on function api.cierre_diario_ejecutar(uuid, text, date, uuid, integer) from public, anon, authenticated, service_role;
revoke all on function api.relacion_diaria(date, uuid, integer) from public, anon, authenticated, service_role;
revoke all on function api.cierres_pendientes(date) from public, anon, authenticated, service_role;
grant execute on function api.cierre_diario_vista_previa(text, date, uuid, integer) to authenticated;
grant execute on function api.cierre_diario_ejecutar(uuid, text, date, uuid, integer) to authenticated;
grant execute on function api.relacion_diaria(date, uuid, integer) to authenticated;
grant execute on function api.cierres_pendientes(date) to authenticated;
