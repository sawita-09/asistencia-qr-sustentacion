-- =============================================================================
-- Tareas automáticas (E2, F10d): cierre diario y salida automáticos con pg_cron
-- Requisitos: RF-ASI-14, RF-SAL-07, RF-ORG-06, RF-ORG-09, RF-REP-08,
--             invariantes 4, 5, 6 · Base Maestra §7.7, §7.10, §9.6, N-72 a N-83
--             · ADR-09
-- Qué hace:
--   - app.ejecutar_tareas(instante, origen): revisa los últimos 7 días (N-75)
--     de las aulas del año activo y, para cada tarea activa cuya hora prevista
--     ya pasó (límite QR + minutos o fin de la salida + minutos del horario
--     efectivo, N-72, N-73), la ejecuta una sola vez por tarea + fecha + aula
--     y la registra en app.tarea_ejecucion. Un fallo se reintenta hasta tres
--     veces y avisa al administrador (N-81).
--   - Cierre automático: igual que el manual (F a quien no tiene evidencia),
--     modalidad AUTOMATICO. Se omite si el aula ya estaba cerrada, si un cierre
--     de ese día se deshizo a mano (N-82) o si el mes está cerrado.
--   - Salida automática: a quien estaba dentro a la hora prevista, salvo quien
--     tiene permanencia ese día (N-76). Si hay registros posteriores a la hora
--     prevista o movimientos con hora desconocida, abre un caso
--     SALIDA_AUTOMATICA_INCIERTA en vez de marcarla (N-77). Un bloqueo SALIDA
--     vigente del aula la omite (N-79). La salida automática no lleva hora
--     observada, solo la programada (invariantes 5 y 6).
--   - app.registrar_salida: una salida observada después de la automática la
--     confirma (CONFIRMACION_SALIDA ligada; se conservan ambas, N-78).
--   - Relación diaria: muestra la salida automática (sin hora observada).
--     Actividad: las salidas automáticas aparecen aparte (RF-REP-08).
--   - api.tareas_automaticas_ejecutar: «Ejecutar ahora», solo administrador.
--   - pg_cron: la revisión corre cada 5 minutos (N-74, N-83).
-- Reversión:  cron.unschedule('asistencia-qr-tareas-automaticas') detiene la
--             programación; las funciones reemplazadas conservan su firma.
-- =============================================================================

create extension if not exists pg_cron;

-- -----------------------------------------------------------------------------
-- Cierre automático de un aula y fecha
-- -----------------------------------------------------------------------------
create function app.cierre_automatico_aula(p_aula_id uuid, p_fecha date, p_prevista timestamptz)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_cierre_id uuid;
  v_est record;
  v_faltas integer := 0;
  v_presentes integer := 0;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cierre|' || p_aula_id::text || '|' || p_fecha::text, 7));
  if exists (select 1 from app.cierre_diario where aula_id = p_aula_id and fecha = p_fecha and deshecho_en is null) then
    return jsonb_build_object('omitida', 'El aula ya estaba cerrada.');
  end if;
  if exists (select 1 from app.cierre_diario where aula_id = p_aula_id and fecha = p_fecha and deshecho_en is not null) then
    return jsonb_build_object('omitida', 'Un cierre de ese día se deshizo a mano: no se vuelve a cerrar solo.');
  end if;
  if app.mes_cerrado(p_aula_id, p_fecha) then
    return jsonb_build_object('omitida', 'El mes está cerrado.');
  end if;
  perform app.periodo_abierto_o_error(p_aula_id, p_fecha);

  insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id, proceso, hora_prevista, hora_efectiva)
  values (p_aula_id, p_fecha, 'AUTOMATICO', auth.uid(), 'tareas_automaticas', p_prevista, clock_timestamp())
  returning id into v_cierre_id;
  for v_est in select s.estudiante_id from app.asignacion_estudiante s
                where s.aula_id = p_aula_id and s.vigencia @> p_fecha loop
    if (app.recalcular_estado_diario(v_est.estudiante_id, p_fecha)).resultado_base = 'FALTA' then
      v_faltas := v_faltas + 1;
    else
      v_presentes := v_presentes + 1;
    end if;
  end loop;
  update app.cierre_diario set faltas = v_faltas, presentes = v_presentes where id = v_cierre_id;
  perform app.auditar('cierre_diario.automatico', 'cierre_diario', v_cierre_id::text, null,
    jsonb_build_object('aula_id', p_aula_id, 'fecha', p_fecha, 'faltas', v_faltas, 'presentes', v_presentes));
  return jsonb_build_object('cierre_id', v_cierre_id, 'faltas', v_faltas, 'presentes', v_presentes);
