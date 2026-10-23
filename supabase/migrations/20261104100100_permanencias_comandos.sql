-- =============================================================================
-- Permanencias autorizadas (E2, F10c): comandos y consultas
-- Requisitos: RF-SAL-06, invariantes 4, 10 · Base Maestra §5, N-62 a N-68, N-71
--             · ADR-03, ADR-07
-- Qué hace (ADMIN y AUXILIAR; el docente no las ve ni las crea, N-71):
--   - api.permanencia_crear: uno o varios estudiantes de una o más aulas (N-64),
--     de hoy en adelante (N-63), hasta 31 días con una hora límite posterior a la
--     hora de salida (N-62), con la actividad (motivo), quién autoriza y el
--     responsable en texto, más una cuenta opcional del personal activo (N-68).
--     Cada estudiante debe tener aula en todas esas fechas.
--   - api.permanencia_anular y api.permanencia_quitar_estudiante, con motivo
--     (N-67): las salidas ya registradas no cambian.
--   - api.permanencias_listar(fecha): las vigentes ese día, con el estado de
--     cada estudiante (dentro, salió, vencida).
--   - api.personal_referencia_listar: nombres y roles del personal activo, para
--     elegir la cuenta del responsable (N-68).
--   - app.registrar_salida: con una permanencia vigente, desde salida_regular la
--     salida (QR o manual) es regular, sin motivo y ligada a ella (N-65).
-- Reversión:  funciones nuevas; app.registrar_salida conserva su firma (volver a
--             la definición de 20261102100200 con otra migración).
-- =============================================================================

