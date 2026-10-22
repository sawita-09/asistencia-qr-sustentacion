-- =============================================================================
-- Movimientos (E2, F10b): integración con la salida regular, la anulación,
-- las consultas y el cierre mensual
-- Requisitos: RF-ASI-07, RF-SAL-02, RF-SAL-03, RF-COR-04, invariantes 3, 10 ·
--             Base Maestra §7.4, §7.10, N-23, N-50, N-51, N-52, N-57, N-58
-- Qué hace:
--   - app.registrar_salida decide con la permanencia: una salida definitiva
--     previa es «duplicado» (QR) o se rechaza (manual); estando fuera con una
--     salida temporal se rechaza (N-51). Desde F10b, la salida manual anterior a
--     la ventana se rechaza con «use salida anticipada» (N-50); sin hora en una
--     fecha pasada sigue siendo manual con motivo (contingencia).
--   - api.asistencia_anular_ingreso anula todos los movimientos vigentes del día
--     (antes, solo los ligados directamente al ingreso), en la misma operación.
--   - app.dia_estudiante y api.relacion_diaria informan la permanencia (solo a
--     administrador y auxiliar, N-58); la «salida» de la relación es la salida
--     definitiva vigente (regular, manual o anticipada).
--   - app.evaluar_cierre_mensual cuenta como «sin salida» a quien no terminó el
--     día con una salida definitiva.
--   - api.actividad_resumen cuenta todas las salidas y, aparte, retornos y
--     reingresos.
--   - api.movimientos_fuera: estudiantes con una salida temporal sin retorno en
--     una fecha, con la hora prevista y el retraso calculado al consultar
--     (N-52, «Fuera ahora»).
-- Reversión:  las funciones conservan su firma; para volver atrás se reponen
--             las definiciones anteriores con otra migración.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Salida regular y manual (RF-ASI-07, N-50, N-51)
-- -----------------------------------------------------------------------------
create or replace function app.registrar_salida(
  p_operation_id uuid,
  p_actor app.cuenta,
  p_estudiante_id uuid,
  p_fecha date,
  p_origen text,
  p_credencial_id uuid,
  p_hora time,
  p_motivo text,
  p_comando text,
  p_contenido jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_ahora timestamptz := clock_timestamp();
  v_asig app.asignacion_estudiante;
  v_h app.horario_aplicado;
  v_ingreso app.hecho_asistencia;
  v_ultimo app.hecho_asistencia;
  v_tipo text;
  v_habilitacion uuid;
  v_mes_cerrado boolean := false;
  v_momento time;
  v_motivo text;
  v_hecho_id uuid;
  v_resultado jsonb;
begin
  perform app.bloquear_estudiante_fecha(p_estudiante_id, p_fecha);
  v_asig := app.asignacion_lectiva_o_error(p_estudiante_id, p_fecha);
  perform app.exigir_no_bloqueado(v_asig.aula_id, 'SALIDA', p_origen, v_ahora);
  if p_origen = 'MANUAL' then
    -- RF-MES-03: en un mes cerrado solo se admite la salida (no altera el
    -- ingreso, la clasificación ni el reporte), y con motivo.
    v_mes_cerrado := app.mes_cerrado(v_asig.aula_id, p_fecha);
    if v_mes_cerrado then
      perform app.anio_abierto_o_error(v_asig.aula_id, p_fecha);
    else
      perform app.periodo_abierto_o_error(v_asig.aula_id, p_fecha);
    end if;
  end if;
  v_h := app.horario_o_error(v_asig.aula_id, p_fecha, v_ahora);
  if app.permanencia(p_estudiante_id, p_fecha) in ('SALIDA_DEFINITIVA', 'SALIDA_AUTOMATICA_NO_CONFIRMADA') then
    if p_origen = 'QR' then
      v_ultimo := app.ultimo_hecho(p_estudiante_id, p_fecha);
      v_resultado := app.resultado_asistencia('DUPLICADO', p_estudiante_id, v_ultimo.id, p_fecha);
      perform app.idempotencia_registrar(p_operation_id, p_comando, p_contenido, v_resultado);
      return v_resultado;
    end if;
    perform app.lanzar('salida_ya_registrada', 'El estudiante ya tiene una salida registrada ese día.', 409);
  end if;
  -- Sin ingreso, o fuera con una salida temporal (N-51): se rechaza.
  perform app.exigir_dentro(p_estudiante_id, p_fecha);
  v_ingreso := app.ingreso_vigente(p_estudiante_id, p_fecha);

  -- Una habilitación vigente amplía la ventana de salida de hoy (RF-ORG-07).
  if p_fecha = app.fecha_escolar(v_ahora)
     and not (p_hora is not null and p_hora >= v_h.salida_regular and p_hora < v_h.fin_salida) then
    v_habilitacion := app.habilitacion_vigente(v_asig.aula_id, 'SALIDA', p_origen, v_ahora);
  end if;
  if (p_hora is not null and p_hora >= v_h.salida_regular and p_hora < v_h.fin_salida)
     or v_habilitacion is not null then
    v_tipo := 'SALIDA_REGULAR';
    v_motivo := nullif(pg_catalog.btrim(coalesce(p_motivo, '')), '');
  else
    -- Hoy, sin hora indicada, el momento es la hora actual; en una fecha
    -- pasada sin hora no se sabe (contingencia: queda manual con motivo).
    v_momento := coalesce(p_hora, case when p_fecha = app.fecha_escolar(v_ahora) then app.hora_escolar(v_ahora) end);
    if v_momento < v_h.salida_regular then
      perform app.lanzar('antes_de_salida',
        'Todavía no es hora de salida (' || to_char(v_h.salida_regular, 'HH24:MI')
        || '): registra una salida anticipada o temporal en Movimientos.', 409);
    end if;
    if p_origen = 'QR' then
      perform app.lanzar('despues_de_salida',
        'La ventana de salida terminó a las ' || to_char(v_h.fin_salida, 'HH24:MI')
        || '. Regístrala de forma manual con motivo.', 409);
    end if;
    v_tipo := 'SALIDA_MANUAL';
    v_motivo := app.exigir_motivo(p_motivo);
  end if;
  if v_mes_cerrado then
    v_motivo := app.exigir_motivo(p_motivo);
  end if;

  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, motivo, actor_id, operation_id,
    credencial_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id, relacionado_id, habilitacion_id)
  values (p_estudiante_id, p_fecha, v_tipo, p_origen, p_hora, v_motivo, p_actor.id, p_operation_id,
    p_credencial_id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id, v_ingreso.id, v_habilitacion)
  returning id into v_hecho_id;

  perform app.auditar('asistencia.salida', 'hecho_asistencia', v_hecho_id::text, null, app.resumen_hecho(v_hecho_id), v_motivo);
  v_resultado := app.resultado_asistencia('CONFIRMADO', p_estudiante_id, v_hecho_id, p_fecha);
  perform app.idempotencia_registrar(p_operation_id, p_comando, p_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Anular un ingreso: también todos los movimientos vigentes del día (N-57)
-- -----------------------------------------------------------------------------
create or replace function api.asistencia_anular_ingreso(p_operation_id uuid, p_hecho_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_hecho app.hecho_asistencia;
  v_dep record;
  v_anulados jsonb := '[]'::jsonb;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('hecho_id', p_hecho_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asistencia.anular_ingreso', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v_hecho from app.hecho_asistencia where id = p_hecho_id;
  if not found or v_hecho.tipo not in ('INGRESO', 'PRESENCIA_CONFIRMADA') then
    perform app.lanzar('ingreso_no_encontrado', 'El ingreso no existe.', 404);
  end if;
  perform app.bloquear_estudiante_fecha(v_hecho.estudiante_id, v_hecho.fecha);
  select * into v_hecho from app.hecho_asistencia where id = p_hecho_id for update;
  if v_hecho.anulado_en is not null then
    perform app.lanzar('ingreso_anulado', 'Ese ingreso ya estaba anulado.', 409);
  end if;
  perform app.periodo_abierto_o_error(v_hecho.aula_id, v_hecho.fecha);

  v_antes := app.resumen_estado(v_hecho.estudiante_id, v_hecho.fecha);
  -- Primero los movimientos del día (salidas, retornos, reingresos), del más
  -- reciente al más antiguo, en la misma transacción (RF-COR-04).
  for v_dep in select h.id from app.hecho_asistencia h
                where h.estudiante_id = v_hecho.estudiante_id and h.fecha = v_hecho.fecha
                  and h.id <> v_hecho.id and h.anulado_en is null
                  and h.tipo not in ('INGRESO', 'PRESENCIA_CONFIRMADA')
                order by h.registrada_en desc, h.id desc loop
    update app.hecho_asistencia
       set anulado_en = clock_timestamp(), anulado_por = v_actor.id, motivo_anulacion = v_motivo
     where id = v_dep.id;
    v_anulados := v_anulados || app.resumen_hecho(v_dep.id);
    perform app.auditar('asistencia.anular_hecho', 'hecho_asistencia', v_dep.id::text, null,
      app.resumen_hecho(v_dep.id), v_motivo);
  end loop;
  update app.hecho_asistencia
     set anulado_en = clock_timestamp(), anulado_por = v_actor.id, motivo_anulacion = v_motivo
   where id = v_hecho.id;
  v_anulados := app.resumen_hecho(v_hecho.id) || jsonb_build_object('dependientes', v_anulados);

  perform app.recalcular_estado_diario(v_hecho.estudiante_id, v_hecho.fecha);
  perform app.auditar('asistencia.anular_ingreso', 'hecho_asistencia', v_hecho.id::text, v_antes,
    app.resumen_estado(v_hecho.estudiante_id, v_hecho.fecha), v_motivo);
  v_resultado := app.dia_estudiante(v_hecho.estudiante_id, v_hecho.fecha) || jsonb_build_object('anulado', v_anulados);
  perform app.idempotencia_registrar(p_operation_id, 'asistencia.anular_ingreso', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Día del estudiante: con la permanencia (solo administrador y auxiliar lo leen)
-- -----------------------------------------------------------------------------
create or replace function app.dia_estudiante(p_estudiante_id uuid, p_fecha date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with asig as (select * from app.asignacion_en_fecha(p_estudiante_id, p_fecha))
  select jsonb_build_object(
    'fecha', p_fecha,
    'estudiante', app.resumen_estudiante(p_estudiante_id, true, p_fecha),
    'lectivo', coalesce((select d.lectivo from asig, app.dia_escolar(asig.aula_id, p_fecha) d), false),
    'con_asignacion', exists (select 1 from asig where id is not null),
    'cerrado', exists (select 1 from asig join app.cierre_diario c on c.aula_id = asig.aula_id
                        and c.fecha = p_fecha and c.deshecho_en is null),
    'estado', app.resumen_estado(p_estudiante_id, p_fecha),
    'permanencia', app.permanencia(p_estudiante_id, p_fecha),
    'hechos', coalesce((select jsonb_agg(app.resumen_hecho(h.id) || jsonb_build_object(
                                 'anulado_en', h.anulado_en, 'motivo_anulacion', h.motivo_anulacion,
                                 'relacionado_id', h.relacionado_id)
                               order by h.registrada_en)
                          from app.hecho_asistencia h where h.estudiante_id = p_estudiante_id and h.fecha = p_fecha), '[]'::jsonb),
    'regularizaciones', coalesce((select jsonb_agg(jsonb_build_object(
                                     'id', r.id, 'clasificacion', r.clasificacion, 'motivo', r.motivo,
                                     'fundamento', r.fundamento, 'creada_en', r.creada_en,
                                     'actor', app.nombre_cuenta(r.actor_id))
                                   order by r.creada_en)
                                  from app.regularizacion r where r.estudiante_id = p_estudiante_id and r.fecha = p_fecha), '[]'::jsonb),
    'justificaciones', coalesce((select jsonb_agg(app.resumen_justificacion(f.justificacion_id) order by f.justificacion_id)
                                 from app.justificacion_fecha f where f.estudiante_id = p_estudiante_id and f.fecha = p_fecha), '[]'::jsonb));
$$;

-- -----------------------------------------------------------------------------
-- Relación diaria: salida definitiva vigente y permanencia (N-58)
-- -----------------------------------------------------------------------------
create or replace function api.relacion_diaria(p_fecha date, p_aula_id uuid default null, p_grado integer default null)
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
                              and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') and h.anulado_en is null),
               'salida', case when u.tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL', 'SALIDA_ANTICIPADA', 'CONFIRMACION_SALIDA')
                              then jsonb_build_object('hora', u.hora_observada, 'tipo', u.tipo, 'motivo', u.motivo) end,
               'permanencia', case when v_sensible then app.permanencia(e.id, p_fecha) end)
               order by x.grado, x.seccion, e.apellidos, e.nombres, e.numero)
        from app.aulas_del_alcance(v_alcance, p_aula_id, p_grado, p_fecha) x
        join app.asignacion_estudiante s on s.aula_id = x.id and s.vigencia @> p_fecha
        join app.estudiante e on e.id = s.estudiante_id
        left join app.estado_diario ed on ed.estudiante_id = e.id and ed.fecha = p_fecha
        left join lateral app.ultimo_hecho(e.id, p_fecha) u on true
       where v_sensible or x.id in (select * from app.aulas_asignadas(v_actor.id, p_fecha))), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Cierre mensual: «sin salida» = no terminó el día con una salida definitiva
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
     and app.permanencia(h.estudiante_id, h.fecha) <> 'SALIDA_DEFINITIVA';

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

-- -----------------------------------------------------------------------------
-- Actividad: todas las salidas y, aparte, retornos y reingresos
-- -----------------------------------------------------------------------------
create or replace function api.actividad_resumen(p_desde date, p_hasta date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_todos boolean;
  v_inicio timestamptz;
  v_fin timestamptz;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  v_todos := app.roles_vigentes(v_actor.id) && array['ADMIN'];
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 400 then
    perform app.lanzar('rango_invalido', 'Indica un rango de fechas válido (hasta un año).', 422);
  end if;
  v_inicio := (p_desde::timestamp) at time zone (select zona_horaria from app.institucion);
  v_fin := ((p_hasta + 1)::timestamp) at time zone (select zona_horaria from app.institucion);

  return jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta,
    'personas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'cuenta_id', c.id, 'nombre', c.nombres || ' ' || c.apellidos,
               'ingresos_qr', (select count(*) from app.hecho_asistencia h where h.actor_id = c.id and h.origen = 'QR'
                                 and h.tipo = 'INGRESO' and h.registrada_en >= v_inicio and h.registrada_en < v_fin),
               'ingresos_manuales', (select count(*) from app.hecho_asistencia h where h.actor_id = c.id and h.origen = 'MANUAL'
                                       and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA')
                                       and h.registrada_en >= v_inicio and h.registrada_en < v_fin),
               'salidas', (select count(*) from app.hecho_asistencia h where h.actor_id = c.id
                             and h.tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL', 'SALIDA_ANTICIPADA', 'SALIDA_TEMPORAL')
                             and h.registrada_en >= v_inicio and h.registrada_en < v_fin),
               'retornos', (select count(*) from app.hecho_asistencia h where h.actor_id = c.id
                              and h.tipo in ('RETORNO', 'REINGRESO')
                              and h.registrada_en >= v_inicio and h.registrada_en < v_fin),
               'correcciones', (select count(*) from app.regularizacion r where r.actor_id = c.id
                                  and r.creada_en >= v_inicio and r.creada_en < v_fin)
                             + (select count(*) from app.justificacion j where j.creada_por = c.id
                                  and j.creada_en >= v_inicio and j.creada_en < v_fin)
                             + (select count(*) from app.hecho_asistencia h where h.anulado_por = c.id
                                  and h.anulado_en >= v_inicio and h.anulado_en < v_fin),
               'cierres_diarios', (select count(*) from app.cierre_diario d where d.responsable_id = c.id
                                     and d.hora_efectiva >= v_inicio and d.hora_efectiva < v_fin),
               'cierres_mensuales', (select count(*) from app.cierre_mensual m where m.cerrado_por = c.id
                                       and m.cerrado_en >= v_inicio and m.cerrado_en < v_fin))
             order by c.apellidos, c.nombres)
        from app.cuenta c
       where c.tipo = 'PERSONAL' and (v_todos or c.id = v_actor.id)
         and (app.roles_vigentes(c.id) && array['ADMIN', 'AUXILIAR'] or c.id = v_actor.id)), '[]'::jsonb),
    -- Los procesos automáticos (E2) aparecen aparte, no como una persona.
    'automaticos', case when v_todos then jsonb_build_object(
      'cierres_diarios', (select count(*) from app.cierre_diario d where d.modalidad = 'AUTOMATICO'
                            and d.hora_efectiva >= v_inicio and d.hora_efectiva < v_fin)) end);
