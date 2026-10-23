-- =============================================================================
-- Tareas automáticas (E2, F10d): configuración y registro de ejecuciones
-- Requisitos: RF-ORG-09, RF-ASI-14, RF-SAL-07 · Base Maestra §5, §9.6, §10,
--             N-72, N-73, N-80 · ADR-09
-- Qué hace:
--   - app.tarea_configuracion: una fila por tarea (CIERRE_DIARIO,
--     SALIDA_AUTOMATICA) con «activa» (por defecto no, N-80) y los minutos
--     después del límite QR (cierre, 15) o del fin de la salida (salida, 30)
--     del horario efectivo de cada aula (N-72, N-73).
--   - app.tarea_ejecucion: una fila por tarea + fecha + aula (clave única,
--     §9.6) con las horas prevista y efectiva, intentos, estado (HECHA,
--     OMITIDA, FALLO), detalle y error.
--   - app.hecho_asistencia gana hora_programada: la salida automática guarda
--     la hora programada y nunca una hora observada (invariantes 5 y 6).
--   - RPC (ADMIN y AUXILIAR, §5): api.tareas_automaticas_estado (configuración,
--     horario efectivo de hoy por aula y últimas ejecuciones con su retraso) y
--     api.tarea_configurar (activar, desactivar y minutos, con motivo).
-- Reversión:  no aplica (estructura nueva; las tareas nacen desactivadas).
-- =============================================================================

create table app.tarea_configuracion (
  tarea           text primary key,
  activa          boolean not null default false,
  minutos         integer not null,
  actualizada_por uuid,
  actualizada_en  timestamptz not null default clock_timestamp(),
  constraint tarea_configuracion_tarea_valida check (tarea in ('CIERRE_DIARIO', 'SALIDA_AUTOMATICA')),
  constraint tarea_configuracion_minutos_validos check (minutos between 0 and 240)
);
comment on table app.tarea_configuracion is
  'Tareas automáticas (RF-ORG-09): activas por separado; minutos después del límite QR o del fin de la salida.';
alter table app.tarea_configuracion enable row level security;
insert into app.tarea_configuracion (tarea, minutos) values ('CIERRE_DIARIO', 15), ('SALIDA_AUTOMATICA', 30);

create table app.tarea_ejecucion (
  id             uuid primary key default gen_random_uuid(),
  tarea          text not null,
  fecha          date not null,
  aula_id        uuid not null references app.aula (id) on delete restrict,
  hora_prevista  timestamptz not null,
  hora_efectiva  timestamptz not null default clock_timestamp(),
  intentos       integer not null default 1,
  estado         text not null,
  origen         text not null,
  detalle        jsonb not null default '{}'::jsonb,
  error          text,
  constraint tarea_ejecucion_tarea_valida check (tarea in ('CIERRE_DIARIO', 'SALIDA_AUTOMATICA')),
  constraint tarea_ejecucion_estado_valido check (estado in ('HECHA', 'OMITIDA', 'FALLO')),
  constraint tarea_ejecucion_origen_valido check (origen in ('PG_CRON', 'MANUAL')),
  constraint tarea_ejecucion_error_coherente check ((estado = 'FALLO') = (error is not null)),
  constraint tarea_ejecucion_unica unique (tarea, fecha, aula_id)
);
comment on table app.tarea_ejecucion is
  'Ejecución de una tarea automática por tarea + fecha + aula (Base §9.6): horas prevista y efectiva, resultado y error.';
alter table app.tarea_ejecucion enable row level security;
create index tarea_ejecucion_reciente_idx on app.tarea_ejecucion (hora_efectiva desc);

alter table app.hecho_asistencia
  add column hora_programada time,
  add constraint hecho_salida_automatica_coherente check (
    (tipo = 'SALIDA_AUTOMATICA') = (hora_programada is not null)
    and (tipo <> 'SALIDA_AUTOMATICA' or (origen = 'SISTEMA' and hora_observada is null)));

-- Hora base + minutos sin pasar de medianoche: time + interval «da la vuelta»
-- (23:58 + 15 min = 00:13) y la tarea correría de madrugada; se topa en 23:59:59.
create function app.hora_mas_minutos(p_hora time, p_minutos integer)
returns time
language sql
immutable
set search_path = ''
as $$
  select case when p_hora + make_interval(mins => p_minutos) < p_hora then time '23:59:59'
              else p_hora + make_interval(mins => p_minutos) end;
$$;

-- Instante de un día escolar a una hora local (zona de la institución).
create function app.instante_escolar(p_fecha date, p_hora time)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (p_fecha + p_hora) at time zone app.zona_horaria();
$$;

