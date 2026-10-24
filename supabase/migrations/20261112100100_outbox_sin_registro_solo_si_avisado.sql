-- =============================================================================
-- Avisos a la familia: «aún sin registro» solo tras un aviso ya enviado
-- Requisitos: RF-NOT-01, RF-NOT-02 · Base Maestra §6.13, N-142, N-148, N-149,
--             N-168 · hallazgo R2 de la revisión integral
-- Qué hace:   en app.tg_outbox_estado (misma firma), cuando se borra el estado de
--             un día, la corrección «aún sin registro» se encola solo si:
--             - la familia ya recibió (o se intentó enviar) un aviso de ese día, y
--             - el estudiante sigue teniendo aula ese día.
--             Antes se encolaba también para familias que se suscribieron después
--             de la F (N-149) y una por día al retirar a un estudiante con fecha
--             pasada o compensar un lote. El resto del trigger no cambia.
-- Reversión:  volver a crear app.tg_outbox_estado desde 20261110100100.
-- =============================================================================

-- ¿Ya se intentó enviar a la familia un aviso de ingreso o clasificación de ese día?
create function app.outbox_dia_avisado(p_estudiante_id uuid, p_fecha date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from app.outbox o join app.entrega e on e.outbox_id = o.id
     where o.estudiante_id = p_estudiante_id and o.fecha = p_fecha
       and o.tipo in ('INGRESO', 'CLASIFICACION') and e.intentos > 0);
$$;
comment on function app.outbox_dia_avisado(uuid, date) is
  'N-168: la familia ya recibió (o se intentó enviar) un aviso de ingreso o clasificación de ese día.';

create or replace function app.tg_outbox_estado()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_r record;
  v_hecho app.hecho_asistencia;
begin
  if tg_op = 'DELETE' then
    -- El día queda sin registro (cierre deshecho, ingreso anulado antes del
    -- cierre, asignación quitada). Si lo anterior no salió, basta con retirarlo.
    select * into v_r from app.outbox_reemplazar(old.estudiante_id, old.fecha);
    -- N-168: «aún sin registro» solo corrige algo que la familia ya recibió, y
    -- nunca cuando el día dejó de tener aula (retiro, cambio, lote compensado):
    -- eso lo ve como «Sin aula vigente» (N-142).
    if v_r.reemplazados = 0
       and (app.asignacion_en_fecha(old.estudiante_id, old.fecha)).id is not null
       and app.outbox_dia_avisado(old.estudiante_id, old.fecha) then
      perform app.outbox_encolar(old.estudiante_id, old.fecha, 'CLASIFICACION', true, null,
        jsonb_build_object('clasificacion', 'SIN_REGISTRO'), null);
    end if;
    return null;
  end if;

  if tg_op = 'UPDATE' and new.clasificacion_final is not distinct from old.clasificacion_final
     and new.hecho_id is not distinct from old.hecho_id then
    return null;  -- recálculo sin cambios
  end if;

  select * into v_r from app.outbox_reemplazar(new.estudiante_id, new.fecha);
  if new.hecho_id is not null and (tg_op = 'INSERT' or new.hecho_id is distinct from old.hecho_id) then
    -- Un ingreso nuevo: un solo aviso con su clasificación (RF-NOT-01).
    select * into v_hecho from app.hecho_asistencia where id = new.hecho_id;
    perform app.outbox_encolar(new.estudiante_id, new.fecha, 'INGRESO',
      new.fecha <> app.fecha_escolar(v_hecho.registrada_en), new.hecho_id,
      jsonb_build_object('registro', v_hecho.tipo, 'hora', to_char(v_hecho.hora_observada, 'HH24:MI'),
                         'clasificacion', new.clasificacion_final),
      'HECHO:' || new.hecho_id);
  else
    -- F al cierre (el día no tenía clasificación) o corrección (sí la tenía).
    perform app.outbox_encolar(new.estudiante_id, new.fecha, 'CLASIFICACION',
      case when v_r.reemplazados > 0 then v_r.correccion else tg_op = 'UPDATE' end, null,
      jsonb_build_object('clasificacion', new.clasificacion_final), null);
  end if;
  return null;
end;
$$;

revoke all on function app.outbox_dia_avisado(uuid, date) from public, anon, authenticated, service_role;