end;
$$;

-- -----------------------------------------------------------------------------
-- Salida automática de un aula y fecha (N-76, N-77, N-79)
-- -----------------------------------------------------------------------------
create function app.salida_automatica_aula(
  p_aula_id uuid, p_fecha date, p_prevista timestamptz, p_hora_programada time,
  p_version_id uuid, p_excepcion_id uuid
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_bloqueo app.bloqueo;
  v_est record;
  v_estado text;
  v_incierto text;
  v_caso uuid;
  v_salidas integer := 0;
  v_permanencia integer := 0;
  v_inciertos integer := 0;
  v_no_dentro integer := 0;
begin
  if app.mes_cerrado(p_aula_id, p_fecha) then
    return jsonb_build_object('omitida', 'El mes está cerrado.');
  end if;
  v_bloqueo := coalesce(app.bloqueo_vigente(p_aula_id, 'SALIDA', 'QR', p_prevista),
                        app.bloqueo_vigente(p_aula_id, 'SALIDA', 'MANUAL', p_prevista));
  if v_bloqueo.id is not null then
    return jsonb_build_object('omitida', 'Bloqueo de salida vigente: ' || v_bloqueo.motivo);
  end if;

  for v_est in select s.id as asignacion_id, s.estudiante_id from app.asignacion_estudiante s
                where s.aula_id = p_aula_id and s.vigencia @> p_fecha
                order by s.estudiante_id loop
    perform app.bloquear_estudiante_fecha(v_est.estudiante_id, p_fecha);
    v_estado := app.permanencia(v_est.estudiante_id, p_fecha);
    if v_estado <> 'DENTRO' then
      v_no_dentro := v_no_dentro + 1;
      continue;
    end if;
    v_incierto := case
      when exists (select 1 from app.hecho_asistencia h
                    where h.estudiante_id = v_est.estudiante_id and h.fecha = p_fecha and h.anulado_en is null
                      and h.registrada_en > p_prevista)
        then 'Tiene registros hechos después de la hora prevista.'
      when exists (select 1 from app.hecho_asistencia h
                    where h.estudiante_id = v_est.estudiante_id and h.fecha = p_fecha and h.anulado_en is null
                      and h.tipo not in ('INGRESO', 'PRESENCIA_CONFIRMADA') and h.hora_observada is null)
        then 'Tiene movimientos con hora desconocida ese día.'
    end;
    if v_incierto is not null then
      insert into app.caso_revision (tipo, estudiante_id, aula_id, desde, hasta, referencias, creado_por)
      values ('SALIDA_AUTOMATICA_INCIERTA', v_est.estudiante_id, p_aula_id, p_fecha, p_fecha,
              jsonb_build_object('hora_prevista', p_prevista, 'motivo', v_incierto), (select actor_id from app.actor_actual()))
      returning id into v_caso;
      perform app.auditar('caso_revision.abrir', 'caso_revision', v_caso::text, null,
        jsonb_build_object('tipo', 'SALIDA_AUTOMATICA_INCIERTA', 'estudiante_id', v_est.estudiante_id, 'fecha', p_fecha,
                           'motivo', v_incierto));
      v_inciertos := v_inciertos + 1;
      continue;
    end if;
    if (app.permanencia_vigente(v_est.estudiante_id, p_fecha)).id is not null then
      v_permanencia := v_permanencia + 1;
      continue;
    end if;

    insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_programada, actor_id, operation_id,
      asignacion_id, aula_id, horario_version_id, horario_excepcion_id, relacionado_id)
    values (v_est.estudiante_id, p_fecha, 'SALIDA_AUTOMATICA', 'SISTEMA', p_hora_programada, auth.uid(), gen_random_uuid(),
      v_est.asignacion_id, p_aula_id, p_version_id, p_excepcion_id,
      (app.ingreso_vigente(v_est.estudiante_id, p_fecha)).id);
    v_salidas := v_salidas + 1;
  end loop;

  perform app.auditar('salida_automatica.aula', 'aula', p_aula_id::text, null,
    jsonb_build_object('fecha', p_fecha, 'hora_programada', p_hora_programada, 'salidas', v_salidas,
                       'con_permanencia', v_permanencia, 'inciertos', v_inciertos));
  return jsonb_build_object('salidas', v_salidas, 'con_permanencia', v_permanencia, 'inciertos', v_inciertos,
                            'no_estaban_dentro', v_no_dentro);
