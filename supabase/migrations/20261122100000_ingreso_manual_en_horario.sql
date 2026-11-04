-- =============================================================================
-- Ingreso manual dentro del horario del día
-- Requisitos: RF-ASI-04 (precisado), RF-ORG-07, RF-ASI-15 · Base Maestra N-202
--             (tercera revisión de la usuaria, W1)
-- Qué hace:   el ingreso manual de HOY solo se acepta mientras la hora de Lima esté
--             en [apertura, fin_salida) del horario efectivo del aula ese día, o con
--             una habilitación vigente de ingreso con medio MANUAL o AMBOS, que queda
--             en el hecho. Los días anteriores siguen abiertos (contingencia). La
--             salida manual no cambia. Motivo: que no se registren ingresos de
--             madrugada (los avisos a la familia saldrían a las 06:00).
-- Reversión:  volver a crear api.asistencia_ingreso_manual desde 20261026100200 y
--             borrar app.ingreso_manual_en_horario_o_error.
-- =============================================================================

-- Devuelve la habilitación aplicada (o null si no hizo falta). No es STABLE: lanza errores.
create function app.ingreso_manual_en_horario_o_error(
  p_aula_id uuid,
  p_fecha date,
  p_h app.horario_aplicado,
  p_instante timestamptz
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_hora time := app.hora_escolar(p_instante);
  v_habilitacion uuid;
begin
  if p_fecha < app.fecha_escolar(p_instante) or (v_hora >= p_h.apertura and v_hora < p_h.fin_salida) then
    return null;
  end if;
  v_habilitacion := app.habilitacion_vigente(p_aula_id, 'INGRESO', 'MANUAL', p_instante);
  if v_habilitacion is null then
    perform app.lanzar('fuera_de_horario',
      'El ingreso manual de hoy se registra entre las ' || to_char(p_h.apertura, 'HH24:MI')
      || ' y las ' || to_char(p_h.fin_salida, 'HH24:MI')
      || ' (horario del aula). Fuera de esa franja hace falta una habilitación; lo de días anteriores se carga como contingencia.',
      409);
  end if;
  return v_habilitacion;
end;
$$;

create or replace function api.asistencia_ingreso_manual(
  p_operation_id uuid,
  p_estudiante_id uuid,
  p_fecha date,
  p_clasificacion text,
  p_hora_observada time default null,
  p_motivo_codigo text default null,
  p_nota text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ahora timestamptz := clock_timestamp();
  v_fecha date := coalesce(p_fecha, app.fecha_escolar(v_ahora));
  v_asig app.asignacion_estudiante;
  v_h app.horario_aplicado;
  v_habilitacion uuid;
  v_nota text := nullif(pg_catalog.btrim(coalesce(p_nota, '')), '');
  v_contenido jsonb;
  v_previo jsonb;
  v_reemplaza_ausente boolean;
  v_rechazo jsonb;
  v_hecho_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  if p_clasificacion is null or p_clasificacion not in ('PUNTUAL', 'TARDANZA') then
    perform app.lanzar('clasificacion_requerida', 'Elige la clasificación del ingreso: puntual o tardanza.', 422);
  end if;
  if p_motivo_codigo is not null and not exists (select 1 from app.motivo_registro_manual where codigo = p_motivo_codigo) then
    perform app.lanzar('motivo_invalido', 'El motivo indicado no existe en el catálogo.', 422);
  end if;
  if v_nota is not null and (char_length(v_nota) > 300 or v_nota ~ '[[:cntrl:]]') then
    perform app.lanzar('nota_invalida', 'La nota admite hasta 300 caracteres.', 422);
  end if;
  if v_fecha > app.fecha_escolar(v_ahora) then
    perform app.lanzar('fecha_futura', 'No se registra asistencia de fechas futuras.', 422);
  end if;
  perform app.estudiante_o_error(p_estudiante_id);

  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'fecha', v_fecha, 'clasificacion', p_clasificacion,
    'hora_observada', p_hora_observada, 'motivo_codigo', p_motivo_codigo, 'nota', v_nota);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asistencia.ingreso_manual', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform app.bloquear_estudiante_fecha(p_estudiante_id, v_fecha);
  if (app.ingreso_vigente(p_estudiante_id, v_fecha)).id is not null
     or app.presencia_regularizada(p_estudiante_id, v_fecha) then
    perform app.lanzar('ingreso_ya_registrado', 'El estudiante ya tiene un ingreso registrado ese día.', 409);
  end if;
  v_rechazo := app.rechazo_por_suspension(p_operation_id, 'asistencia.ingreso_manual', v_contenido, p_estudiante_id, v_fecha);
  if v_rechazo is not null then
    return v_rechazo;
  end if;
  v_asig := app.asignacion_lectiva_o_error(p_estudiante_id, v_fecha);
  perform app.exigir_no_bloqueado(v_asig.aula_id, 'INGRESO', 'MANUAL', v_ahora);
  perform app.periodo_abierto_o_error(v_asig.aula_id, v_fecha);
  v_h := app.horario_o_error(v_asig.aula_id, v_fecha, v_ahora);
  -- N-202: el de hoy, solo dentro de la franja del día o con una habilitación.
  v_habilitacion := app.ingreso_manual_en_horario_o_error(v_asig.aula_id, v_fecha, v_h, v_ahora);
  v_reemplaza_ausente := (app.regularizacion_vigente(p_estudiante_id, v_fecha)).id is not null;

  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, clasificacion, motivo_codigo, nota,
    actor_id, operation_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id, habilitacion_id)
  values (p_estudiante_id, v_fecha, 'INGRESO', 'MANUAL', p_hora_observada, p_clasificacion, p_motivo_codigo, v_nota,
    v_actor.id, p_operation_id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id, v_habilitacion)
  returning id into v_hecho_id;

  perform app.recalcular_estado_diario(p_estudiante_id, v_fecha);
  perform app.auditar('asistencia.ingreso_manual', 'hecho_asistencia', v_hecho_id::text, null, app.resumen_hecho(v_hecho_id));
  v_resultado := app.resultado_asistencia('CONFIRMADO', p_estudiante_id, v_hecho_id, v_fecha);
  if v_reemplaza_ausente then
    v_resultado := v_resultado || jsonb_build_object('advertencia', 'REEMPLAZA_AUSENTE_MANUAL');
  end if;
  perform app.idempotencia_registrar(p_operation_id, 'asistencia.ingreso_manual', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

revoke all on function app.ingreso_manual_en_horario_o_error(uuid, date, app.horario_aplicado, timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function api.asistencia_ingreso_manual(uuid, uuid, date, text, time, text, text)
  from public, anon, authenticated, service_role;
grant execute on function api.asistencia_ingreso_manual(uuid, uuid, date, text, time, text, text) to authenticated;
