-- =============================================================================
-- Escáner sin conexión: lecturas de la cola con la hora del dispositivo
-- Requisitos: RF-OFF-01, RF-ASI-03, RF-ASI-07 · Base Maestra N-194 a N-197, ADR-15
-- Qué hace:
--   · `hecho_asistencia.diferido` y `hora_dispositivo` (solo lecturas QR de la cola).
--   · `app.momento_lectura`: acepta la hora del dispositivo si es creíble (mismo día escolar,
--     no más de 2 minutos en el futuro); si no, rechaza con `hora_no_creible` (422).
--   · `api.asistencia_ingreso_qr` y `api.asistencia_salida_qr` con `p_hora_dispositivo` al
--     final (por defecto null: sin cambios para las llamadas en línea). La ventana, la
--     clasificación, el horario y la habilitación se evalúan cuando se leyó; el bloqueo, las
--     suspensiones, los duplicados y la asignación, en el servidor al sincronizar. El ingreso
--     rechaza además una hora anterior a la apertura.
--   · `app.registrar_salida` recibe la hora del dispositivo; la relación diaria y el resumen del
--     hecho (escáner, Corregir asistencia, auditoría) informan `diferido`.
-- Reversión:  recrear las dos RPC con su firma anterior (20261026100200 y 20261025100000),
--             `app.registrar_salida` de 20261104100000, `api.relacion_diaria` y `app.resumen_hecho`
--             vigentes antes de esta migración; los hechos diferidos conservan su hora observada.
-- =============================================================================

-- 1. Estructura ---------------------------------------------------------------
alter table app.hecho_asistencia
  add column diferido boolean not null default false,
  add column hora_dispositivo timestamptz,
  add constraint hecho_diferido_coherente check (
    (not diferido and hora_dispositivo is null)
    or (diferido and hora_dispositivo is not null and origen = 'QR'));
comment on column app.hecho_asistencia.diferido is
  'Lectura del escáner registrada sin conexión (N-196): la ventana y la clasificación se evaluaron con hora_dispositivo; registrada_en es la hora del servidor.';

-- 2. Hora de la lectura ------------------------------------------------------------
create function app.lanzar_hora_no_creible()
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform app.lanzar('hora_no_creible',
    'La hora del equipo no es creíble para esta lectura (otro día, en el futuro o antes de la apertura). Regístrala en Registro manual.',
    422);
end;
$$;

-- Momento en que se leyó el carnet: el del dispositivo si es creíble; si no hay, el del servidor.
create function app.momento_lectura(p_hora_dispositivo timestamptz, p_ahora timestamptz)
returns timestamptz
language plpgsql
set search_path = ''
as $$
begin
  if p_hora_dispositivo is null then
    return p_ahora;
  end if;
  if p_hora_dispositivo > p_ahora + interval '2 minutes'
     or app.fecha_escolar(p_hora_dispositivo) <> app.fecha_escolar(p_ahora) then
    perform app.lanzar_hora_no_creible();
  end if;
  return least(p_hora_dispositivo, p_ahora);
end;
$$;

-- 3. Resumen del hecho (misma firma) ----------------------------------------------------
CREATE OR REPLACE FUNCTION app.resumen_hecho(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'id', h.id, 'tipo', h.tipo, 'origen', h.origen, 'fecha', h.fecha,
    'hora_observada', h.hora_observada, 'registrada_en', h.registrada_en,
    'clasificacion', h.clasificacion, 'motivo_codigo', h.motivo_codigo, 'nota', h.nota, 'motivo', h.motivo,
    'aula_id', h.aula_id, 'aula', app.nombre_aula(x.grado, x.seccion),
    'relacionado_id', h.relacionado_id, 'minutos_retraso', h.minutos_retraso, 'hora_programada', h.hora_programada,
    'diferido', h.diferido, 'hora_dispositivo', h.hora_dispositivo,
    'autorizacion', (select jsonb_build_object('id', m.id, 'tipo', m.tipo, 'motivo', m.motivo, 'autoriza', m.autoriza,
                                               'hora_prevista_retorno', m.hora_prevista_retorno)
                       from app.autorizacion_movimiento m where m.id = h.autorizacion_id))
  from app.hecho_asistencia h join app.aula x on x.id = h.aula_id where h.id = p_id;
$function$;

