-- =============================================================================
-- Salida manual: la hora no puede ser futura ni anterior al ingreso
-- Requisitos: RF-ASI (salida manual) · Base §7.4 · revisión del código del 11/12-12-2026,
--             hallazgo 33
-- Qué corrige:
--   api.asistencia_salida_manual aceptaba cualquier hora: una salida «a las 18:00» registrada
--   a las 10:00 de hoy, o una salida anterior a la hora en que el estudiante llegó.
--   Ahora, antes de registrar:
--   - la fecha y hora de la salida no pueden pasar de la hora actual de la institución más
--     5 minutos de margen (relojes de los equipos que no coinciden). Se compara fecha + hora,
--     así que también vale para «hoy» cerca de la medianoche;
--   - si el estudiante tiene ingreso ese día con hora conocida, la salida no puede ser
--     anterior a esa hora.
--   Las horas fuera de la ventana de salida se siguen aceptando como antes (con motivo), y
--   «todavía no es hora de salida» lo sigue decidiendo app.registrar_salida.
--   El chequeo va después de la idempotencia: un reintento de una salida ya guardada devuelve
--   lo mismo aunque después se haya corregido el ingreso. Se toma antes el mismo bloqueo del
--   estudiante y la fecha que usa app.registrar_salida (reentrante en la transacción), para
--   leer el ingreso sin carreras.
-- Misma firma: se conservan los privilegios; se reafirman al final por la regla del proyecto.
-- Reversión: reaplicar la versión de 20261025100000_asistencia_hechos_y_estado.sql.
-- =============================================================================

create or replace function api.asistencia_salida_manual(
  p_operation_id uuid,
  p_estudiante_id uuid,
  p_fecha date,
  p_hora_observada time default null,
  p_motivo text default null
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
  v_contenido jsonb;
  v_previo jsonb;
  v_ingreso app.hecho_asistencia;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  if v_fecha > app.fecha_escolar(v_ahora) then
    perform app.lanzar('fecha_futura', 'No se registra asistencia de fechas futuras.', 422);
  end if;
  perform app.estudiante_o_error(p_estudiante_id);
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'fecha', v_fecha,
    'hora_observada', p_hora_observada, 'motivo', nullif(pg_catalog.btrim(coalesce(p_motivo, '')), ''));
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asistencia.salida_manual', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  if p_hora_observada is not null then
    -- Hallazgo 33: ni una hora que todavía no llega (con 5 minutos de margen)...
    if (v_fecha + p_hora_observada) > (app.fecha_escolar(v_ahora) + app.hora_escolar(v_ahora)) + interval '5 minutes' then
      perform app.lanzar('hora_futura',
        'La hora de salida (' || pg_catalog.to_char(p_hora_observada, 'HH24:MI')
        || ') todavía no llega: ahora son las '
        || pg_catalog.to_char(app.hora_escolar(v_ahora), 'HH24:MI') || '. Revisa la hora.', 422);
    end if;
    -- ...ni una anterior a la hora en que llegó ese día.
    perform app.bloquear_estudiante_fecha(p_estudiante_id, v_fecha);
    v_ingreso := app.ingreso_vigente(p_estudiante_id, v_fecha);
    if v_ingreso.hora_observada is not null and p_hora_observada < v_ingreso.hora_observada then
      perform app.lanzar('salida_antes_del_ingreso',
        'La hora de salida (' || pg_catalog.to_char(p_hora_observada, 'HH24:MI')
        || ') es anterior a la hora en que llegó ese día ('
        || pg_catalog.to_char(v_ingreso.hora_observada, 'HH24:MI') || '). Revisa la hora.', 422);
    end if;
  end if;

  return app.registrar_salida(p_operation_id, v_actor, p_estudiante_id, v_fecha, 'MANUAL', null,
    p_hora_observada, p_motivo, 'asistencia.salida_manual', v_contenido);
end;
$$;

revoke all on function api.asistencia_salida_manual(uuid, uuid, date, time, text) from public, anon, authenticated, service_role;
grant execute on function api.asistencia_salida_manual(uuid, uuid, date, time, text) to authenticated;