end;
$$;

-- -----------------------------------------------------------------------------
-- Revisión de todas las tareas (la llama pg_cron y «Ejecutar ahora»)
-- -----------------------------------------------------------------------------
create function app.ejecutar_tareas(p_instante timestamptz, p_origen text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_hoy date := app.fecha_escolar(p_instante);
  v_conf app.tarea_configuracion;
  v_fecha date;
  v_aula record;
  v_h record;
  v_hora time;
  v_prevista timestamptz;
  v_previa app.tarea_ejecucion;
  v_detalle jsonb;
  v_estado text;
  v_hechas integer := 0;
  v_omitidas integer := 0;
  v_fallos integer := 0;
begin
  for v_conf in select * from app.tarea_configuracion where activa order by tarea loop
    -- N-75: hoy y hasta 7 días atrás.
    for v_fecha in select g::date from generate_series(v_hoy - 7, v_hoy, interval '1 day') g loop
      for v_aula in select x.id
                      from app.aula x join app.anio_escolar a on a.id = x.anio_id
                     where a.estado = 'ACTIVO' and v_fecha between a.inicio and a.fin and x.estado = 'ACTIVA'
                       and exists (select 1 from app.asignacion_estudiante s where s.aula_id = x.id and s.vigencia @> v_fecha)
                     order by x.grado, x.seccion loop
        if not coalesce((select d.lectivo from app.dia_escolar(v_aula.id, v_fecha) d), false) then
          continue;
        end if;
        select * into v_h from app.horario_efectivo(v_aula.id, v_fecha,
          least(p_instante, app.instante_escolar(v_fecha, time '23:59:59')));
        if v_h.origen is null or v_h.origen = 'SIN_HORARIO' then
          continue;
        end if;
        v_hora := app.hora_mas_minutos(case v_conf.tarea when 'CIERRE_DIARIO' then v_h.limite_qr else v_h.fin_salida end,
                                       v_conf.minutos);
        v_prevista := app.instante_escolar(v_fecha, v_hora);
        if v_prevista > p_instante then
          continue;
        end if;

        perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
          'tarea|' || v_conf.tarea || '|' || v_fecha::text || '|' || v_aula.id::text, 7));
        select * into v_previa from app.tarea_ejecucion
         where tarea = v_conf.tarea and fecha = v_fecha and aula_id = v_aula.id;
        if found and (v_previa.estado <> 'FALLO' or v_previa.intentos >= 3) then
          continue;
        end if;

        begin
          v_detalle := case v_conf.tarea
            when 'CIERRE_DIARIO' then app.cierre_automatico_aula(v_aula.id, v_fecha, v_prevista)
            else app.salida_automatica_aula(v_aula.id, v_fecha, v_prevista, v_hora, v_h.version_id, v_h.excepcion_id) end;
          v_estado := case when v_detalle ? 'omitida' then 'OMITIDA' else 'HECHA' end;
          insert into app.tarea_ejecucion (tarea, fecha, aula_id, hora_prevista, estado, origen, detalle)
          values (v_conf.tarea, v_fecha, v_aula.id, v_prevista, v_estado, p_origen, v_detalle)
          on conflict (tarea, fecha, aula_id) do update
            set hora_efectiva = clock_timestamp(), intentos = app.tarea_ejecucion.intentos + 1,
                estado = excluded.estado, origen = excluded.origen, detalle = excluded.detalle, error = null;
          if v_estado = 'HECHA' then v_hechas := v_hechas + 1; else v_omitidas := v_omitidas + 1; end if;
        exception when others then
          -- Se deshace solo esta aula; se registra el fallo y se avisa (N-81).
          insert into app.tarea_ejecucion (tarea, fecha, aula_id, hora_prevista, estado, origen, error)
          values (v_conf.tarea, v_fecha, v_aula.id, v_prevista, 'FALLO', p_origen, sqlerrm)
          on conflict (tarea, fecha, aula_id) do update
            set hora_efectiva = clock_timestamp(), intentos = app.tarea_ejecucion.intentos + 1,
                estado = 'FALLO', origen = excluded.origen, detalle = '{}'::jsonb, error = excluded.error;
          insert into app.aviso_interno (destinatario_id, tipo, titulo, referencia, clave)
          select c.id, 'TAREA_FALLIDA',
                 'Falló ' || case v_conf.tarea when 'CIERRE_DIARIO' then 'el cierre automático' else 'la salida automática' end
                   || ' de ' || (select app.nombre_aula(x.grado, x.seccion) from app.aula x where x.id = v_aula.id)
                   || ' · ' || pg_catalog.to_char(v_fecha, 'DD/MM/YYYY'),
                 jsonb_build_object('tarea', v_conf.tarea, 'fecha', v_fecha, 'aula_id', v_aula.id),
                 'tarea_fallida|' || v_conf.tarea || '|' || v_fecha::text || '|' || v_aula.id::text
            from app.cuenta c
           where c.tipo = 'PERSONAL' and c.estado = 'ACTIVA' and 'ADMIN' = any (app.roles_vigentes(c.id))
          on conflict (destinatario_id, clave) do nothing;
          v_fallos := v_fallos + 1;
        end;
      end loop;
    end loop;
  end loop;
  return jsonb_build_object('instante', p_instante, 'hechas', v_hechas, 'omitidas', v_omitidas, 'fallos', v_fallos);
