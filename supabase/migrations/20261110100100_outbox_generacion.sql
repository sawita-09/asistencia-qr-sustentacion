-- =============================================================================
-- Outbox de avisos a la familia (E3, F11d): generación en la transacción del hecho
-- Requisitos: RF-NOT-01, RF-NOT-02, RF-NOT-03 · Base Maestra §6.13, §9.6,
--             N-135, N-145 a N-149, N-153, N-154
-- Qué hace:
--   Tres triggers AFTER encolan los avisos en la misma transacción que el hecho
--   (N-145); ninguna RPC de asistencia cambia:
--   - hecho_asistencia, al insertar: un aviso MOVIMIENTO por cada salida,
--     retorno, reingreso, salida automática o confirmación (N-146). El ingreso
--     no avisa aquí: lo hace el estado, que ya tiene la clasificación final.
--   - hecho_asistencia, al anular un movimiento: si su aviso aún no se intentó
--     enviar, se descarta; si ya salió, se avisa la anulación (N-147, N-148).
--   - estado_diario, al cambiar la clasificación final o el ingreso que la
--     sostiene: INGRESO (un solo aviso con su clasificación) o CLASIFICACION
--     (F al cierre y correcciones). El aviso del día que aún no salió se
--     reemplaza: solo el resultado final (N-135, N-147).
--   Solo hay aviso si el estudiante tiene un vínculo aprobado con al menos una
--   suscripción activa (N-149) y la fecha es del año que ve la familia (N-138).
--   Las incidencias no pasan por estas tablas: nunca se avisan (RF-NOT-03).
-- Reversión:  drop de los tres triggers (los avisos ya creados no se tocan).
-- =============================================================================

-- Destinatarios de un aviso del estudiante (N-149): suscripciones activas de
-- apoderados con cuenta activa y vínculo aprobado.
create function app.outbox_destinatarios(p_estudiante_id uuid)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select distinct s.id
    from app.vinculo_apoderado v
    join app.cuenta c on c.id = v.apoderado_id and c.estado = 'ACTIVA'
    join app.suscripcion s on s.apoderado_id = v.apoderado_id and s.estado = 'ACTIVA'
   where v.estudiante_id = p_estudiante_id and v.estado = 'APROBADO';
$$;
comment on function app.outbox_destinatarios(uuid) is
  'Suscripciones que deben recibir los avisos del estudiante (N-149).';