end;
$$;

-- -----------------------------------------------------------------------------
-- «Fuera ahora»: salidas temporales sin retorno (RF-SAL-03, N-52)
-- -----------------------------------------------------------------------------
create function api.movimientos_fuera(p_fecha date default null, p_aula_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz := clock_timestamp();
  v_hoy date := app.fecha_escolar(v_ahora);
  v_hora time := app.hora_escolar(v_ahora);
  v_fecha date := coalesce(p_fecha, v_hoy);
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  if v_fecha > v_hoy then
    perform app.lanzar('fecha_futura', 'No se consultan fechas futuras.', 422);
  end if;
  return jsonb_build_object(
    'fecha', v_fecha,
    'generado_en', v_ahora,
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'estudiante_id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres,
               'aula_id', x.id, 'aula', app.nombre_aula(x.grado, x.seccion),
               'salida', app.resumen_hecho(h.id),
               'hora_prevista_retorno', m.hora_prevista_retorno,
               -- Hoy: minutos de retraso hasta ahora (0 si aún no vence). Otro día: sin retorno.
               'minutos_retraso', case when v_fecha = v_hoy
                                       then greatest(0, floor(extract(epoch from (v_hora - m.hora_prevista_retorno)) / 60))::integer end)
             order by (v_fecha = v_hoy and v_hora > m.hora_prevista_retorno) desc, m.hora_prevista_retorno,
                      e.apellidos, e.nombres)
        from app.hecho_asistencia h
        join app.autorizacion_movimiento m on m.id = h.autorizacion_id
        join app.estudiante e on e.id = h.estudiante_id
        join app.aula x on x.id = h.aula_id
       where h.fecha = v_fecha and h.tipo = 'SALIDA_TEMPORAL' and h.anulado_en is null
         and (p_aula_id is null or h.aula_id = p_aula_id)
         and (app.ultimo_hecho(h.estudiante_id, h.fecha)).id = h.id), '[]'::jsonb));
end;
$$;

revoke all on function api.movimientos_fuera(date, uuid) from public, anon, authenticated, service_role;
grant execute on function api.movimientos_fuera(date, uuid) to authenticated;
