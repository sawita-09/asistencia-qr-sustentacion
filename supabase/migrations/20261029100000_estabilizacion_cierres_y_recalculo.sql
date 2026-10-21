-- =============================================================================
-- Estabilización (auditoría del 20-10-2026): cierres y recálculo del estado diario
-- Requisitos: RF-MES-01/03/04, RF-ANO-01, RF-EST-07, invariantes 8 y 11 ·
--             Base Maestra §7.5, §7.8, §7.9, §6.3 · ADR-08 · escenarios E-18, E-19
-- Qué hace (cada punto se reprodujo antes de corregirlo):
--   1. Un cierre mensual podía guardar una instantánea desactualizada: una
--      operación que cambia el mes sin bloquear la fila del estudiante (anular
--      una justificación, deshacer un cierre diario, anular un ingreso, una
--      excepción de calendario, una importación) podía confirmarse entre la
--      lectura de la matriz y la confirmación del cierre; el mes quedaba cerrado
--      con una versión que no reflejaba ese cambio (invariante 11, ADR-08).
--      Ahora toda modificación de un mes toma un bloqueo COMPARTIDO del mes
--      (aula + mes) antes de comprobar que está abierto, y el cierre mensual
--      toma el mismo bloqueo en modo EXCLUSIVO: el cierre espera a las
--      modificaciones en curso y las que llegan después ven el mes cerrado.
--   2. Cerrar el año y reabrir un mes a la vez dejaba un año CERRADO con un mes
--      abierto (E-19): la reapertura ahora bloquea la fila del año (como el
--      cierre del año), de modo que una de las dos operaciones ve a la otra.
--   3. Recalcular un día con regularización pero sin asignación (un retiro
--      retroactivo posterior) fallaba con un error interno (NOT NULL en
--      estado_diario). Sin asignación efectiva ni ingreso no se exige
--      asistencia (invariante 8): el día queda sin estado.
--   4. Cerrar el año pone la causa FIN_DE_AÑO a las asignaciones que llegaban
--      abiertas hasta el fin del año (RF-EST-07; prevista desde F4 para C2).
-- Reversión:  volver a las versiones anteriores de las funciones
--             (20261026100000, 20261028100000 y 20261028100100). Las causas
--             FIN_DE_AÑO ya puestas son datos válidos y se conservan.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Bloqueo del mes: compartido para modificar, exclusivo para cerrar
-- -----------------------------------------------------------------------------
-- Misma clave que usan api.cierre_mensual_ejecutar y api.cierre_mensual_reabrir.
create function app.clave_bloqueo_mes(p_aula_id uuid, p_fecha date)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.hashtextextended('cierre_mensual|' || p_aula_id::text || '|' || date_trunc('month', p_fecha)::date::text, 7);
$$;

create function app.bloquear_mes_compartido(p_aula_id uuid, p_fecha date)
returns void
language sql
set search_path = ''
as $$
  select pg_catalog.pg_advisory_xact_lock_shared(app.clave_bloqueo_mes(p_aula_id, p_fecha));
$$;

-- Bloquea, en modo compartido, cada mes que toca un conjunto de días.
create function app.bloquear_meses_compartido(p_aula_id uuid, p_dias datemultirange)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_rango daterange;
  v_mes date;
begin
  if p_aula_id is null or p_dias is null or isempty(p_dias) then
    return;
  end if;
  for v_rango in select unnest(p_dias) loop
    for v_mes in select g::date from generate_series(date_trunc('month', lower(v_rango)),
                                                     date_trunc('month', upper(v_rango) - 1), interval '1 month') g loop
      perform app.bloquear_mes_compartido(p_aula_id, v_mes);
    end loop;
  end loop;
end;
$$;

create or replace function app.periodo_abierto_o_error(p_aula_id uuid, p_fecha date)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform app.anio_abierto_o_error(p_aula_id, p_fecha);
  -- Espera a un cierre mensual en curso (y lo hace esperar a esta modificación).
  perform app.bloquear_mes_compartido(p_aula_id, p_fecha);
  if app.mes_cerrado(p_aula_id, p_fecha) then
    perform app.lanzar('periodo_cerrado',
      'El mes de esa fecha ya está cerrado para el aula: un administrador debe reabrirlo para cambiarlo.', 409);
  end if;