-- Encola un aviso con una entrega por destinatario. Sin destinatarios o fuera
-- del año que ve la familia no crea nada. La clave deduplica (null si no aplica).
create function app.outbox_encolar(p_estudiante_id uuid, p_fecha date, p_tipo text, p_correccion boolean,
                                   p_hecho_id uuid, p_datos jsonb, p_clave text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_anio app.anio_escolar := app.anio_consulta_familia();
  v_id uuid;
begin
  if v_anio.id is null or p_fecha not between v_anio.inicio and v_anio.fin then
    return null;
  end if;
  if not exists (select 1 from app.outbox_destinatarios(p_estudiante_id)) then
    return null;
  end if;
  insert into app.outbox (estudiante_id, fecha, tipo, correccion, hecho_id, datos, clave)
  values (p_estudiante_id, p_fecha, p_tipo, p_correccion, p_hecho_id, jsonb_strip_nulls(p_datos), p_clave)
  on conflict (clave) do nothing
  returning id into v_id;
  if v_id is not null then
    insert into app.entrega (outbox_id, suscripcion_id)
    select v_id, d from app.outbox_destinatarios(p_estudiante_id) d;
  end if;
  return v_id;
end;
$$;
comment on function app.outbox_encolar(uuid, date, text, boolean, uuid, jsonb, text) is
  'Crea el aviso y sus entregas si hay destinatarios (N-149) y la fecha es del año de la familia (N-138).';

-- Retira un aviso activo que todavía no se intentó enviar (ninguna entrega con
-- intentos). Bloquea sus entregas: si un despachador tiene una reclamada, espera
-- a que confirme y entonces ve el intento. Devuelve si lo retiró.
create function app.outbox_retirar(p_outbox_id uuid, p_estado text)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from app.entrega e where e.outbox_id = p_outbox_id for update;
  if exists (select 1 from app.entrega e where e.outbox_id = p_outbox_id and e.intentos > 0) then
    return false;
  end if;
  update app.entrega set estado = 'DESCARTADA' where outbox_id = p_outbox_id;
  update app.outbox set estado = p_estado, cerrado_en = clock_timestamp()
   where id = p_outbox_id and estado = 'ACTIVO';
  return found;
end;
$$;
comment on function app.outbox_retirar(uuid, text) is
  'Reemplaza o descarta un aviso activo que aún no salió (N-147). Falso si ya se intentó enviar.';

-- Reemplaza los avisos de ingreso o clasificación del día que aún no salieron
-- (N-147). Devuelve cuántos reemplazó y si el último era una corrección: el
-- aviso nuevo hereda esa condición, porque la familia no recibió el anterior.
create function app.outbox_reemplazar(p_estudiante_id uuid, p_fecha date,
                                      out reemplazados integer, out correccion boolean)
language plpgsql
set search_path = ''
as $$
declare
  v_aviso record;
begin
  reemplazados := 0;
  for v_aviso in
    select o.id, o.correccion from app.outbox o
     where o.estudiante_id = p_estudiante_id and o.fecha = p_fecha and o.estado = 'ACTIVO'
       and o.tipo in ('INGRESO', 'CLASIFICACION')
     order by o.creado_en
     for update
  loop
    if app.outbox_retirar(v_aviso.id, 'REEMPLAZADO') then
      reemplazados := reemplazados + 1;
      correccion := v_aviso.correccion;
    end if;
  end loop;
end;
$$;
comment on function app.outbox_reemplazar(uuid, date) is
  'Solo el resultado final (N-135, N-147): retira los avisos del día que aún no salieron.';

-- Movimientos (N-146). Un hecho de otro día se avisa como corrección (N-154).
create function app.tg_outbox_hecho()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') then
    return null;  -- lo avisa el estado, con la clasificación final
  end if;
  perform app.outbox_encolar(new.estudiante_id, new.fecha, 'MOVIMIENTO',
    new.fecha <> app.fecha_escolar(new.registrada_en), new.id,
    jsonb_build_object('movimiento', new.tipo,
                       'hora', to_char(coalesce(new.hora_observada, new.hora_programada), 'HH24:MI')),
    'HECHO:' || new.id);
  return null;
end;
$$;

-- Anulación de un movimiento (N-147, N-148).
create function app.tg_outbox_hecho_anulado()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_aviso app.outbox;
begin
  if new.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') then
    return null;  -- lo corrige el estado
  end if;
  select * into v_aviso from app.outbox where clave = 'HECHO:' || new.id for update;
  if v_aviso.id is null or v_aviso.estado <> 'ACTIVO' then
    return null;  -- nunca se avisó (o se borró): no hay nada que corregir
  end if;
  if app.outbox_retirar(v_aviso.id, 'DESCARTADO') then
    return null;  -- no había salido: se descarta sin corrección
  end if;
  perform app.outbox_encolar(new.estudiante_id, new.fecha, 'MOVIMIENTO_ANULADO', true, new.id,
    jsonb_build_object('movimiento', new.tipo,
                       'hora', to_char(coalesce(new.hora_observada, new.hora_programada), 'HH24:MI')),
    'ANULACION:' || new.id);
  return null;
end;
$$;

-- Ingreso, F al cierre y correcciones de la clasificación (N-146 a N-148, N-154).
create function app.tg_outbox_estado()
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
    if v_r.reemplazados = 0 then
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

create trigger outbox_hecho
  after insert on app.hecho_asistencia
  for each row execute function app.tg_outbox_hecho();

create trigger outbox_hecho_anulado
  after update of anulado_en on app.hecho_asistencia
  for each row when (old.anulado_en is null and new.anulado_en is not null)
  execute function app.tg_outbox_hecho_anulado();

create trigger outbox_estado
  after insert or update or delete on app.estado_diario
  for each row execute function app.tg_outbox_estado();

revoke all on function app.outbox_destinatarios(uuid), app.outbox_encolar(uuid, date, text, boolean, uuid, jsonb, text),
  app.outbox_retirar(uuid, text), app.outbox_reemplazar(uuid, date), app.tg_outbox_hecho(),
  app.tg_outbox_hecho_anulado(), app.tg_outbox_estado()
  from public, anon, authenticated, service_role;