-- 4. Ingreso por QR (firma nueva: el parámetro va al final con valor por defecto) ----------
drop function api.asistencia_ingreso_qr(uuid, text);
create function api.asistencia_ingreso_qr(p_operation_id uuid, p_token text, p_hora_dispositivo timestamptz default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor app.cuenta;
  v_cred app.credencial;
  v_ahora timestamptz := clock_timestamp();
  v_fecha date := app.fecha_escolar(v_ahora);
  v_momento timestamptz;
  v_hora time;
  v_asig app.asignacion_estudiante;
  v_h app.horario_aplicado;
  v_contenido jsonb;
  v_previo jsonb;
  v_existente app.hecho_asistencia;
  v_reemplaza_ausente boolean;
  v_rechazo jsonb;
  v_habilitacion uuid;
  v_hecho_id uuid;
  v_clasificacion text;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_cred := app.credencial_por_token(p_token);

  v_contenido := jsonb_build_object('credencial_id', v_cred.id, 'operacion', 'ingreso_qr');
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asistencia.ingreso_qr', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  -- N-196: la hora del dispositivo (solo lecturas de la cola) se usa si es creíble. No forma
  -- parte del contenido de la operación: un reintento con otra hora, o sin ella (un primer
  -- intento en línea que quedó sin respuesta), devuelve el resultado ya registrado.
  v_momento := app.momento_lectura(p_hora_dispositivo, v_ahora);
  v_hora := app.hora_escolar(v_momento);

  perform app.bloquear_estudiante_fecha(v_cred.estudiante_id, v_fecha);
  v_existente := app.ingreso_vigente(v_cred.estudiante_id, v_fecha);
  if v_existente.id is not null or app.presencia_regularizada(v_cred.estudiante_id, v_fecha) then
    -- Escaneo repetido (misma o distinta laptop) o presencia ya fijada a mano:
    -- se informa y no cambia nada (RF-QR-05, §7.5).
    v_resultado := app.resultado_asistencia(
      case when v_existente.origen = 'QR' then 'DUPLICADO' else 'YA_REGISTRADO_MANUALMENTE' end,
      v_cred.estudiante_id, v_existente.id, v_fecha);
    perform app.idempotencia_registrar(p_operation_id, 'asistencia.ingreso_qr', v_contenido, v_resultado);
    return v_resultado;
  end if;

  v_rechazo := app.rechazo_por_suspension(p_operation_id, 'asistencia.ingreso_qr', v_contenido, v_cred.estudiante_id, v_fecha);
  if v_rechazo is not null then
    return v_rechazo;
  end if;
  v_asig := app.asignacion_lectiva_o_error(v_cred.estudiante_id, v_fecha);
  perform app.exigir_no_bloqueado(v_asig.aula_id, 'INGRESO', 'QR', v_ahora);
  v_h := app.horario_o_error(v_asig.aula_id, v_fecha, v_momento);
  if p_hora_dispositivo is not null and v_hora < v_h.apertura then
    perform app.lanzar_hora_no_creible();
  end if;
  if v_hora < v_h.apertura or v_hora >= v_h.limite_qr then
    -- Fuera de la ventana solo con una habilitación excepcional vigente (RF-ORG-07).
    v_habilitacion := app.habilitacion_vigente(v_asig.aula_id, 'INGRESO', 'QR', v_momento);
  end if;
  if (v_hora < v_h.apertura or v_hora >= v_h.limite_qr) and v_habilitacion is null then
    perform app.lanzar('fuera_de_ventana',
      'El ingreso por QR solo se registra entre las ' || to_char(v_h.apertura, 'HH24:MI')
      || ' y las ' || to_char(v_h.limite_qr, 'HH24:MI') || '. Usa el registro manual.', 409);
  end if;
  v_clasificacion := case
    when v_hora <= v_h.entrada + make_interval(mins => v_h.tolerancia_minutos) then 'PUNTUAL'
    else 'TARDANZA' end;
  v_reemplaza_ausente := (app.regularizacion_vigente(v_cred.estudiante_id, v_fecha)).id is not null;

  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, clasificacion, actor_id,
    operation_id, credencial_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id, habilitacion_id,
    diferido, hora_dispositivo)
  values (v_cred.estudiante_id, v_fecha, 'INGRESO', 'QR', v_hora, v_clasificacion, v_actor.id,
    p_operation_id, v_cred.id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id, v_habilitacion,
    p_hora_dispositivo is not null, p_hora_dispositivo)
  returning id into v_hecho_id;

  perform app.recalcular_estado_diario(v_cred.estudiante_id, v_fecha);
  perform app.auditar('asistencia.ingreso', 'hecho_asistencia', v_hecho_id::text, null, app.resumen_hecho(v_hecho_id));
  v_resultado := app.resultado_asistencia('CONFIRMADO', v_cred.estudiante_id, v_hecho_id, v_fecha);
  if v_reemplaza_ausente then
    v_resultado := v_resultado || jsonb_build_object('advertencia', 'REEMPLAZA_AUSENTE_MANUAL');
  end if;
  perform app.idempotencia_registrar(p_operation_id, 'asistencia.ingreso_qr', v_contenido, v_resultado);
  return v_resultado;
