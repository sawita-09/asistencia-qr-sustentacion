-- El estado del día sigue al aula vigente del estudiante (revisión del 12-12-2026, hallazgo 29).
--
-- Un cambio de aula con fecha pasada sobre días que ya tenían un ingreso dejaba esos días con el
-- aula anterior: en el reporte del aula anterior salían «Trasladado» (sin la marca), en el del
-- aula nueva en blanco, las estadísticas los contaban en el aula anterior y el cierre mensual del
-- aula nueva quedaba en «sin clasificar» sin forma de resolverlo (regularizar el día tampoco lo
-- movía, porque el estado copiaba el aula del ingreso).
--
-- Dos causas:
--   1. `app.recalcular_estado_diario` prefería el aula del ingreso a la de la asignación.
--   2. El disparador recalculaba al acortar la asignación anterior, antes de existir la nueva, y
--      no al crearla.
--
-- Ahora el día lleva el aula de la asignación vigente en esa fecha (N-30: en el aula nueva desde
-- la fecha del cambio) y el disparador también recalcula los días con estado que una asignación
-- nueva pasa a cubrir. Solo se recalculan días que ya tienen estado: no se inventan presencias ni
-- faltas (RF-EST-08, N-16). El ingreso conserva el aula y el horario con que se registró.

-- -----------------------------------------------------------------------------
-- 1. El estado toma el aula de la asignación vigente
-- -----------------------------------------------------------------------------
create or replace function app.recalcular_estado_diario(p_estudiante_id uuid, p_fecha date)
returns app.estado_diario
language plpgsql
set search_path = ''
as $$
declare
  v_asignacion app.asignacion_estudiante;
  v_ingreso app.hecho_asistencia;
  v_reg app.regularizacion;
  v_cierre app.cierre_diario;
  v_estado app.estado_diario;
  v_base text;
  v_origen text;
  v_justificacion uuid;
  v_final text;
begin
  perform app.bloquear_estudiante_fecha(p_estudiante_id, p_fecha);
  v_asignacion := app.asignacion_en_fecha(p_estudiante_id, p_fecha);
  v_ingreso := app.ingreso_vigente(p_estudiante_id, p_fecha);
  v_reg := app.regularizacion_vigente(p_estudiante_id, p_fecha);
  if v_asignacion.id is not null then
    select * into v_cierre from app.cierre_diario
     where aula_id = v_asignacion.aula_id and fecha = p_fecha and deshecho_en is null;
  end if;

  if v_asignacion.id is null and v_ingreso.id is null then
    -- Invariante 8: sin asignación efectiva (p. ej. un retiro retroactivo) y sin
    -- un ingreso físico que la acredite, no se exige asistencia: ninguna
    -- regularización ni cierre produce un estado.
    v_base := null;
  elsif v_reg.id is not null and v_reg.resultado_base in ('PUNTUAL', 'TARDANZA') then
    -- 1. Regularización manual de presencia: fija el resultado.
    v_base := v_reg.resultado_base;
    v_origen := 'REGULARIZACION';
  elsif v_ingreso.id is not null then
    -- 1–2. Presencia confirmada (pendiente de puntualidad) o ingreso físico.
    v_reg := null;
    v_base := coalesce(v_ingreso.clasificacion, 'PENDIENTE_PUNTUALIDAD');
    v_origen := case when v_ingreso.tipo = 'PRESENCIA_CONFIRMADA' then 'PRESENCIA' else v_ingreso.origen end;
  elsif v_reg.id is not null then
    -- 3. Regularización «Ausente».
    v_base := 'FALTA';
    v_origen := 'REGULARIZACION';
  elsif v_cierre.id is not null then
    -- 4. F derivada del cierre.
    v_base := 'FALTA';
    v_origen := 'CIERRE';
  end if;

  if v_base is null then
    -- 5. Sin evidencia: pendiente de cierre (no hay fila).
    delete from app.estado_diario where estudiante_id = p_estudiante_id and fecha = p_fecha
    returning * into v_estado;
    if found then
      insert into app.estado_diario_historial (estudiante_id, fecha, resultado_base, origen, clasificacion_final)
      values (p_estudiante_id, p_fecha, null, null, 'PENDIENTE');
    end if;
    return null;
  end if;

  -- Transformación por justificación, con cualquier origen (RF-JUS-02).
  if v_base in ('FALTA', 'TARDANZA') then
    v_justificacion := app.justificacion_aplicable(p_estudiante_id, p_fecha, v_base);
  end if;
  v_final := case
    when v_base = 'PENDIENTE_PUNTUALIDAD' then 'PENDIENTE'
    when v_justificacion is not null and v_base = 'FALTA' then 'JUSTIFICADA'
    when v_justificacion is not null and v_base = 'TARDANZA' then 'TARDANZA_JUSTIFICADA'
    else v_base end;

  insert into app.estado_diario (estudiante_id, fecha, asignacion_id, aula_id, resultado_base, origen,
    hecho_id, cierre_id, regularizacion_id, horario_version_id, horario_excepcion_id, justificacion_id,
    clasificacion_final)
  -- El día pertenece al aula que el estudiante tiene asignada en esa fecha (N-30). El aula
  -- del ingreso solo se usa cuando ya no hay asignación (p. ej. tras un retiro con fecha pasada).
  values (p_estudiante_id, p_fecha, coalesce(v_asignacion.id, v_ingreso.asignacion_id),
    coalesce(v_asignacion.aula_id, v_ingreso.aula_id), v_base, v_origen,
    v_ingreso.id, case when v_origen = 'CIERRE' then v_cierre.id end, v_reg.id,
    v_ingreso.horario_version_id, v_ingreso.horario_excepcion_id, v_justificacion, v_final)
  on conflict (estudiante_id, fecha) do update
    set asignacion_id = excluded.asignacion_id, aula_id = excluded.aula_id,
        resultado_base = excluded.resultado_base, origen = excluded.origen,
        hecho_id = excluded.hecho_id, cierre_id = excluded.cierre_id,
        regularizacion_id = excluded.regularizacion_id,
        horario_version_id = excluded.horario_version_id,
        horario_excepcion_id = excluded.horario_excepcion_id,
        justificacion_id = excluded.justificacion_id,
        clasificacion_final = excluded.clasificacion_final,
        actualizado_en = clock_timestamp()
  returning * into v_estado;

  insert into app.estado_diario_historial (estudiante_id, fecha, resultado_base, origen, clasificacion_final,
    hecho_id, cierre_id, justificacion_id, regularizacion_id)
  values (p_estudiante_id, p_fecha, v_estado.resultado_base, v_estado.origen, v_estado.clasificacion_final,
          v_estado.hecho_id, v_estado.cierre_id, v_estado.justificacion_id, v_estado.regularizacion_id);
  return v_estado;