-- -----------------------------------------------------------------------------
-- Consultar el estado (configuración, horario de hoy, ejecuciones)
-- -----------------------------------------------------------------------------
create function api.tareas_automaticas_estado()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz := clock_timestamp();
  v_hoy date := app.fecha_escolar(v_ahora);
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  return jsonb_build_object(
    'fecha', v_hoy,
    'generado_en', v_ahora,
    'tareas', (select jsonb_agg(jsonb_build_object(
                 'tarea', c.tarea, 'activa', c.activa, 'minutos', c.minutos,
                 'actualizada_en', c.actualizada_en, 'actualizada_por', app.nombre_cuenta(c.actualizada_por),
                 'ultima', (select jsonb_build_object('fecha', e.fecha, 'hora_efectiva', e.hora_efectiva,
                                                      'estado', e.estado)
                              from app.tarea_ejecucion e where e.tarea = c.tarea
                             order by e.hora_efectiva desc limit 1),
                 'fallos', (select count(*) from app.tarea_ejecucion e where e.tarea = c.tarea and e.estado = 'FALLO'))
               order by c.tarea) from app.tarea_configuracion c),
    -- Horario efectivo de hoy por aula del año activo y la hora prevista de cada tarea.
    'hoy', coalesce((
      select jsonb_agg(jsonb_build_object(
               'aula_id', x.id, 'aula', app.nombre_aula(x.grado, x.seccion),
               'lectivo', d.lectivo,
               'limite_qr', h.limite_qr, 'fin_salida', h.fin_salida,
               'cierre_previsto', case when d.lectivo and h.limite_qr is not null then
                   app.hora_mas_minutos(h.limite_qr, (select minutos from app.tarea_configuracion where tarea = 'CIERRE_DIARIO')) end,
               'salida_prevista', case when d.lectivo and h.fin_salida is not null then
                   app.hora_mas_minutos(h.fin_salida, (select minutos from app.tarea_configuracion where tarea = 'SALIDA_AUTOMATICA')) end)
             order by x.grado, x.seccion)
        from app.aula x
        join app.anio_escolar a on a.id = x.anio_id and a.estado = 'ACTIVO' and v_hoy between a.inicio and a.fin
        cross join lateral app.dia_escolar(x.id, v_hoy) d
        left join lateral app.horario_efectivo(x.id, v_hoy, v_ahora) h on h.origen <> 'SIN_HORARIO'
       where x.estado = 'ACTIVA'), '[]'::jsonb),
    'ejecuciones', coalesce((
      select jsonb_agg(jsonb_build_object(
               'tarea', e.tarea, 'fecha', e.fecha, 'aula_id', e.aula_id,
               'aula', (select app.nombre_aula(x.grado, x.seccion) from app.aula x where x.id = e.aula_id),
               'hora_prevista', e.hora_prevista, 'hora_efectiva', e.hora_efectiva,
               'retraso_minutos', greatest(0, floor(extract(epoch from (e.hora_efectiva - e.hora_prevista)) / 60))::integer,
               'intentos', e.intentos, 'estado', e.estado, 'origen', e.origen, 'detalle', e.detalle, 'error', e.error)
             order by e.hora_efectiva desc)
        from (select * from app.tarea_ejecucion order by hora_efectiva desc limit 60) e), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Configurar una tarea (N-80)
-- -----------------------------------------------------------------------------
create function api.tarea_configurar(
  p_operation_id uuid, p_tarea text, p_activa boolean, p_minutos integer, p_motivo text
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
  v_antes app.tarea_configuracion;
  v_despues app.tarea_configuracion;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_activa is null or p_minutos is null or p_minutos < 0 or p_minutos > 240 then
    perform app.lanzar('configuracion_invalida', 'Indica si la tarea está activa y los minutos (de 0 a 240).', 422);
  end if;
  v_contenido := jsonb_build_object('tarea', p_tarea, 'activa', p_activa, 'minutos', p_minutos, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'tarea.configurar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  select * into v_antes from app.tarea_configuracion where tarea = p_tarea for update;
  if not found then
    perform app.lanzar('tarea_no_encontrada', 'La tarea no existe.', 404);
  end if;
  update app.tarea_configuracion
     set activa = p_activa, minutos = p_minutos, actualizada_por = v_actor.id, actualizada_en = clock_timestamp()
   where tarea = p_tarea
  returning * into v_despues;
  perform app.auditar('tarea.configurar', 'tarea_configuracion', p_tarea, to_jsonb(v_antes), to_jsonb(v_despues), v_motivo);
  v_resultado := jsonb_build_object('tarea', v_despues.tarea, 'activa', v_despues.activa, 'minutos', v_despues.minutos,
    'actualizada_en', v_despues.actualizada_en, 'actualizada_por', app.nombre_cuenta(v_despues.actualizada_por));
  perform app.idempotencia_registrar(p_operation_id, 'tarea.configurar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

revoke all on table app.tarea_configuracion, app.tarea_ejecucion from public, anon, authenticated, service_role;
revoke all on function app.instante_escolar(date, time) from public, anon, authenticated, service_role;
revoke all on function app.hora_mas_minutos(time, integer) from public, anon, authenticated, service_role;
revoke all on function api.tareas_automaticas_estado() from public, anon, authenticated, service_role;
revoke all on function api.tarea_configurar(uuid, text, boolean, integer, text) from public, anon, authenticated, service_role;
grant execute on function api.tareas_automaticas_estado() to authenticated;
grant execute on function api.tarea_configurar(uuid, text, boolean, integer, text) to authenticated;