end;
$function$;

-- 5. Salida por QR ---------------------------------------------------------------------------
drop function app.registrar_salida(uuid, app.cuenta, uuid, date, text, uuid, time, text, text, jsonb);
create function app.registrar_salida(p_operation_id uuid, p_actor app.cuenta, p_estudiante_id uuid, p_fecha date, p_origen text, p_credencial_id uuid, p_hora time without time zone, p_motivo text, p_comando text, p_contenido jsonb, p_hora_dispositivo timestamptz default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_ahora timestamptz := clock_timestamp();
  -- N-196: el horario y la habilitación se evalúan cuando se leyó; el bloqueo, ahora.
  v_instante timestamptz := coalesce(p_hora_dispositivo, v_ahora);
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
  v_h := app.horario_o_error(v_asig.aula_id, p_fecha, v_instante);
  -- N-78: una salida observada después de la automática la confirma; se
  -- conservan ambos hechos y se guarda la hora real.
  if app.permanencia(p_estudiante_id, p_fecha) = 'SALIDA_AUTOMATICA_NO_CONFIRMADA' then
    v_ultimo := app.ultimo_hecho(p_estudiante_id, p_fecha);
    insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, motivo, actor_id, operation_id,
      credencial_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id, relacionado_id,
      diferido, hora_dispositivo)
    values (p_estudiante_id, p_fecha, 'CONFIRMACION_SALIDA', p_origen,
      coalesce(p_hora, case when p_fecha = app.fecha_escolar(v_ahora) then app.hora_escolar(v_ahora) end),
      nullif(pg_catalog.btrim(coalesce(p_motivo, '')), ''), p_actor.id, p_operation_id,
      p_credencial_id, v_asig.id, v_asig.aula_id, v_h.version_id, v_h.excepcion_id, v_ultimo.id,
      p_hora_dispositivo is not null, p_hora_dispositivo)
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
    v_habilitacion := app.habilitacion_vigente(v_asig.aula_id, 'SALIDA', p_origen, v_instante);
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
    autorizacion_id, diferido, hora_dispositivo)
  values (p_estudiante_id, p_fecha, v_tipo, p_origen, p_hora, v_motivo, p_actor.id, p_operation_id,
    p_credencial_id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id, v_ingreso.id, v_habilitacion, v_permanencia.id,
    p_hora_dispositivo is not null, p_hora_dispositivo)
  returning id into v_hecho_id;

  perform app.auditar('asistencia.salida', 'hecho_asistencia', v_hecho_id::text, null, app.resumen_hecho(v_hecho_id), v_motivo);
  v_resultado := app.resultado_asistencia('CONFIRMADO', p_estudiante_id, v_hecho_id, p_fecha);
  perform app.idempotencia_registrar(p_operation_id, p_comando, p_contenido, v_resultado);
  return v_resultado;
end;
$function$;

drop function api.asistencia_salida_qr(uuid, text);
create function api.asistencia_salida_qr(p_operation_id uuid, p_token text, p_hora_dispositivo timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_cred app.credencial;
  v_ahora timestamptz := clock_timestamp();
  v_momento timestamptz;
  v_contenido jsonb;
  v_previo jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_cred := app.credencial_por_token(p_token);
  v_contenido := jsonb_build_object('credencial_id', v_cred.id, 'operacion', 'salida_qr');
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asistencia.salida_qr', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  -- N-196: como en el ingreso, la hora del dispositivo no define la operación.
  v_momento := app.momento_lectura(p_hora_dispositivo, v_ahora);
  return app.registrar_salida(p_operation_id, v_actor, v_cred.estudiante_id, app.fecha_escolar(v_ahora), 'QR',
    v_cred.id, app.hora_escolar(v_momento), null, 'asistencia.salida_qr', v_contenido, p_hora_dispositivo);
end;
$$;

-- 6. Relación diaria (misma firma) ------------------------------------------------------------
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
               'salida', case when u.tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL', 'SALIDA_ANTICIPADA', 'CONFIRMACION_SALIDA',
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

-- 7. Privilegios --------------------------------------------------------------------------------
revoke all on function app.lanzar_hora_no_creible() from public, anon, authenticated, service_role;
revoke all on function app.momento_lectura(timestamptz, timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.registrar_salida(uuid, app.cuenta, uuid, date, text, uuid, time, text, text, jsonb, timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function api.asistencia_ingreso_qr(uuid, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function api.asistencia_salida_qr(uuid, text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function api.asistencia_ingreso_qr(uuid, text, timestamptz) to authenticated;
grant execute on function api.asistencia_salida_qr(uuid, text, timestamptz) to authenticated;