end;
$$;

create or replace function app.tg_excepcion_en_mes_abierto()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_fila record := case when tg_op = 'DELETE' then old else new end;
  v_aula record;
  v_aulas integer := 0;
begin
  for v_aula in select x.id from app.aula x
                 where x.anio_id = v_fila.anio_id
                   and app.alcance_abarca_aula(v_fila.alcance, v_fila.grado, v_fila.aula_id, x.id)
                 order by x.id loop
    perform app.bloquear_mes_compartido(v_aula.id, v_fila.fecha);
    if app.mes_cerrado(v_aula.id, v_fila.fecha) then
      v_aulas := v_aulas + 1;
    end if;
  end loop;
  if v_aulas > 0 then
    perform app.lanzar('periodo_cerrado',
      'El mes de esa fecha ya está cerrado para ' || v_aulas || ' aula(s): un administrador debe reabrirlo para cambiar el calendario.', 409);
  end if;
  return v_fila;
end;
$$;

create or replace function app.tg_asignacion_en_mes_abierto()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_afecta boolean := false;
  v_dias datemultirange;
begin
  if tg_op = 'INSERT' then
    v_dias := datemultirange(new.vigencia);
    perform app.bloquear_meses_compartido(new.aula_id, v_dias);
    v_afecta := app.dias_en_mes_cerrado(new.aula_id, v_dias);
  elsif tg_op = 'DELETE' then
    v_dias := datemultirange(old.vigencia);
    perform app.bloquear_meses_compartido(old.aula_id, v_dias);
    v_afecta := app.dias_en_mes_cerrado(old.aula_id, v_dias);
  elsif new.aula_id = old.aula_id then
    v_dias := (datemultirange(old.vigencia) - datemultirange(new.vigencia))
            + (datemultirange(new.vigencia) - datemultirange(old.vigencia));
    perform app.bloquear_meses_compartido(new.aula_id, v_dias);
    v_afecta := app.dias_en_mes_cerrado(new.aula_id, v_dias);
  else
    perform app.bloquear_meses_compartido(old.aula_id, datemultirange(old.vigencia));
    perform app.bloquear_meses_compartido(new.aula_id, datemultirange(new.vigencia));
    v_afecta := app.dias_en_mes_cerrado(old.aula_id, datemultirange(old.vigencia))
             or app.dias_en_mes_cerrado(new.aula_id, datemultirange(new.vigencia));
  end if;
  if v_afecta then
    perform app.lanzar('periodo_cerrado',
      'Ese cambio afecta días de un mes ya cerrado del aula: un administrador debe reabrirlo primero.', 409);
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Reabrir un mes bloquea el año, como cerrar el año (E-19 bajo concurrencia)
-- -----------------------------------------------------------------------------
create or replace function api.cierre_mensual_reabrir(p_operation_id uuid, p_aula_id uuid, p_mes date, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_mes date := date_trunc('month', p_mes)::date;
  v_aula app.aula;
  v_cierre app.cierre_mensual;
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_mes is null then
    perform app.lanzar('mes_requerido', 'Indica el mes.', 422);
  end if;
  v_contenido := jsonb_build_object('aula_id', p_aula_id, 'mes', v_mes, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'cierre_mensual.reabrir', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  v_aula := app.aula_o_error(p_aula_id);
  -- Mismo orden que api.anio_cerrar: primero el año (FOR UPDATE), luego el mes.
  perform app.anio_o_error(v_aula.anio_id);
  perform pg_catalog.pg_advisory_xact_lock(app.clave_bloqueo_mes(p_aula_id, v_mes));
  select * into v_cierre from app.cierre_mensual where aula_id = p_aula_id and mes = v_mes and estado = 'VIGENTE' for update;
  if not found then
    perform app.lanzar('mes_no_cerrado', 'Ese mes no está cerrado para el aula.', 409);
  end if;
  perform app.anio_abierto_o_error(p_aula_id, v_mes);

  update app.cierre_mensual
     set estado = 'SUSTITUIDA', sustituido_por = v_actor.id, sustituido_en = clock_timestamp(), motivo_reapertura = v_motivo
   where id = v_cierre.id;
  perform app.auditar('cierre_mensual.reabrir', 'cierre_mensual', v_cierre.id::text,
    jsonb_build_object('version', v_cierre.version, 'estado', 'VIGENTE'),
    jsonb_build_object('version', v_cierre.version, 'estado', 'SUSTITUIDA'), v_motivo);
  v_resultado := app.evaluar_cierre_mensual(p_aula_id, v_mes);
  perform app.idempotencia_registrar(p_operation_id, 'cierre_mensual.reabrir', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Recálculo sin asignación efectiva ni ingreso: no se exige asistencia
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
  values (p_estudiante_id, p_fecha, coalesce(v_ingreso.asignacion_id, v_asignacion.id),
    coalesce(v_ingreso.aula_id, v_asignacion.aula_id), v_base, v_origen,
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

-- -----------------------------------------------------------------------------
-- 4. Cerrar el año pone FIN_DE_AÑO a las asignaciones abiertas (RF-EST-07)
-- -----------------------------------------------------------------------------
create or replace function api.anio_cerrar(p_operation_id uuid, p_anio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_anio app.anio_escolar;
  v_abiertos jsonb;
  v_terminadas integer;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_contenido := jsonb_build_object('anio_id', p_anio_id);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'anio.cerrar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  perform 1 from app.anio_escolar order by anio for update;
  v_anio := app.anio_o_error(p_anio_id);
  if v_anio.estado = 'CERRADO' then
    perform app.lanzar('anio_cerrado', 'El año escolar ya está cerrado.', 409);
  end if;
  if v_anio.estado = 'PREPARACION' then
    perform app.lanzar('anio_no_cerrable', 'Un año en preparación no se cierra: todavía no empezó.', 409);
  end if;
  v_abiertos := app.meses_abiertos_del_anio(p_anio_id);
  if jsonb_array_length(v_abiertos) > 0 then
    perform app.lanzar('meses_abiertos',
      'Para cerrar el año, todos sus meses deben estar cerrados. Faltan ' || jsonb_array_length(v_abiertos)
      || ' mes(es): revísalos en Cierre mensual.', 409);
  end if;

  v_antes := app.resumen_anio(p_anio_id);
  -- Las asignaciones que llegaban abiertas hasta el fin del año terminan por FIN_DE_AÑO.
  -- La vigencia no cambia (ya terminaba ese día): ningún mes cerrado se ve afectado.
  update app.asignacion_estudiante
     set causa_termino = 'FIN_DE_AÑO', terminada_por = v_actor.id, terminada_en = now()
   where anio_id = p_anio_id and causa_termino is null and upper(vigencia) = v_anio.fin + 1;
  get diagnostics v_terminadas = row_count;
  update app.anio_escolar set estado = 'CERRADO' where id = p_anio_id;
  v_resultado := app.resumen_anio(p_anio_id);
  perform app.auditar('anio.cerrar', 'anio_escolar', p_anio_id::text, v_antes,
    v_resultado || jsonb_build_object('asignaciones_fin_de_anio', v_terminadas));
  perform app.idempotencia_registrar(p_operation_id, 'anio.cerrar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.clave_bloqueo_mes(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.bloquear_mes_compartido(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.bloquear_meses_compartido(uuid, datemultirange) from public, anon, authenticated, service_role;
revoke all on function app.periodo_abierto_o_error(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.tg_excepcion_en_mes_abierto() from public, anon, authenticated, service_role;
revoke all on function app.tg_asignacion_en_mes_abierto() from public, anon, authenticated, service_role;
revoke all on function app.recalcular_estado_diario(uuid, date) from public, anon, authenticated, service_role;
revoke all on function api.cierre_mensual_reabrir(uuid, uuid, date, text) from public, anon, authenticated, service_role;
revoke all on function api.anio_cerrar(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function api.cierre_mensual_reabrir(uuid, uuid, date, text) to authenticated;
grant execute on function api.anio_cerrar(uuid, uuid) to authenticated;
