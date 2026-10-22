-- =============================================================================
-- Movimientos (E2, F10b): comandos
-- Requisitos: RF-SAL-01 a RF-SAL-05, invariantes 4, 5, 6, 10, 11 · Base
--             Maestra §5, §7.4, §7.10, N-47 a N-57 · ADR-03, ADR-06, ADR-07
-- Qué hace (todo manual, N-47; administrador y auxiliar, §5):
--   - Salida anticipada y salida temporal: motivo y persona que autoriza
--     (N-48); la temporal, con hora prevista de retorno. Solo antes de
--     salida_regular (N-49) y con el estudiante «dentro». Respetan el bloqueo
--     SALIDA.
--   - Retorno: se liga a la salida temporal pendiente y guarda los minutos de
--     retraso respecto de la hora prevista (N-52). Respeta el bloqueo RETORNO.
--   - Conversión en definitiva: una salida temporal sin retorno, o una salida
--     manual de C1 anterior a la ventana (N-50), pasa a anticipada con un hecho
--     nuevo ligado; el original se conserva (RF-SAL-04).
--   - Reingreso excepcional después de una salida definitiva (N-54): no crea
--     un segundo ingreso; respeta el bloqueo RETORNO y la suspensión (N-53).
--   - Anulación del último movimiento vigente del día, con motivo (N-57).
--   - Hora: la del servidor hoy, o una hora real anterior; en días pasados es
--     obligatoria (N-55, invariante 5). Mes cerrado: se admite con motivo si
--     el año está abierto (N-56). Ningún comando toca el estado diario
--     (RF-SAL-03: nunca cambia la tardanza; ADR-06).
-- Reversión:  no aplica (funciones nuevas).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Validaciones comunes
-- -----------------------------------------------------------------------------
create function app.exigir_autoriza(p_autoriza text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_autoriza text := pg_catalog.btrim(coalesce(p_autoriza, ''));
begin
  if pg_catalog.char_length(v_autoriza) < 3 or pg_catalog.char_length(v_autoriza) > 150
     or v_autoriza ~ '[[:cntrl:]]' then
    perform app.lanzar('autoriza_requerido', 'Indica quién autoriza el movimiento (entre 3 y 150 caracteres).', 422);
  end if;
  return v_autoriza;
end;
$$;

create function app.nota_movimiento(p_nota text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_nota text := nullif(pg_catalog.btrim(coalesce(p_nota, '')), '');
begin
  if v_nota is not null and (char_length(v_nota) > 300 or v_nota ~ '[[:cntrl:]]') then
    perform app.lanzar('nota_invalida', 'La nota admite hasta 300 caracteres.', 422);
  end if;
  return v_nota;
end;
$$;

-- Fecha del movimiento: hoy por defecto; nunca futura.
create function app.fecha_movimiento(p_fecha date, p_ahora timestamptz)
returns date
language plpgsql
set search_path = ''
as $$
begin
  if p_fecha > app.fecha_escolar(p_ahora) then
    perform app.lanzar('fecha_futura', 'No se registra asistencia de fechas futuras.', 422);
  end if;
  return coalesce(p_fecha, app.fecha_escolar(p_ahora));
end;
$$;

-- Hora del movimiento (N-55): hoy, la del servidor o una real anterior; en un
-- día pasado no se usa la hora actual (invariante 5: nunca se inventa).
create function app.hora_movimiento(p_fecha date, p_hora time, p_ahora timestamptz)
returns time
language plpgsql
set search_path = ''
as $$
begin
  if p_fecha = app.fecha_escolar(p_ahora) then
    if p_hora > app.hora_escolar(p_ahora) then
      perform app.lanzar('hora_futura', 'La hora indicada todavía no llega.', 422);
    end if;
    return coalesce(p_hora, app.hora_escolar(p_ahora));
  end if;
  if p_hora is null then
    perform app.lanzar('hora_requerida', 'Indica la hora real del movimiento: en una fecha pasada no se usa la hora actual.', 422);
  end if;
  return p_hora;
end;
$$;

-- Bloqueo por estudiante y fecha, asignación, bloqueo administrativo y
-- periodo. En un mes cerrado se admite con motivo si el año está abierto (N-56).
create function app.preparar_movimiento(
  p_estudiante_id uuid, p_fecha date, p_operacion text, p_ahora timestamptz, p_motivo text
)
returns app.asignacion_estudiante
language plpgsql
set search_path = ''
as $$
declare
  v_asig app.asignacion_estudiante;
begin
  perform app.bloquear_estudiante_fecha(p_estudiante_id, p_fecha);
  v_asig := app.asignacion_lectiva_o_error(p_estudiante_id, p_fecha);
  perform app.exigir_no_bloqueado(v_asig.aula_id, p_operacion, 'MANUAL', p_ahora);
  if app.mes_cerrado(v_asig.aula_id, p_fecha) then
    perform app.anio_abierto_o_error(v_asig.aula_id, p_fecha);
    perform app.exigir_motivo(p_motivo);
  else
    perform app.periodo_abierto_o_error(v_asig.aula_id, p_fecha);
  end if;
  return v_asig;
end;
$$;

-- Una salida exige que el estudiante esté «dentro» (§7.10).
create function app.exigir_dentro(p_estudiante_id uuid, p_fecha date)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_permanencia text := app.permanencia(p_estudiante_id, p_fecha);
begin
  if v_permanencia = 'SIN_INGRESO' then
    perform app.lanzar('sin_ingreso', 'El estudiante no tiene ingreso registrado ese día: no se puede registrar su salida.', 409);
  elsif v_permanencia = 'FUERA_TEMPORAL' then
    perform app.lanzar('fuera_temporal',
      'El estudiante está fuera con una salida temporal: registra primero su retorno o conviértela en definitiva.', 409);
  elsif v_permanencia <> 'DENTRO' then
    perform app.lanzar('salida_ya_registrada', 'El estudiante ya tiene una salida registrada ese día.', 409);
  end if;
end;
$$;

-- La hora no puede ser anterior al último hecho del día con hora conocida.
create function app.exigir_hora_posterior(p_ultimo app.hecho_asistencia, p_hora time)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_ultimo.hora_observada is not null and p_hora < p_ultimo.hora_observada then
    perform app.lanzar('hora_incoherente',
      'La hora indicada es anterior al último registro del estudiante ese día ('
      || to_char(p_ultimo.hora_observada, 'HH24:MI') || ').', 422);
  end if;
end;
$$;

create function app.registrar_autorizacion(
  p_tipo text, p_fecha date, p_motivo text, p_autoriza text, p_hora_prevista time, p_actor uuid, p_estudiante_id uuid
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into app.autorizacion_movimiento (tipo, fecha, motivo, autoriza, hora_prevista_retorno, registrada_por)
  values (p_tipo, p_fecha, p_motivo, p_autoriza, p_hora_prevista, p_actor)
  returning id into v_id;
  insert into app.autorizacion_movimiento_estudiante (autorizacion_id, estudiante_id) values (v_id, p_estudiante_id);
  return v_id;
end;
$$;

create function app.resultado_movimiento(p_estudiante_id uuid, p_hecho_id uuid, p_fecha date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.resultado_asistencia('CONFIRMADO', p_estudiante_id, p_hecho_id, p_fecha)
         || jsonb_build_object('permanencia', app.permanencia(p_estudiante_id, p_fecha));
$$;

-- -----------------------------------------------------------------------------
-- Salida anticipada y salida temporal (RF-SAL-01, RF-SAL-02)
-- -----------------------------------------------------------------------------
create function app.registrar_salida_autorizada(
  p_operation_id uuid, p_actor app.cuenta, p_estudiante_id uuid, p_fecha date, p_tipo text,
  p_motivo text, p_autoriza text, p_hora_prevista time, p_hora time, p_ahora timestamptz,
  p_comando text, p_contenido jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_asig app.asignacion_estudiante;
  v_h app.horario_aplicado;
  v_hora time;
  v_autorizacion uuid;
  v_hecho_id uuid;
  v_resultado jsonb;
begin
  v_asig := app.preparar_movimiento(p_estudiante_id, p_fecha, 'SALIDA', p_ahora, p_motivo);
  v_hora := app.hora_movimiento(p_fecha, p_hora, p_ahora);
  perform app.exigir_dentro(p_estudiante_id, p_fecha);
  perform app.exigir_hora_posterior(app.ultimo_hecho(p_estudiante_id, p_fecha), v_hora);
  v_h := app.horario_o_error(v_asig.aula_id, p_fecha, p_ahora);
  if v_hora >= v_h.salida_regular then
    perform app.lanzar('use_salida_regular',
      'Ya es hora de salida (' || to_char(v_h.salida_regular, 'HH24:MI') || '): registra una salida regular.', 409);
  end if;
  if p_tipo = 'SALIDA_TEMPORAL' and p_hora_prevista <= v_hora then
    perform app.lanzar('hora_prevista_invalida', 'La hora prevista de retorno debe ser posterior a la salida.', 422);
  end if;

  v_autorizacion := app.registrar_autorizacion(p_tipo, p_fecha, p_motivo, p_autoriza, p_hora_prevista,
    p_actor.id, p_estudiante_id);
  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, motivo, actor_id, operation_id,
    asignacion_id, aula_id, horario_version_id, horario_excepcion_id, relacionado_id, autorizacion_id)
  values (p_estudiante_id, p_fecha, p_tipo, 'MANUAL', v_hora, p_motivo, p_actor.id, p_operation_id,
    v_asig.id, v_asig.aula_id, v_h.version_id, v_h.excepcion_id,
    (app.ingreso_vigente(p_estudiante_id, p_fecha)).id, v_autorizacion)
  returning id into v_hecho_id;

  perform app.auditar(p_comando, 'hecho_asistencia', v_hecho_id::text,
    null, app.resumen_hecho(v_hecho_id), p_motivo);
  v_resultado := app.resultado_movimiento(p_estudiante_id, v_hecho_id, p_fecha);
  perform app.idempotencia_registrar(p_operation_id, p_comando, p_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.movimiento_salida_anticipada(
  p_operation_id uuid, p_estudiante_id uuid, p_fecha date, p_motivo text, p_autoriza text,
  p_hora_observada time default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ahora timestamptz := clock_timestamp();
  v_fecha date;
  v_motivo text;
  v_autoriza text;
  v_contenido jsonb;
  v_previo jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_autoriza := app.exigir_autoriza(p_autoriza);
  v_fecha := app.fecha_movimiento(p_fecha, v_ahora);
  perform app.estudiante_o_error(p_estudiante_id);
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'fecha', v_fecha, 'motivo', v_motivo,
    'autoriza', v_autoriza, 'hora_observada', p_hora_observada);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'movimiento.salida_anticipada', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  return app.registrar_salida_autorizada(p_operation_id, v_actor, p_estudiante_id, v_fecha, 'SALIDA_ANTICIPADA',
    v_motivo, v_autoriza, null, p_hora_observada, v_ahora, 'movimiento.salida_anticipada', v_contenido);
end;
$$;

create function api.movimiento_salida_temporal(
  p_operation_id uuid, p_estudiante_id uuid, p_fecha date, p_motivo text, p_autoriza text,
  p_hora_prevista_retorno time, p_hora_observada time default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ahora timestamptz := clock_timestamp();
  v_fecha date;
  v_motivo text;
  v_autoriza text;
  v_contenido jsonb;
  v_previo jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_autoriza := app.exigir_autoriza(p_autoriza);
  if p_hora_prevista_retorno is null then
    perform app.lanzar('hora_prevista_requerida', 'Indica la hora prevista de retorno.', 422);
  end if;
  v_fecha := app.fecha_movimiento(p_fecha, v_ahora);
  perform app.estudiante_o_error(p_estudiante_id);
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'fecha', v_fecha, 'motivo', v_motivo,
    'autoriza', v_autoriza, 'hora_prevista_retorno', p_hora_prevista_retorno, 'hora_observada', p_hora_observada);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'movimiento.salida_temporal', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  return app.registrar_salida_autorizada(p_operation_id, v_actor, p_estudiante_id, v_fecha, 'SALIDA_TEMPORAL',
    v_motivo, v_autoriza, p_hora_prevista_retorno, p_hora_observada, v_ahora, 'movimiento.salida_temporal', v_contenido);
end;
$$;

-- -----------------------------------------------------------------------------
-- Retorno (RF-SAL-03)
-- -----------------------------------------------------------------------------
create function api.movimiento_retorno(
  p_operation_id uuid, p_estudiante_id uuid, p_fecha date, p_hora_observada time default null, p_nota text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ahora timestamptz := clock_timestamp();
  v_fecha date;
  v_nota text;
  v_contenido jsonb;
  v_previo jsonb;
  v_asig app.asignacion_estudiante;
  v_hora time;
  v_salida app.hecho_asistencia;
  v_prevista time;
  v_retraso integer;
  v_hecho_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_nota := app.nota_movimiento(p_nota);
  v_fecha := app.fecha_movimiento(p_fecha, v_ahora);
  perform app.estudiante_o_error(p_estudiante_id);
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'fecha', v_fecha,
    'hora_observada', p_hora_observada, 'nota', v_nota);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'movimiento.retorno', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_asig := app.preparar_movimiento(p_estudiante_id, v_fecha, 'RETORNO', v_ahora, v_nota);
  v_hora := app.hora_movimiento(v_fecha, p_hora_observada, v_ahora);
  v_salida := app.ultimo_hecho(p_estudiante_id, v_fecha);
  if v_salida.tipo is distinct from 'SALIDA_TEMPORAL' then
    if v_salida.tipo = 'RETORNO' then
      perform app.lanzar('retorno_ya_registrado', 'El retorno ya está registrado'
        || coalesce(' a las ' || to_char(v_salida.hora_observada, 'HH24:MI'), '') || '.', 409);
    end if;
    perform app.lanzar('sin_salida_temporal', 'El estudiante no tiene una salida temporal pendiente de retorno ese día.', 409);
  end if;
  perform app.exigir_hora_posterior(v_salida, v_hora);
  select hora_prevista_retorno into v_prevista from app.autorizacion_movimiento where id = v_salida.autorizacion_id;
  v_retraso := greatest(0, floor(extract(epoch from (v_hora - v_prevista)) / 60))::integer;

  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, nota, actor_id, operation_id,
    asignacion_id, aula_id, horario_version_id, horario_excepcion_id, relacionado_id, minutos_retraso)
  values (p_estudiante_id, v_fecha, 'RETORNO', 'MANUAL', v_hora, v_nota, v_actor.id, p_operation_id,
    v_asig.id, v_asig.aula_id, v_salida.horario_version_id, v_salida.horario_excepcion_id, v_salida.id, v_retraso)
  returning id into v_hecho_id;

  perform app.auditar('movimiento.retorno', 'hecho_asistencia', v_hecho_id::text, null, app.resumen_hecho(v_hecho_id), v_nota);
  v_resultado := app.resultado_movimiento(p_estudiante_id, v_hecho_id, v_fecha);
  perform app.idempotencia_registrar(p_operation_id, 'movimiento.retorno', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Conversión en definitiva (RF-SAL-04, N-50)
-- -----------------------------------------------------------------------------
create function api.movimiento_convertir_definitiva(
  p_operation_id uuid, p_hecho_id uuid, p_motivo text, p_autoriza text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ahora timestamptz := clock_timestamp();
  v_motivo text;
  v_autoriza text;
  v_contenido jsonb;
  v_previo jsonb;
  v_salida app.hecho_asistencia;
  v_h app.horario_aplicado;
  v_autorizacion uuid;
  v_hecho_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_autoriza := app.exigir_autoriza(p_autoriza);
  v_contenido := jsonb_build_object('hecho_id', p_hecho_id, 'motivo', v_motivo, 'autoriza', v_autoriza);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'movimiento.convertir_definitiva', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v_salida from app.hecho_asistencia where id = p_hecho_id;
  if not found or v_salida.tipo not in ('SALIDA_TEMPORAL', 'SALIDA_MANUAL') then
    perform app.lanzar('salida_no_encontrada', 'La salida temporal o manual no existe.', 404);
  end if;
  perform app.preparar_movimiento(v_salida.estudiante_id, v_salida.fecha, 'SALIDA', v_ahora, v_motivo);
  select * into v_salida from app.hecho_asistencia where id = p_hecho_id;
  if v_salida.anulado_en is not null then
    perform app.lanzar('salida_anulada', 'Esa salida está anulada.', 409);
  end if;
  if (app.ultimo_hecho(v_salida.estudiante_id, v_salida.fecha)).id <> v_salida.id then
    perform app.lanzar('salida_no_convertible',
      'Solo se convierte la última salida del día y si el estudiante no volvió a ingresar.', 409);
  end if;
  if v_salida.tipo = 'SALIDA_MANUAL' then
    -- N-50: solo la salida manual anterior a la ventana de salida (o sin hora conocida).
    v_h := app.horario_o_error(v_salida.aula_id, v_salida.fecha, v_salida.registrada_en);
    if v_salida.hora_observada >= v_h.salida_regular then
      perform app.lanzar('salida_no_convertible', 'Esa salida fue en horario de salida: no es una salida anticipada.', 409);
    end if;
  end if;

  v_autorizacion := app.registrar_autorizacion('CONVERSION_DEFINITIVA', v_salida.fecha, v_motivo, v_autoriza, null,
    v_actor.id, v_salida.estudiante_id);
  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, motivo, actor_id, operation_id,
    asignacion_id, aula_id, horario_version_id, horario_excepcion_id, relacionado_id, autorizacion_id)
  values (v_salida.estudiante_id, v_salida.fecha, 'SALIDA_ANTICIPADA', 'MANUAL', v_salida.hora_observada, v_motivo,
    v_actor.id, p_operation_id, v_salida.asignacion_id, v_salida.aula_id, v_salida.horario_version_id,
    v_salida.horario_excepcion_id, v_salida.id, v_autorizacion)
  returning id into v_hecho_id;

  perform app.auditar('movimiento.convertir_definitiva', 'hecho_asistencia', v_hecho_id::text,
    app.resumen_hecho(v_salida.id), app.resumen_hecho(v_hecho_id), v_motivo);
  v_resultado := app.resultado_movimiento(v_salida.estudiante_id, v_hecho_id, v_salida.fecha);
  perform app.idempotencia_registrar(p_operation_id, 'movimiento.convertir_definitiva', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Reingreso excepcional (RF-SAL-05, N-53, N-54)
-- -----------------------------------------------------------------------------
create function api.movimiento_reingreso(
  p_operation_id uuid, p_estudiante_id uuid, p_fecha date, p_motivo text, p_autoriza text,
  p_hora_observada time default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ahora timestamptz := clock_timestamp();
  v_fecha date;
  v_motivo text;
  v_autoriza text;
  v_contenido jsonb;
  v_previo jsonb;
  v_asig app.asignacion_estudiante;
  v_hora time;
  v_salida app.hecho_asistencia;
  v_autorizacion uuid;
  v_hecho_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_autoriza := app.exigir_autoriza(p_autoriza);
  v_fecha := app.fecha_movimiento(p_fecha, v_ahora);
  perform app.estudiante_o_error(p_estudiante_id);
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'fecha', v_fecha, 'motivo', v_motivo,
    'autoriza', v_autoriza, 'hora_observada', p_hora_observada);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'movimiento.reingreso', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_asig := app.preparar_movimiento(p_estudiante_id, v_fecha, 'RETORNO', v_ahora, v_motivo);
  if app.suspension_aplicable(p_estudiante_id, v_fecha) is not null then
    perform app.lanzar('suspension_activa', 'Estudiante con suspensión activa: el reingreso no la levanta.', 409);
  end if;
  v_hora := app.hora_movimiento(v_fecha, p_hora_observada, v_ahora);
  if app.permanencia(p_estudiante_id, v_fecha) <> 'SALIDA_DEFINITIVA' then
    perform app.lanzar('sin_salida_definitiva',
      'El estudiante no tiene una salida definitiva ese día: el reingreso solo procede después de una.', 409);
  end if;
  v_salida := app.ultimo_hecho(p_estudiante_id, v_fecha);
  perform app.exigir_hora_posterior(v_salida, v_hora);

  v_autorizacion := app.registrar_autorizacion('REINGRESO', v_fecha, v_motivo, v_autoriza, null, v_actor.id, p_estudiante_id);
  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, motivo, actor_id, operation_id,
    asignacion_id, aula_id, horario_version_id, horario_excepcion_id, relacionado_id, autorizacion_id)
  values (p_estudiante_id, v_fecha, 'REINGRESO', 'MANUAL', v_hora, v_motivo, v_actor.id, p_operation_id,
    v_asig.id, v_asig.aula_id, v_salida.horario_version_id, v_salida.horario_excepcion_id, v_salida.id, v_autorizacion)
  returning id into v_hecho_id;

  perform app.auditar('movimiento.reingreso', 'hecho_asistencia', v_hecho_id::text, null, app.resumen_hecho(v_hecho_id), v_motivo);
  v_resultado := app.resultado_movimiento(p_estudiante_id, v_hecho_id, v_fecha);
  perform app.idempotencia_registrar(p_operation_id, 'movimiento.reingreso', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Anular el último movimiento del día (N-57)
-- -----------------------------------------------------------------------------
create function api.movimiento_anular(p_operation_id uuid, p_hecho_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_hecho app.hecho_asistencia;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('hecho_id', p_hecho_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'movimiento.anular', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v_hecho from app.hecho_asistencia where id = p_hecho_id;
  if not found or v_hecho.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') then
    perform app.lanzar('movimiento_no_encontrado', 'El movimiento no existe.', 404);
  end if;
  perform app.bloquear_estudiante_fecha(v_hecho.estudiante_id, v_hecho.fecha);
  select * into v_hecho from app.hecho_asistencia where id = p_hecho_id for update;
  if v_hecho.anulado_en is not null then
    perform app.lanzar('movimiento_anulado', 'Ese movimiento ya estaba anulado.', 409);
  end if;
  if app.mes_cerrado(v_hecho.aula_id, v_hecho.fecha) then
    perform app.anio_abierto_o_error(v_hecho.aula_id, v_hecho.fecha);
  else
    perform app.periodo_abierto_o_error(v_hecho.aula_id, v_hecho.fecha);
  end if;
  if (app.ultimo_hecho(v_hecho.estudiante_id, v_hecho.fecha)).id <> v_hecho.id then
    perform app.lanzar('no_es_ultimo', 'Solo se anula el último movimiento del día: anula primero los posteriores.', 409);
  end if;

  v_antes := app.resumen_hecho(v_hecho.id) || jsonb_build_object('permanencia', app.permanencia(v_hecho.estudiante_id, v_hecho.fecha));
  update app.hecho_asistencia
     set anulado_en = clock_timestamp(), anulado_por = v_actor.id, motivo_anulacion = v_motivo
   where id = v_hecho.id;
  perform app.auditar('movimiento.anular', 'hecho_asistencia', v_hecho.id::text, v_antes,
    jsonb_build_object('permanencia', app.permanencia(v_hecho.estudiante_id, v_hecho.fecha)), v_motivo);
  v_resultado := app.dia_estudiante(v_hecho.estudiante_id, v_hecho.fecha)
    || jsonb_build_object('anulado', app.resumen_hecho(v_hecho.id),
                          'permanencia', app.permanencia(v_hecho.estudiante_id, v_hecho.fecha));
  perform app.idempotencia_registrar(p_operation_id, 'movimiento.anular', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.exigir_autoriza(text) from public, anon, authenticated, service_role;
revoke all on function app.nota_movimiento(text) from public, anon, authenticated, service_role;
revoke all on function app.fecha_movimiento(date, timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.hora_movimiento(date, time, timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.preparar_movimiento(uuid, date, text, timestamptz, text) from public, anon, authenticated, service_role;
revoke all on function app.exigir_dentro(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.exigir_hora_posterior(app.hecho_asistencia, time) from public, anon, authenticated, service_role;
revoke all on function app.registrar_autorizacion(text, date, text, text, time, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function app.resultado_movimiento(uuid, uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.registrar_salida_autorizada(uuid, app.cuenta, uuid, date, text, text, text, time, time, timestamptz, text, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function api.movimiento_salida_anticipada(uuid, uuid, date, text, text, time) from public, anon, authenticated, service_role;
revoke all on function api.movimiento_salida_temporal(uuid, uuid, date, text, text, time, time) from public, anon, authenticated, service_role;
revoke all on function api.movimiento_retorno(uuid, uuid, date, time, text) from public, anon, authenticated, service_role;
revoke all on function api.movimiento_convertir_definitiva(uuid, uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function api.movimiento_reingreso(uuid, uuid, date, text, text, time) from public, anon, authenticated, service_role;
revoke all on function api.movimiento_anular(uuid, uuid, text) from public, anon, authenticated, service_role;

grant execute on function api.movimiento_salida_anticipada(uuid, uuid, date, text, text, time) to authenticated;
grant execute on function api.movimiento_salida_temporal(uuid, uuid, date, text, text, time, time) to authenticated;
grant execute on function api.movimiento_retorno(uuid, uuid, date, time, text) to authenticated;
grant execute on function api.movimiento_convertir_definitiva(uuid, uuid, text, text) to authenticated;
grant execute on function api.movimiento_reingreso(uuid, uuid, date, text, text, time) to authenticated;
grant execute on function api.movimiento_anular(uuid, uuid, text) to authenticated;