end;
$$;

-- Lo que ejecuta pg_cron: actor SISTEMA.
create function app.tareas_automaticas_cron()
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  perform app.iniciar_proceso_sistema('pg_cron:tareas_automaticas');
  return app.ejecutar_tareas(clock_timestamp(), 'PG_CRON');
end;
$$;

-- «Ejecutar ahora» (N-80): solo el administrador.
create function api.tareas_automaticas_ejecutar(p_operation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contenido jsonb := jsonb_build_object('comando', 'ejecutar_ahora');
  v_previo jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'tarea.ejecutar_ahora', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  v_resultado := app.ejecutar_tareas(clock_timestamp(), 'MANUAL');
  perform app.auditar('tarea.ejecutar_ahora', 'tarea_ejecucion', 'manual', null, v_resultado);
  perform app.idempotencia_registrar(p_operation_id, 'tarea.ejecutar_ahora', v_contenido, v_resultado);
  return v_resultado;
end;
$$;


-- -----------------------------------------------------------------------------
-- Funciones existentes que cambian (misma firma)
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
  v_permanencia app.autorizacion_movimiento;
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
  -- N-78: una salida observada después de la automática la confirma; se
  -- conservan ambos hechos y se guarda la hora real.
  if app.permanencia(p_estudiante_id, p_fecha) = 'SALIDA_AUTOMATICA_NO_CONFIRMADA' then
    v_ultimo := app.ultimo_hecho(p_estudiante_id, p_fecha);
    insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, motivo, actor_id, operation_id,
      credencial_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id, relacionado_id)
    values (p_estudiante_id, p_fecha, 'CONFIRMACION_SALIDA', p_origen,
      coalesce(p_hora, case when p_fecha = app.fecha_escolar(v_ahora) then app.hora_escolar(v_ahora) end),
      nullif(pg_catalog.btrim(coalesce(p_motivo, '')), ''), p_actor.id, p_operation_id,
      p_credencial_id, v_asig.id, v_asig.aula_id, v_h.version_id, v_h.excepcion_id, v_ultimo.id)
    returning id into v_hecho_id;
    perform app.auditar('asistencia.confirmar_salida_automatica', 'hecho_asistencia', v_hecho_id::text, null,
      app.resumen_hecho(v_hecho_id));
    v_resultado := app.resultado_asistencia('CONFIRMADO', p_estudiante_id, v_hecho_id, p_fecha);
    perform app.idempotencia_registrar(p_operation_id, p_comando, p_contenido, v_resultado);
    return v_resultado;
  end if;
  if app.permanencia(p_estudiante_id, p_fecha) = 'SALIDA_DEFINITIVA' then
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

  -- Hoy, sin hora indicada, el momento es la hora actual; en una fecha
  -- pasada sin hora no se sabe (contingencia: queda manual con motivo).
  v_momento := coalesce(p_hora, case when p_fecha = app.fecha_escolar(v_ahora) then app.hora_escolar(v_ahora) end);
  -- N-65: con una permanencia autorizada, desde salida_regular la salida es
  -- regular (QR o manual), sin motivo y ligada a la permanencia.
  v_permanencia := app.permanencia_vigente(p_estudiante_id, p_fecha);
  if v_permanencia.id is null or not coalesce(v_momento >= v_h.salida_regular, false) then
    v_permanencia := null;
  end if;

  -- Una habilitación vigente amplía la ventana de salida de hoy (RF-ORG-07).
  if v_permanencia.id is null and p_fecha = app.fecha_escolar(v_ahora)
     and not (p_hora is not null and p_hora >= v_h.salida_regular and p_hora < v_h.fin_salida) then
    v_habilitacion := app.habilitacion_vigente(v_asig.aula_id, 'SALIDA', p_origen, v_ahora);
  end if;
  if v_permanencia.id is not null
     or (p_hora is not null and p_hora >= v_h.salida_regular and p_hora < v_h.fin_salida)
     or v_habilitacion is not null then
    v_tipo := 'SALIDA_REGULAR';
    v_motivo := nullif(pg_catalog.btrim(coalesce(p_motivo, '')), '');
  else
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
    credencial_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id, relacionado_id, habilitacion_id,
    autorizacion_id)
  values (p_estudiante_id, p_fecha, v_tipo, p_origen, p_hora, v_motivo, p_actor.id, p_operation_id,
    p_credencial_id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id, v_ingreso.id, v_habilitacion, v_permanencia.id)
  returning id into v_hecho_id;

  perform app.auditar('asistencia.salida', 'hecho_asistencia', v_hecho_id::text, null, app.resumen_hecho(v_hecho_id), v_motivo);
  v_resultado := app.resultado_asistencia('CONFIRMADO', p_estudiante_id, v_hecho_id, p_fecha);
  perform app.idempotencia_registrar(p_operation_id, p_comando, p_contenido, v_resultado);
  return v_resultado;