create function app.exigir_responsable(p_responsable text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v text := pg_catalog.btrim(coalesce(p_responsable, ''));
begin
  if pg_catalog.char_length(v) < 3 or pg_catalog.char_length(v) > 150 or v ~ '[[:cntrl:]]' then
    perform app.lanzar('responsable_requerido', 'Indica el responsable de la actividad (entre 3 y 150 caracteres).', 422);
  end if;
  return v;
end;
$$;

-- -----------------------------------------------------------------------------
-- Crear (RF-SAL-06)
-- -----------------------------------------------------------------------------
create function api.permanencia_crear(
  p_operation_id uuid, p_estudiantes uuid[], p_desde date, p_hasta date, p_hora_limite time,
  p_motivo text, p_autoriza text, p_responsable text, p_responsable_cuenta_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ahora timestamptz := clock_timestamp();
  v_hoy date := app.fecha_escolar(v_ahora);
  v_hasta date := coalesce(p_hasta, p_desde);
  v_motivo text;
  v_autoriza text;
  v_responsable text;
  v_estudiantes uuid[];
  v_estudiante uuid;
  v_asig app.asignacion_estudiante;
  v_h app.horario_aplicado;
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_autoriza := app.exigir_autoriza(p_autoriza);
  v_responsable := app.exigir_responsable(p_responsable);
  select array_agg(distinct e order by e) into v_estudiantes from unnest(p_estudiantes) e where e is not null;
  if v_estudiantes is null then
    perform app.lanzar('estudiantes_requeridos', 'Elige al menos un estudiante.', 422);
  end if;
  if cardinality(v_estudiantes) > 300 then
    perform app.lanzar('demasiados_estudiantes', 'Una permanencia admite hasta 300 estudiantes.', 422);
  end if;
  if p_desde is null or p_hora_limite is null then
    perform app.lanzar('vigencia_requerida', 'Indica la fecha y la hora límite de la permanencia.', 422);
  end if;
  if p_desde < v_hoy then
    perform app.lanzar('fecha_pasada', 'Una permanencia se registra para hoy o fechas futuras.', 422);
  end if;
  if v_hasta < p_desde or v_hasta - p_desde > 30 then
    perform app.lanzar('vigencia_invalida', 'La permanencia dura de 1 a 31 días: revisa las fechas.', 422);
  end if;
  if p_desde = v_hoy and p_hora_limite <= app.hora_escolar(v_ahora) then
    perform app.lanzar('hora_limite_pasada', 'La hora límite de hoy ya pasó.', 422);
  end if;
  if p_responsable_cuenta_id is not null and not exists (
       select 1 from app.cuenta c where c.id = p_responsable_cuenta_id and c.tipo = 'PERSONAL' and c.estado = 'ACTIVA') then
    perform app.lanzar('cuenta_invalida', 'La cuenta del responsable no es del personal activo.', 422);
  end if;

  v_contenido := jsonb_build_object('estudiantes', to_jsonb(v_estudiantes), 'desde', p_desde, 'hasta', v_hasta,
    'hora_limite', p_hora_limite, 'motivo', v_motivo, 'autoriza', v_autoriza, 'responsable', v_responsable,
    'responsable_cuenta_id', p_responsable_cuenta_id);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'permanencia.crear', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  foreach v_estudiante in array v_estudiantes loop
    perform app.estudiante_o_error(v_estudiante);
    select * into v_asig from app.asignacion_estudiante s
     where s.estudiante_id = v_estudiante and s.vigencia @> daterange(p_desde, v_hasta, '[]');
    if not found then
      perform app.lanzar('sin_aula_en_fechas',
        'El estudiante ' || (select codigo from app.estudiante where id = v_estudiante)
        || ' no tiene aula en todas las fechas de la permanencia.', 409);
    end if;
    perform app.anio_abierto_o_error(v_asig.aula_id, p_desde);
    select origen, version_id, excepcion_id, apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida
      into v_h from app.horario_efectivo(v_asig.aula_id, p_desde, v_ahora);
    if v_h.salida_regular is not null and p_hora_limite <= v_h.salida_regular then
      perform app.lanzar('hora_limite_invalida',
        'La hora límite debe ser posterior a la hora de salida (' || to_char(v_h.salida_regular, 'HH24:MI') || ').', 422);
    end if;
  end loop;

  insert into app.autorizacion_movimiento (tipo, fecha, hasta, hora_limite, motivo, autoriza, responsable,
    responsable_cuenta_id, registrada_por)
  values ('PERMANENCIA', p_desde, v_hasta, p_hora_limite, v_motivo, v_autoriza, v_responsable,
    p_responsable_cuenta_id, v_actor.id)
  returning id into v_id;
  insert into app.autorizacion_movimiento_estudiante (autorizacion_id, estudiante_id)
  select v_id, unnest(v_estudiantes);

  v_resultado := app.resumen_autorizacion(v_id);
  perform app.auditar('permanencia.crear', 'autorizacion_movimiento', v_id::text, null, v_resultado, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'permanencia.crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Anular y quitar a un estudiante (N-67)
-- -----------------------------------------------------------------------------
create function app.permanencia_o_error(p_id uuid)
returns app.autorizacion_movimiento
language plpgsql
set search_path = ''
as $$
declare
  v app.autorizacion_movimiento;
begin
  select * into v from app.autorizacion_movimiento where id = p_id and tipo = 'PERMANENCIA' for update;
  if not found then
    perform app.lanzar('permanencia_no_encontrada', 'La permanencia no existe.', 404);
  end if;
  if v.anulada_en is not null then
    perform app.lanzar('permanencia_anulada', 'Esa permanencia ya estaba anulada.', 409);
  end if;
  return v;
end;
$$;

create function api.permanencia_anular(p_operation_id uuid, p_permanencia_id uuid, p_motivo text)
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
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('permanencia_id', p_permanencia_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'permanencia.anular', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  perform app.permanencia_o_error(p_permanencia_id);
  v_antes := app.resumen_autorizacion(p_permanencia_id);
  update app.autorizacion_movimiento
     set anulada_en = clock_timestamp(), anulada_por = v_actor.id, motivo_anulacion = v_motivo
   where id = p_permanencia_id;
  v_resultado := app.resumen_autorizacion(p_permanencia_id);
  perform app.auditar('permanencia.anular', 'autorizacion_movimiento', p_permanencia_id::text, v_antes, v_resultado, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'permanencia.anular', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.permanencia_quitar_estudiante(
  p_operation_id uuid, p_permanencia_id uuid, p_estudiante_id uuid, p_motivo text
)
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
  v_fila app.autorizacion_movimiento_estudiante;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('permanencia_id', p_permanencia_id, 'estudiante_id', p_estudiante_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'permanencia.quitar_estudiante', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  perform app.permanencia_o_error(p_permanencia_id);
  select * into v_fila from app.autorizacion_movimiento_estudiante
   where autorizacion_id = p_permanencia_id and estudiante_id = p_estudiante_id for update;
  if not found then
    perform app.lanzar('estudiante_no_incluido', 'El estudiante no está en esa permanencia.', 404);
  end if;
  if v_fila.quitado_en is not null then
    perform app.lanzar('estudiante_ya_quitado', 'El estudiante ya fue quitado de esa permanencia.', 409);
  end if;
  update app.autorizacion_movimiento_estudiante
     set quitado_en = clock_timestamp(), quitado_por = v_actor.id, motivo_quitado = v_motivo
   where autorizacion_id = p_permanencia_id and estudiante_id = p_estudiante_id;
  v_resultado := app.resumen_autorizacion(p_permanencia_id);
  perform app.auditar('permanencia.quitar_estudiante', 'autorizacion_movimiento', p_permanencia_id::text,
    jsonb_build_object('estudiante_id', p_estudiante_id), null, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'permanencia.quitar_estudiante', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Consultas
-- -----------------------------------------------------------------------------
-- Permanencias vigentes en una fecha, con el estado de cada estudiante ese día:
-- DENTRO (aún no sale), VENCIDA (pasó la hora límite sin salida, N-66),
-- SALIO, SIN_INGRESO o FUERA_TEMPORAL.
create function api.permanencias_listar(p_fecha date default null)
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
  return jsonb_build_object(
    'fecha', v_fecha,
    'generado_en', v_ahora,
    'permanencias', coalesce((
      select jsonb_agg(app.resumen_autorizacion(m.id) || jsonb_build_object(
               'situacion', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'estudiante_id', x.estudiante_id,
                          'estado', case
                            when p.estado = 'DENTRO'
                                 and (v_fecha < v_hoy or (v_fecha = v_hoy and v_hora > m.hora_limite)) then 'VENCIDA'
                            when p.estado = 'SALIDA_DEFINITIVA' then 'SALIO'
                            else p.estado end,
                          'aula', (select app.nombre_aula(a.grado, a.seccion)
                                     from app.asignacion_estudiante s join app.aula a on a.id = s.aula_id
                                    where s.estudiante_id = x.estudiante_id and s.vigencia @> v_fecha)))
                   from app.autorizacion_movimiento_estudiante x
                   cross join lateral (select app.permanencia(x.estudiante_id, v_fecha) as estado) p
                  where x.autorizacion_id = m.id and x.quitado_en is null), '[]'::jsonb))
             order by m.hora_limite, m.registrada_en)
        from app.autorizacion_movimiento m
       where m.tipo = 'PERMANENCIA' and m.anulada_en is null and v_fecha between m.fecha and m.hasta), '[]'::jsonb));
end;
$$;

create function api.personal_referencia_listar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombres || ' ' || c.apellidos,
                                        'roles', to_jsonb(app.roles_vigentes(c.id)))
                     order by c.apellidos, c.nombres)
      from app.cuenta c
     where c.tipo = 'PERSONAL' and c.estado = 'ACTIVA' and cardinality(app.roles_vigentes(c.id)) > 0), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- Salida con permanencia (N-65)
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

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.exigir_responsable(text) from public, anon, authenticated, service_role;
revoke all on function app.permanencia_o_error(uuid) from public, anon, authenticated, service_role;
revoke all on function api.permanencia_crear(uuid, uuid[], date, date, time, text, text, text, uuid) from public, anon, authenticated, service_role;
revoke all on function api.permanencia_anular(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.permanencia_quitar_estudiante(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.permanencias_listar(date) from public, anon, authenticated, service_role;
revoke all on function api.personal_referencia_listar() from public, anon, authenticated, service_role;

grant execute on function api.permanencia_crear(uuid, uuid[], date, date, time, text, text, text, uuid) to authenticated;
grant execute on function api.permanencia_anular(uuid, uuid, text) to authenticated;
grant execute on function api.permanencia_quitar_estudiante(uuid, uuid, uuid, text) to authenticated;
grant execute on function api.permanencias_listar(date) to authenticated;
grant execute on function api.personal_referencia_listar() to authenticated;