end;
$$;

revoke all on function app.recalcular_estado_diario(uuid, date) from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Recalcular también los días que una asignación nueva pasa a cubrir
-- -----------------------------------------------------------------------------
-- Al crear la asignación (cambio de aula, incorporación); alargar una asignación no cambia de
-- aula ningún día.
create or replace function app.tg_asignacion_recalcular_dias()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_estudiante uuid;
  v_dias datemultirange;
  v_fecha date;
begin
  if tg_op = 'INSERT' then
    v_estudiante := new.estudiante_id;
    v_dias := datemultirange(new.vigencia);
  elsif tg_op = 'DELETE' or new.aula_id <> old.aula_id or new.estudiante_id <> old.estudiante_id then
    v_estudiante := old.estudiante_id;
    v_dias := datemultirange(old.vigencia);
  else
    v_estudiante := old.estudiante_id;
    v_dias := datemultirange(old.vigencia) - datemultirange(new.vigencia);
  end if;
  if isempty(v_dias) then
    return null;
  end if;
  for v_fecha in select e.fecha from app.estado_diario e
                  where e.estudiante_id = v_estudiante and v_dias @> e.fecha
                  order by e.fecha loop
    perform app.recalcular_estado_diario(v_estudiante, v_fecha);
  end loop;
  return null;
end;
$$;

revoke all on function app.tg_asignacion_recalcular_dias() from public, anon, authenticated, service_role;

drop trigger asignacion_estudiante_recalcular on app.asignacion_estudiante;
create trigger asignacion_estudiante_recalcular
  after insert or update or delete on app.asignacion_estudiante
  for each row execute function app.tg_asignacion_recalcular_dias();

-- -----------------------------------------------------------------------------
-- 3. Días que ya quedaron con el aula anterior
-- -----------------------------------------------------------------------------
-- Solo en meses abiertos de las dos aulas: un mes cerrado conserva su instantánea
-- (invariante 11) y se corrige reabriéndolo.
do $$
declare
  v_fila record;
  v_dias integer := 0;
begin
  for v_fila in
    select e.estudiante_id, e.fecha
      from app.estado_diario e
      join app.asignacion_estudiante s on s.estudiante_id = e.estudiante_id and s.vigencia @> e.fecha
     where e.aula_id <> s.aula_id
       and not app.dias_en_mes_cerrado(e.aula_id, datemultirange(daterange(e.fecha, e.fecha + 1)))
       and not app.dias_en_mes_cerrado(s.aula_id, datemultirange(daterange(e.fecha, e.fecha + 1)))
     order by e.estudiante_id, e.fecha
  loop
    perform app.recalcular_estado_diario(v_fila.estudiante_id, v_fila.fecha);
    v_dias := v_dias + 1;
  end loop;
  if v_dias > 0 then
    perform app.iniciar_proceso_sistema('migracion.recalculo_aula_vigente');
    perform app.auditar('estado_diario.recalcular_aula_vigente', 'estado_diario', 'migracion-20261216100000', null,
      jsonb_build_object('dias_recalculados', v_dias), 'Días que seguían con el aula anterior a un cambio de aula');
  end if;
  raise notice 'Días pasados al aula vigente del estudiante: %', v_dias;
end;
$$;