end;
$$;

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
               'salida', case when u.tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL', 'SALIDA_ANTICIPADA', 'CONFIRMACION_SALIDA',
                                              'SALIDA_AUTOMATICA')
                              then jsonb_build_object('hora', u.hora_observada, 'tipo', u.tipo, 'motivo', u.motivo,
                                                      'hora_programada', u.hora_programada) end,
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
                            and d.hora_efectiva >= v_inicio and d.hora_efectiva < v_fin),
      'salidas', (select count(*) from app.hecho_asistencia h where h.tipo = 'SALIDA_AUTOMATICA'
                    and h.registrada_en >= v_inicio and h.registrada_en < v_fin)) end);
end;
$$;

-- Resumen del hecho: la hora programada de la salida automática.
create or replace function app.resumen_hecho(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', h.id, 'tipo', h.tipo, 'origen', h.origen, 'fecha', h.fecha,
    'hora_observada', h.hora_observada, 'registrada_en', h.registrada_en,
    'clasificacion', h.clasificacion, 'motivo_codigo', h.motivo_codigo, 'nota', h.nota, 'motivo', h.motivo,
    'aula_id', h.aula_id, 'aula', app.nombre_aula(x.grado, x.seccion),
    'relacionado_id', h.relacionado_id, 'minutos_retraso', h.minutos_retraso, 'hora_programada', h.hora_programada,
    'autorizacion', (select jsonb_build_object('id', m.id, 'tipo', m.tipo, 'motivo', m.motivo, 'autoriza', m.autoriza,
                                               'hora_prevista_retorno', m.hora_prevista_retorno)
                       from app.autorizacion_movimiento m where m.id = h.autorizacion_id))
  from app.hecho_asistencia h join app.aula x on x.id = h.aula_id where h.id = p_id;
$$;

-- -----------------------------------------------------------------------------
-- Programación (N-74): cada 5 minutos
-- -----------------------------------------------------------------------------
select cron.schedule('asistencia-qr-tareas-automaticas', '*/5 * * * *', 'select app.tareas_automaticas_cron()');

revoke all on function app.cierre_automatico_aula(uuid, date, timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.salida_automatica_aula(uuid, date, timestamptz, time, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function app.ejecutar_tareas(timestamptz, text) from public, anon, authenticated, service_role;
revoke all on function app.tareas_automaticas_cron() from public, anon, authenticated, service_role;
revoke all on function api.tareas_automaticas_ejecutar(uuid) from public, anon, authenticated, service_role;
grant execute on function api.tareas_automaticas_ejecutar(uuid) to authenticated;
