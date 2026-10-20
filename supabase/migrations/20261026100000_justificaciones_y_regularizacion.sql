-- =============================================================================
-- Justificaciones, regularización, presencia confirmada y anulación de ingresos
-- Requisitos: RF-JUS-01, RF-JUS-02, RF-COR-01, RF-COR-02, RF-COR-04, N-22, N-23,
--             invariantes 3, 5, 6, 10, 11 · Base Maestra §6.8, §7.5, §7.6 ·
--             escenario E-16
-- Qué hace:
--   - app.justificacion (+ fechas): justificación ya aprobada de forma
--     presencial, con alcance FALTA, TARDANZA o AMBAS, referencia y una o
--     varias fechas (también futuras dentro del año, N-22). Anularla revierte
--     su efecto. Dos justificaciones activas del mismo alcance no se superponen.
--   - app.regularizacion: decisión manual con motivo y fundamento (`.`, T, F,
--     J o U; J y U exigen una justificación). Rige la última del día.
--   - Presencia confirmada sin hora: hecho PRESENCIA_CONFIRMADA (clasificación
--     pendiente; la hora de comprobación es registrada_en).
--   - Anular un ingreso registrado por error (N-23): el hecho queda marcado
--     como anulado (nunca se borra) junto con su salida dependiente.
--   - app.recalcular_estado_diario aplica ahora toda la tabla de §7.5:
--     regularización de presencia > ingreso físico > regularización «Ausente»
--     > F del cierre > pendiente; después, F → J y T → U por justificación.
--   - Los comandos de F7 ignoran los hechos anulados, reconocen la presencia
--     regularizada («ya registrado manualmente») y advierten cuando un ingreso
--     físico reemplaza un «Ausente» manual.
--   - app.periodo_abierto_o_error: hasta F9, periodo abierto = año no cerrado.
-- Reversión:  no aplica (estructura nueva; las funciones de F7 se reemplazan
--             con la misma firma).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Anulación de hechos (N-23)
-- -----------------------------------------------------------------------------
alter table app.hecho_asistencia
  add column anulado_en        timestamptz,
  add column anulado_por       uuid,
  add column motivo_anulacion  text,
  add constraint hecho_anulacion_coherente check (
    (anulado_en is null and anulado_por is null and motivo_anulacion is null)
    or (anulado_en is not null and motivo_anulacion is not null));

-- Un INGRESO o PRESENCIA_CONFIRMADA vigente por estudiante y fecha (invariante 3).
drop index app.hecho_un_ingreso_por_dia;
create unique index hecho_un_ingreso_por_dia on app.hecho_asistencia (estudiante_id, fecha)
  where tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') and anulado_en is null;

-- -----------------------------------------------------------------------------
-- Justificaciones (RF-JUS-01)
-- -----------------------------------------------------------------------------
create table app.justificacion (
  id                uuid primary key default gen_random_uuid(),
  estudiante_id     uuid not null references app.estudiante (id) on delete restrict,
  alcance           text not null,
  referencia        text not null,
  estado            text not null default 'ACTIVA',
  creada_por        uuid not null,
  creada_en         timestamptz not null default clock_timestamp(),
  anulada_por       uuid,
  anulada_en        timestamptz,
  motivo_anulacion  text,
  constraint justificacion_alcance_valido check (alcance in ('FALTA', 'TARDANZA', 'AMBAS')),
  constraint justificacion_estado_valido check (estado in ('ACTIVA', 'ANULADA')),
  constraint justificacion_referencia_valida check (char_length(referencia) between 3 and 200),
  constraint justificacion_anulacion_coherente check (
    (estado = 'ACTIVA' and anulada_en is null and motivo_anulacion is null)
    or (estado = 'ANULADA' and anulada_en is not null and motivo_anulacion is not null))
);
comment on table app.justificacion is
  'Justificación aprobada de forma presencial (Base §6.8). Sin FUT ni adjuntos. El responsable es quien la registra.';
alter table app.justificacion enable row level security;

create table app.justificacion_fecha (
  justificacion_id  uuid not null references app.justificacion (id) on delete restrict,
  estudiante_id     uuid not null references app.estudiante (id) on delete restrict,
  fecha             date not null,
  primary key (justificacion_id, fecha)
);
comment on table app.justificacion_fecha is 'Fechas que cubre una justificación (solo días exigibles al registrarla).';
alter table app.justificacion_fecha enable row level security;
create index justificacion_fecha_estudiante_idx on app.justificacion_fecha (estudiante_id, fecha);

-- -----------------------------------------------------------------------------
-- Regularizaciones (RF-COR-01)
-- -----------------------------------------------------------------------------
create table app.regularizacion (
  id                uuid primary key default gen_random_uuid(),
  estudiante_id     uuid not null references app.estudiante (id) on delete restrict,
  fecha             date not null,
  clasificacion     text not null,
  resultado_base    text not null,
  justificacion_id  uuid references app.justificacion (id) on delete restrict,
  motivo            text not null,
  fundamento        text not null,
  anterior          jsonb,
  nuevo             jsonb,
  actor_id          uuid not null,
  creada_en         timestamptz not null default clock_timestamp(),
  constraint regularizacion_clasificacion_valida check (clasificacion in (
    'PUNTUAL', 'TARDANZA', 'FALTA', 'JUSTIFICADA', 'TARDANZA_JUSTIFICADA')),
  constraint regularizacion_base_coherente check (
    resultado_base = case clasificacion
      when 'PUNTUAL' then 'PUNTUAL'
      when 'TARDANZA' then 'TARDANZA' when 'TARDANZA_JUSTIFICADA' then 'TARDANZA'
      else 'FALTA' end),
  constraint regularizacion_justificada_con_justificacion check (
    clasificacion not in ('JUSTIFICADA', 'TARDANZA_JUSTIFICADA') or justificacion_id is not null)
);
comment on table app.regularizacion is
  'Decisión manual y auditada sobre la clasificación de un día (Base §6.8). Rige la última del estudiante y la fecha.';
alter table app.regularizacion enable row level security;
create index regularizacion_estudiante_fecha_idx on app.regularizacion (estudiante_id, fecha, creada_en desc);

-- -----------------------------------------------------------------------------
-- Estado diario: referencias nuevas
-- -----------------------------------------------------------------------------
alter table app.estado_diario
  add column regularizacion_id uuid references app.regularizacion (id) on delete restrict,
  add constraint estado_diario_justificacion_fk foreign key (justificacion_id)
    references app.justificacion (id) on delete restrict;
alter table app.estado_diario_historial
  add column justificacion_id uuid,
  add column regularizacion_id uuid;

-- -----------------------------------------------------------------------------
-- Periodo abierto (invariante 11). Hasta F9: año escolar no cerrado. F9 añade
-- aquí el cierre mensual del aula.
-- -----------------------------------------------------------------------------
create function app.periodo_abierto_o_error(p_aula_id uuid, p_fecha date)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from app.aula x join app.anio_escolar a on a.id = x.anio_id
              where x.id = p_aula_id and a.estado = 'CERRADO' and p_fecha between a.inicio and a.fin) then
    perform app.lanzar('periodo_cerrado', 'El periodo de esa fecha está cerrado: no admite cambios.', 409);
  end if;
end;
$$;

-- Ingreso o presencia confirmada vigente (no anulado) del día.
create function app.ingreso_vigente(p_estudiante_id uuid, p_fecha date)
returns app.hecho_asistencia
language sql
stable
set search_path = ''
as $$
  select * from app.hecho_asistencia
   where estudiante_id = p_estudiante_id and fecha = p_fecha
     and tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') and anulado_en is null;
$$;

-- Última regularización del día (la que rige).
create function app.regularizacion_vigente(p_estudiante_id uuid, p_fecha date)
returns app.regularizacion
language sql
stable
set search_path = ''
as $$
  select * from app.regularizacion
   where estudiante_id = p_estudiante_id and fecha = p_fecha
   order by creada_en desc, id desc
   limit 1;
$$;

-- Justificación activa que cubre una fecha para un resultado (FALTA o TARDANZA).
create function app.justificacion_aplicable(p_estudiante_id uuid, p_fecha date, p_resultado text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select j.id from app.justificacion_fecha f
  join app.justificacion j on j.id = f.justificacion_id
  where f.estudiante_id = p_estudiante_id and f.fecha = p_fecha and j.estado = 'ACTIVA'
    and j.alcance in (p_resultado, 'AMBAS')
  order by j.creada_en, j.id
  limit 1;
$$;

-- -----------------------------------------------------------------------------
-- La única función que decide la clasificación (§7.5 completo, §9.4).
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

  if v_reg.id is not null and v_reg.resultado_base in ('PUNTUAL', 'TARDANZA') then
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
  else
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

-- Estado vigente como jsonb (para auditoría y respuestas).
create function app.resumen_estado(p_estudiante_id uuid, p_fecha date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('resultado_base', e.resultado_base, 'origen', e.origen,
                            'clasificacion_final', e.clasificacion_final,
                            'hecho_id', e.hecho_id, 'cierre_id', e.cierre_id,
                            'regularizacion_id', e.regularizacion_id, 'justificacion_id', e.justificacion_id)
    from app.estado_diario e where e.estudiante_id = p_estudiante_id and e.fecha = p_fecha;
$$;

-- ¿El día tiene una regularización de presencia vigente (`.` o T)?
create function app.presencia_regularizada(p_estudiante_id uuid, p_fecha date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((app.regularizacion_vigente(p_estudiante_id, p_fecha)).resultado_base in ('PUNTUAL', 'TARDANZA'), false);
$$;

-- -----------------------------------------------------------------------------
-- Ingresos de F7: ignoran anulados, reconocen la presencia regularizada y
-- advierten al reemplazar un «Ausente» manual (§7.5).
-- -----------------------------------------------------------------------------
create or replace function api.asistencia_ingreso_qr(p_operation_id uuid, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_cred app.credencial;
  v_ahora timestamptz := clock_timestamp();
  v_fecha date := app.fecha_escolar(v_ahora);
  v_hora time := app.hora_escolar(v_ahora);
  v_asig app.asignacion_estudiante;
  v_h app.horario_aplicado;
  v_contenido jsonb;
  v_previo jsonb;
  v_existente app.hecho_asistencia;
  v_reemplaza_ausente boolean;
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

  v_asig := app.asignacion_lectiva_o_error(v_cred.estudiante_id, v_fecha);
  v_h := app.horario_o_error(v_asig.aula_id, v_fecha, v_ahora);
  if v_hora < v_h.apertura or v_hora >= v_h.limite_qr then
    perform app.lanzar('fuera_de_ventana',
      'El ingreso por QR solo se registra entre las ' || to_char(v_h.apertura, 'HH24:MI')
      || ' y las ' || to_char(v_h.limite_qr, 'HH24:MI') || '. Usa el registro manual.', 409);
  end if;
  v_clasificacion := case
    when v_hora <= v_h.entrada + make_interval(mins => v_h.tolerancia_minutos) then 'PUNTUAL'
    else 'TARDANZA' end;
  v_reemplaza_ausente := (app.regularizacion_vigente(v_cred.estudiante_id, v_fecha)).id is not null;

  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, clasificacion, actor_id,
    operation_id, credencial_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id)
  values (v_cred.estudiante_id, v_fecha, 'INGRESO', 'QR', v_hora, v_clasificacion, v_actor.id,
    p_operation_id, v_cred.id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id)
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
  v_nota text := nullif(pg_catalog.btrim(coalesce(p_nota, '')), '');
  v_contenido jsonb;
  v_previo jsonb;
  v_reemplaza_ausente boolean;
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
  v_asig := app.asignacion_lectiva_o_error(p_estudiante_id, v_fecha);
  perform app.periodo_abierto_o_error(v_asig.aula_id, v_fecha);
  v_h := app.horario_o_error(v_asig.aula_id, v_fecha, v_ahora);
  v_reemplaza_ausente := (app.regularizacion_vigente(p_estudiante_id, v_fecha)).id is not null;

  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, clasificacion, motivo_codigo, nota,
    actor_id, operation_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id)
  values (p_estudiante_id, v_fecha, 'INGRESO', 'MANUAL', p_hora_observada, p_clasificacion, p_motivo_codigo, v_nota,
    v_actor.id, p_operation_id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id)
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

-- Salida: exige ingreso o presencia (también regularizada); ignora anulados.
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
  v_salida app.hecho_asistencia;
  v_tipo text;
  v_motivo text;
  v_hecho_id uuid;
  v_resultado jsonb;
begin
  perform app.bloquear_estudiante_fecha(p_estudiante_id, p_fecha);
  v_asig := app.asignacion_lectiva_o_error(p_estudiante_id, p_fecha);
  if p_origen = 'MANUAL' then
    perform app.periodo_abierto_o_error(v_asig.aula_id, p_fecha);
  end if;
  v_h := app.horario_o_error(v_asig.aula_id, p_fecha, v_ahora);
  select * into v_salida from app.hecho_asistencia
   where estudiante_id = p_estudiante_id and fecha = p_fecha and tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL')
     and anulado_en is null;
  if found then
    if p_origen = 'QR' then
      v_resultado := app.resultado_asistencia('DUPLICADO', p_estudiante_id, v_salida.id, p_fecha);
      perform app.idempotencia_registrar(p_operation_id, p_comando, p_contenido, v_resultado);
      return v_resultado;
    end if;
    perform app.lanzar('salida_ya_registrada', 'El estudiante ya tiene una salida registrada ese día.', 409);
  end if;
  v_ingreso := app.ingreso_vigente(p_estudiante_id, p_fecha);
  if v_ingreso.id is null and not app.presencia_regularizada(p_estudiante_id, p_fecha) then
    perform app.lanzar('sin_ingreso', 'El estudiante no tiene ingreso registrado ese día: no se puede registrar su salida.', 409);
  end if;

  if p_hora is not null and p_hora >= v_h.salida_regular and p_hora < v_h.fin_salida then
    v_tipo := 'SALIDA_REGULAR';
    v_motivo := nullif(pg_catalog.btrim(coalesce(p_motivo, '')), '');
  else
    if p_origen = 'QR' then
      if p_hora < v_h.salida_regular then
        perform app.lanzar('antes_de_salida',
          'Todavía no es hora de salida (' || to_char(v_h.salida_regular, 'HH24:MI')
          || '). Una salida anticipada se registra de forma manual con motivo.', 409);
      end if;
      perform app.lanzar('despues_de_salida',
        'La ventana de salida terminó a las ' || to_char(v_h.fin_salida, 'HH24:MI')
        || '. Regístrala de forma manual con motivo.', 409);
    end if;
    v_tipo := 'SALIDA_MANUAL';
    v_motivo := app.exigir_motivo(p_motivo);
  end if;

  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, motivo, actor_id, operation_id,
    credencial_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id, relacionado_id)
  values (p_estudiante_id, p_fecha, v_tipo, p_origen, p_hora, v_motivo, p_actor.id, p_operation_id,
    p_credencial_id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id, v_ingreso.id)
  returning id into v_hecho_id;

  perform app.auditar('asistencia.salida', 'hecho_asistencia', v_hecho_id::text, null, app.resumen_hecho(v_hecho_id), v_motivo);
  v_resultado := app.resultado_asistencia('CONFIRMADO', p_estudiante_id, v_hecho_id, p_fecha);
  perform app.idempotencia_registrar(p_operation_id, p_comando, p_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Cierre y relación: cuentan la evidencia vigente (sin anulados, con
-- regularizaciones). «sin_ingreso» = quienes recibirán F del cierre.
-- -----------------------------------------------------------------------------
create or replace function app.evaluar_cierre_aula(p_aula_id uuid, p_fecha date, p_instante timestamptz)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_hoy date := app.fecha_escolar(p_instante);
  v_hora time := app.hora_escolar(p_instante);
  v_dia record;
  v_h record;
  v_estado text;
  v_con_ingreso integer;
  v_sin_ingreso integer;
  v_cierre app.cierre_diario;
begin
  select * into v_dia from app.dia_escolar(p_aula_id, p_fecha);
  select * into v_cierre from app.cierre_diario where aula_id = p_aula_id and fecha = p_fecha and deshecho_en is null;
  select count(*) filter (where con_evidencia), count(*) filter (where not con_evidencia)
    into v_con_ingreso, v_sin_ingreso
    from (select exists (select 1 from app.hecho_asistencia h
                          where h.estudiante_id = s.estudiante_id and h.fecha = p_fecha
                            and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') and h.anulado_en is null)
                 or exists (select 1 from app.regularizacion r
                             where r.estudiante_id = s.estudiante_id and r.fecha = p_fecha) as con_evidencia
            from app.asignacion_estudiante s
           where s.aula_id = p_aula_id and s.vigencia @> p_fecha) t;

  if v_cierre.id is not null then
    v_estado := 'YA_CERRADA';
  elsif not v_dia.lectivo then
    v_estado := 'NO_LECTIVO';
  elsif p_fecha = v_hoy then
    select * into v_h from app.horario_efectivo(p_aula_id, p_fecha, p_instante);
    if v_h.origen = 'SIN_HORARIO' then
      v_estado := 'SIN_HORARIO';
    elsif v_hora <= v_h.entrada + make_interval(mins => v_h.tolerancia_minutos) then
      v_estado := 'ANTES_DE_HORA';
    else
      v_estado := 'LISTA';
    end if;
  else
    v_estado := 'LISTA';
  end if;

  return jsonb_build_object(
    'aula_id', p_aula_id,
    'aula', (select app.nombre_aula(grado, seccion) from app.aula where id = p_aula_id),
    'estado', v_estado,
    'con_ingreso', v_con_ingreso,
    'sin_ingreso', v_sin_ingreso,
    'cierre', case when v_cierre.id is null then null else jsonb_build_object(
      'id', v_cierre.id, 'hora_efectiva', v_cierre.hora_efectiva, 'faltas', v_cierre.faltas, 'presentes', v_cierre.presentes) end);
end;
$$;

create or replace function api.cierre_diario_ejecutar(
  p_operation_id uuid,
  p_alcance text,
  p_fecha date,
  p_aula_id uuid default null,
  p_grado integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ahora timestamptz := clock_timestamp();
  v_contenido jsonb;
  v_previo jsonb;
  v_aula app.aula;
  v_eval jsonb;
  v_cierre_id uuid;
  v_est record;
  v_faltas integer;
  v_presentes integer;
  v_resultados jsonb := '[]'::jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  perform app.validar_alcance_cierre(p_alcance, p_aula_id, p_grado, p_fecha, v_ahora);
  v_contenido := jsonb_build_object('alcance', p_alcance, 'fecha', p_fecha, 'aula_id', p_aula_id, 'grado', p_grado);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'cierre_diario.ejecutar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  if p_alcance = 'AULA' then
    perform app.aula_o_error(p_aula_id);
  end if;

  for v_aula in select * from app.aulas_del_alcance(p_alcance, p_aula_id, p_grado, p_fecha) loop
    -- Serializa el cierre del aula frente a otro cierre simultáneo.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cierre|' || v_aula.id::text || '|' || p_fecha::text, 7));
    v_eval := app.evaluar_cierre_aula(v_aula.id, p_fecha, v_ahora);
    if v_eval ->> 'estado' <> 'LISTA' then
      v_resultados := v_resultados || v_eval;
      continue;
    end if;
    perform app.periodo_abierto_o_error(v_aula.id, p_fecha);

    insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id, hora_efectiva)
    values (v_aula.id, p_fecha, 'MANUAL', v_actor.id, v_ahora)
    returning id into v_cierre_id;

    -- El cierre inserta F solo donde no hay estado; un ingreso simultáneo gana
    -- porque el recálculo bloquea por estudiante y fecha (E-13).
    v_faltas := 0; v_presentes := 0;
    for v_est in select s.estudiante_id from app.asignacion_estudiante s
                  where s.aula_id = v_aula.id and s.vigencia @> p_fecha loop
      if (app.recalcular_estado_diario(v_est.estudiante_id, p_fecha)).resultado_base = 'FALTA' then
        v_faltas := v_faltas + 1;
      else
        v_presentes := v_presentes + 1;
      end if;
    end loop;
    update app.cierre_diario set faltas = v_faltas, presentes = v_presentes where id = v_cierre_id;
    perform app.auditar('cierre_diario.ejecutar', 'cierre_diario', v_cierre_id::text, null,
      jsonb_build_object('aula_id', v_aula.id, 'fecha', p_fecha, 'faltas', v_faltas, 'presentes', v_presentes));
    v_resultados := v_resultados || (app.evaluar_cierre_aula(v_aula.id, p_fecha, v_ahora) || jsonb_build_object('estado', 'CERRADA'));
  end loop;

  v_previo := jsonb_build_object('fecha', p_fecha, 'alcance', p_alcance, 'aulas', v_resultados);
  perform app.idempotencia_registrar(p_operation_id, 'cierre_diario.ejecutar', v_contenido, v_previo);
  return v_previo;
end;
$$;

create or replace function api.relacion_diaria(p_fecha date, p_aula_id uuid default null, p_grado integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
               'ingreso', (select jsonb_build_object('hora', h.hora_observada, 'origen', h.origen, 'registrada_en', h.registrada_en)
                             from app.hecho_asistencia h where h.estudiante_id = e.id and h.fecha = p_fecha
                              and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') and h.anulado_en is null),
               'salida', (select jsonb_build_object('hora', h.hora_observada, 'tipo', h.tipo, 'motivo', h.motivo)
                            from app.hecho_asistencia h where h.estudiante_id = e.id and h.fecha = p_fecha
                             and h.tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL') and h.anulado_en is null))
               order by x.grado, x.seccion, e.apellidos, e.nombres, e.numero)
        from app.aulas_del_alcance(v_alcance, p_aula_id, p_grado, p_fecha) x
        join app.asignacion_estudiante s on s.aula_id = x.id and s.vigencia @> p_fecha
        join app.estudiante e on e.id = s.estudiante_id
        left join app.estado_diario ed on ed.estudiante_id = e.id and ed.fecha = p_fecha
       where v_sensible or x.id in (select * from app.aulas_asignadas(v_actor.id, p_fecha))), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Detalle de un día de un estudiante (pantalla de corrección)
-- -----------------------------------------------------------------------------
-- Nombre visible de una cuenta de personal (autor de una corrección).
create function app.nombre_cuenta(p_cuenta_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select c.nombres || ' ' || c.apellidos from app.cuenta c where c.id = p_cuenta_id;
$$;

create function app.resumen_justificacion(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', j.id, 'estudiante_id', j.estudiante_id, 'alcance', j.alcance, 'referencia', j.referencia,
    'estado', j.estado, 'creada_en', j.creada_en, 'creada_por', app.nombre_cuenta(j.creada_por),
    'anulada_en', j.anulada_en, 'motivo_anulacion', j.motivo_anulacion,
    'fechas', (select jsonb_agg(f.fecha order by f.fecha) from app.justificacion_fecha f where f.justificacion_id = j.id))
  from app.justificacion j where j.id = p_id;
$$;

create function app.dia_estudiante(p_estudiante_id uuid, p_fecha date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with asig as (select * from app.asignacion_en_fecha(p_estudiante_id, p_fecha))
  select jsonb_build_object(
    'fecha', p_fecha,
    'estudiante', app.resumen_estudiante(p_estudiante_id, true, p_fecha),
    'lectivo', coalesce((select d.lectivo from asig, app.dia_escolar(asig.aula_id, p_fecha) d), false),
    'con_asignacion', exists (select 1 from asig where id is not null),
    'cerrado', exists (select 1 from asig join app.cierre_diario c on c.aula_id = asig.aula_id
                        and c.fecha = p_fecha and c.deshecho_en is null),
    'estado', app.resumen_estado(p_estudiante_id, p_fecha),
    'hechos', coalesce((select jsonb_agg(app.resumen_hecho(h.id) || jsonb_build_object(
                                 'anulado_en', h.anulado_en, 'motivo_anulacion', h.motivo_anulacion,
                                 'relacionado_id', h.relacionado_id)
                               order by h.registrada_en)
                          from app.hecho_asistencia h where h.estudiante_id = p_estudiante_id and h.fecha = p_fecha), '[]'::jsonb),
    'regularizaciones', coalesce((select jsonb_agg(jsonb_build_object(
                                     'id', r.id, 'clasificacion', r.clasificacion, 'motivo', r.motivo,
                                     'fundamento', r.fundamento, 'creada_en', r.creada_en,
                                     'actor', app.nombre_cuenta(r.actor_id))
                                   order by r.creada_en)
                                  from app.regularizacion r where r.estudiante_id = p_estudiante_id and r.fecha = p_fecha), '[]'::jsonb),
    'justificaciones', coalesce((select jsonb_agg(app.resumen_justificacion(f.justificacion_id) order by f.justificacion_id)
                                 from app.justificacion_fecha f where f.estudiante_id = p_estudiante_id and f.fecha = p_fecha), '[]'::jsonb));
$$;

-- Validación común de los comandos de corrección de un día.
create function app.dia_corregible_o_error(p_estudiante_id uuid, p_fecha date)
returns app.asignacion_estudiante
language plpgsql
set search_path = ''
as $$
declare
  v_asig app.asignacion_estudiante;
begin
  if p_fecha is null then
    perform app.lanzar('fecha_requerida', 'Indica la fecha.', 422);
  end if;
  if p_fecha > app.fecha_escolar() then
    perform app.lanzar('fecha_futura', 'No se corrige la asistencia de fechas futuras.', 422);
  end if;
  perform app.estudiante_o_error(p_estudiante_id);
  v_asig := app.asignacion_lectiva_o_error(p_estudiante_id, p_fecha);
  perform app.periodo_abierto_o_error(v_asig.aula_id, p_fecha);
  return v_asig;
end;
$$;

create function app.exigir_fundamento(p_fundamento text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v text := pg_catalog.btrim(coalesce(p_fundamento, ''));
begin
  if pg_catalog.char_length(v) < 3 or pg_catalog.char_length(v) > 500 then
    perform app.lanzar('fundamento_requerido', 'Indica el fundamento de la regularización (entre 3 y 500 caracteres).', 422);
  end if;
  return v;
end;
$$;

-- -----------------------------------------------------------------------------
-- Comandos
-- -----------------------------------------------------------------------------

-- RF-JUS-01, N-22: justificación de una o varias fechas (también futuras).
create function api.justificacion_registrar(
  p_operation_id uuid,
  p_estudiante_id uuid,
  p_fechas date[],
  p_alcance text,
  p_referencia text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_referencia text := pg_catalog.btrim(coalesce(p_referencia, ''));
  v_fechas date[];
  v_fecha date;
  v_asig app.asignacion_estudiante;
  v_aplicables date[] := '{}'::date[];
  v_omitidas jsonb := '[]'::jsonb;
  v_choque date;
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  if p_alcance is null or p_alcance not in ('FALTA', 'TARDANZA', 'AMBAS') then
    perform app.lanzar('alcance_invalido', 'El alcance debe ser FALTA, TARDANZA o AMBAS.', 422);
  end if;
  if char_length(v_referencia) < 3 or char_length(v_referencia) > 200 or v_referencia ~ '[[:cntrl:]]' then
    perform app.lanzar('referencia_requerida', 'Indica la referencia de la justificación (entre 3 y 200 caracteres).', 422);
  end if;
  select array_agg(distinct f order by f) into v_fechas from unnest(p_fechas) f where f is not null;
  if v_fechas is null then
    perform app.lanzar('fechas_requeridas', 'Indica al menos una fecha.', 422);
  end if;
  if cardinality(v_fechas) > 120 then
    perform app.lanzar('demasiadas_fechas', 'Una justificación cubre como máximo 120 fechas.', 422);
  end if;
  perform app.estudiante_o_error(p_estudiante_id);

  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'fechas', to_jsonb(v_fechas),
    'alcance', p_alcance, 'referencia', v_referencia);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'justificacion.registrar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  -- Solo se guardan los días exigibles (con aula y lectivos); el resto se informa.
  foreach v_fecha in array v_fechas loop
    perform app.bloquear_estudiante_fecha(p_estudiante_id, v_fecha);
    v_asig := app.asignacion_en_fecha(p_estudiante_id, v_fecha);
    if v_asig.id is null then
      v_omitidas := v_omitidas || jsonb_build_object('fecha', v_fecha, 'razon', 'SIN_ASIGNACION');
    elsif not (select lectivo from app.dia_escolar(v_asig.aula_id, v_fecha)) then
      v_omitidas := v_omitidas || jsonb_build_object('fecha', v_fecha, 'razon', 'NO_LECTIVO');
    else
      perform app.periodo_abierto_o_error(v_asig.aula_id, v_fecha);
      v_aplicables := v_aplicables || v_fecha;
    end if;
  end loop;
  if cardinality(v_aplicables) = 0 then
    perform app.lanzar('sin_fechas_aplicables', 'Ninguna de las fechas es un día de clases del estudiante.', 422);
  end if;

  select f.fecha into v_choque
    from app.justificacion_fecha f join app.justificacion j on j.id = f.justificacion_id
   where f.estudiante_id = p_estudiante_id and f.fecha = any (v_aplicables) and j.estado = 'ACTIVA'
     and (j.alcance = 'AMBAS' or p_alcance = 'AMBAS' or j.alcance = p_alcance)
   order by f.fecha limit 1;
  if v_choque is not null then
    perform app.lanzar('justificacion_superpuesta',
      'El ' || to_char(v_choque, 'DD/MM/YYYY') || ' ya tiene una justificación activa con ese alcance.', 409);
  end if;

  insert into app.justificacion (estudiante_id, alcance, referencia, creada_por)
  values (p_estudiante_id, p_alcance, v_referencia, v_actor.id)
  returning id into v_id;
  insert into app.justificacion_fecha (justificacion_id, estudiante_id, fecha)
  select v_id, p_estudiante_id, f from unnest(v_aplicables) f;
  foreach v_fecha in array v_aplicables loop
    perform app.recalcular_estado_diario(p_estudiante_id, v_fecha);
  end loop;

  perform app.auditar('justificacion.registrar', 'justificacion', v_id::text, null, app.resumen_justificacion(v_id));
  v_resultado := jsonb_build_object('justificacion', app.resumen_justificacion(v_id), 'omitidas', v_omitidas);
  perform app.idempotencia_registrar(p_operation_id, 'justificacion.registrar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- RF-JUS-02: anular revierte el efecto en todas sus fechas.
create function api.justificacion_anular(p_operation_id uuid, p_justificacion_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_j app.justificacion;
  v_f record;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('justificacion_id', p_justificacion_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'justificacion.anular', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v_j from app.justificacion where id = p_justificacion_id for update;
  if not found then
    perform app.lanzar('justificacion_no_encontrada', 'La justificación no existe.', 404);
  end if;
  if v_j.estado <> 'ACTIVA' then
    perform app.lanzar('justificacion_anulada', 'La justificación ya estaba anulada.', 409);
  end if;
  for v_f in select f.fecha, a.aula_id from app.justificacion_fecha f
               left join lateral app.asignacion_en_fecha(f.estudiante_id, f.fecha) a on true
              where f.justificacion_id = v_j.id order by f.fecha loop
    perform app.bloquear_estudiante_fecha(v_j.estudiante_id, v_f.fecha);
    if v_f.aula_id is not null then
      perform app.periodo_abierto_o_error(v_f.aula_id, v_f.fecha);
    end if;
  end loop;

  v_antes := app.resumen_justificacion(v_j.id);
  update app.justificacion
     set estado = 'ANULADA', anulada_por = v_actor.id, anulada_en = clock_timestamp(), motivo_anulacion = v_motivo
   where id = v_j.id;
  for v_f in select fecha from app.justificacion_fecha where justificacion_id = v_j.id order by fecha loop
    perform app.recalcular_estado_diario(v_j.estudiante_id, v_f.fecha);
  end loop;

  perform app.auditar('justificacion.anular', 'justificacion', v_j.id::text, v_antes, app.resumen_justificacion(v_j.id), v_motivo);
  v_resultado := jsonb_build_object('justificacion', app.resumen_justificacion(v_j.id));
  perform app.idempotencia_registrar(p_operation_id, 'justificacion.anular', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- RF-COR-01: regularización con motivo y fundamento; J y U exigen justificación.
create function api.asistencia_regularizar(
  p_operation_id uuid,
  p_estudiante_id uuid,
  p_fecha date,
  p_clasificacion text,
  p_motivo text,
  p_fundamento text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_fundamento text;
  v_base text;
  v_justificacion uuid;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  if p_clasificacion is null or p_clasificacion not in ('PUNTUAL', 'TARDANZA', 'FALTA', 'JUSTIFICADA', 'TARDANZA_JUSTIFICADA') then
    perform app.lanzar('clasificacion_requerida', 'Elige la clasificación: puntual, tardanza, falta, justificada o tardanza justificada.', 422);
  end if;
  v_motivo := app.exigir_motivo(p_motivo);
  v_fundamento := app.exigir_fundamento(p_fundamento);
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'fecha', p_fecha, 'clasificacion', p_clasificacion,
    'motivo', v_motivo, 'fundamento', v_fundamento);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asistencia.regularizar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform app.dia_corregible_o_error(p_estudiante_id, p_fecha);
  perform app.bloquear_estudiante_fecha(p_estudiante_id, p_fecha);
  v_base := case p_clasificacion
    when 'PUNTUAL' then 'PUNTUAL'
    when 'TARDANZA' then 'TARDANZA' when 'TARDANZA_JUSTIFICADA' then 'TARDANZA'
    else 'FALTA' end;
  if v_base = 'FALTA' and (app.ingreso_vigente(p_estudiante_id, p_fecha)).id is not null then
    perform app.lanzar('ingreso_registrado',
      'El estudiante tiene un ingreso registrado ese día. Si fue un error, anula el ingreso.', 409);
  end if;
  if p_clasificacion in ('JUSTIFICADA', 'TARDANZA_JUSTIFICADA') then
    v_justificacion := app.justificacion_aplicable(p_estudiante_id, p_fecha, v_base);
    if v_justificacion is null then
      perform app.lanzar('justificacion_requerida',
        'Para regularizar como justificada, registra antes la justificación de esa fecha.', 409);
    end if;
  end if;

  v_antes := app.resumen_estado(p_estudiante_id, p_fecha);
  insert into app.regularizacion (estudiante_id, fecha, clasificacion, resultado_base, justificacion_id,
    motivo, fundamento, anterior, actor_id)
  values (p_estudiante_id, p_fecha, p_clasificacion, v_base, v_justificacion, v_motivo, v_fundamento, v_antes, v_actor.id)
  returning id into v_id;
  perform app.recalcular_estado_diario(p_estudiante_id, p_fecha);
  update app.regularizacion set nuevo = app.resumen_estado(p_estudiante_id, p_fecha) where id = v_id;

  perform app.auditar('asistencia.regularizar', 'regularizacion', v_id::text, v_antes,
    app.resumen_estado(p_estudiante_id, p_fecha) || jsonb_build_object('clasificacion_elegida', p_clasificacion,
      'fundamento', v_fundamento), v_motivo);
  v_resultado := app.dia_estudiante(p_estudiante_id, p_fecha);
  perform app.idempotencia_registrar(p_operation_id, 'asistencia.regularizar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- RF-COR-02: presencia sin hora; clasificación pendiente hasta regularizar.
create function api.asistencia_confirmar_presencia(
  p_operation_id uuid,
  p_estudiante_id uuid,
  p_fecha date,
  p_nota text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_nota text := nullif(pg_catalog.btrim(coalesce(p_nota, '')), '');
  v_fecha date;
  v_asig app.asignacion_estudiante;
  v_contenido jsonb;
  v_previo jsonb;
  v_hecho_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_fecha := coalesce(p_fecha, app.fecha_escolar());
  if v_nota is not null and (char_length(v_nota) > 300 or v_nota ~ '[[:cntrl:]]') then
    perform app.lanzar('nota_invalida', 'La nota admite hasta 300 caracteres.', 422);
  end if;
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'fecha', v_fecha, 'nota', v_nota);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asistencia.confirmar_presencia', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_asig := app.dia_corregible_o_error(p_estudiante_id, v_fecha);
  perform app.bloquear_estudiante_fecha(p_estudiante_id, v_fecha);
  if (app.ingreso_vigente(p_estudiante_id, v_fecha)).id is not null
     or app.presencia_regularizada(p_estudiante_id, v_fecha) then
    perform app.lanzar('ingreso_ya_registrado', 'El estudiante ya tiene un ingreso registrado ese día.', 409);
  end if;

  -- Sin hora observada (invariante 5): la hora de comprobación es registrada_en.
  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, nota, actor_id, operation_id, asignacion_id, aula_id)
  values (p_estudiante_id, v_fecha, 'PRESENCIA_CONFIRMADA', 'MANUAL', v_nota, v_actor.id, p_operation_id, v_asig.id, v_asig.aula_id)
  returning id into v_hecho_id;
  perform app.recalcular_estado_diario(p_estudiante_id, v_fecha);
  perform app.auditar('asistencia.confirmar_presencia', 'hecho_asistencia', v_hecho_id::text, null, app.resumen_hecho(v_hecho_id));
  v_resultado := app.dia_estudiante(p_estudiante_id, v_fecha);
  perform app.idempotencia_registrar(p_operation_id, 'asistencia.confirmar_presencia', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- N-23, RF-COR-04: anula un ingreso (o presencia) y su salida dependiente.
create function api.asistencia_anular_ingreso(p_operation_id uuid, p_hecho_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_hecho app.hecho_asistencia;
  v_dep record;
  v_anulados jsonb := '[]'::jsonb;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('hecho_id', p_hecho_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asistencia.anular_ingreso', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v_hecho from app.hecho_asistencia where id = p_hecho_id;
  if not found or v_hecho.tipo not in ('INGRESO', 'PRESENCIA_CONFIRMADA') then
    perform app.lanzar('ingreso_no_encontrado', 'El ingreso no existe.', 404);
  end if;
  perform app.bloquear_estudiante_fecha(v_hecho.estudiante_id, v_hecho.fecha);
  select * into v_hecho from app.hecho_asistencia where id = p_hecho_id for update;
  if v_hecho.anulado_en is not null then
    perform app.lanzar('ingreso_anulado', 'Ese ingreso ya estaba anulado.', 409);
  end if;
  perform app.periodo_abierto_o_error(v_hecho.aula_id, v_hecho.fecha);

  v_antes := app.resumen_estado(v_hecho.estudiante_id, v_hecho.fecha);
  -- Primero los hechos dependientes (la salida), en la misma transacción.
  for v_dep in update app.hecho_asistencia
                  set anulado_en = clock_timestamp(), anulado_por = v_actor.id, motivo_anulacion = v_motivo
                where relacionado_id = v_hecho.id and anulado_en is null
            returning id loop
    v_anulados := v_anulados || app.resumen_hecho(v_dep.id);
    perform app.auditar('asistencia.anular_hecho', 'hecho_asistencia', v_dep.id::text, null,
      app.resumen_hecho(v_dep.id), v_motivo);
  end loop;
  update app.hecho_asistencia
     set anulado_en = clock_timestamp(), anulado_por = v_actor.id, motivo_anulacion = v_motivo
   where id = v_hecho.id;
  v_anulados := app.resumen_hecho(v_hecho.id) || jsonb_build_object('dependientes', v_anulados);

  perform app.recalcular_estado_diario(v_hecho.estudiante_id, v_hecho.fecha);
  perform app.auditar('asistencia.anular_ingreso', 'hecho_asistencia', v_hecho.id::text, v_antes,
    app.resumen_estado(v_hecho.estudiante_id, v_hecho.fecha), v_motivo);
  v_resultado := app.dia_estudiante(v_hecho.estudiante_id, v_hecho.fecha) || jsonb_build_object('anulado', v_anulados);
  perform app.idempotencia_registrar(p_operation_id, 'asistencia.anular_ingreso', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Consultas
-- -----------------------------------------------------------------------------
create function api.asistencia_dia_estudiante(p_estudiante_id uuid, p_fecha date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  if p_fecha is null then
    perform app.lanzar('fecha_requerida', 'Indica la fecha.', 422);
  end if;
  perform app.estudiante_o_error(p_estudiante_id);
  return app.dia_estudiante(p_estudiante_id, p_fecha);
end;
$$;

create function api.justificaciones_del_estudiante(p_estudiante_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  perform app.estudiante_o_error(p_estudiante_id);
  return coalesce((select jsonb_agg(app.resumen_justificacion(j.id) order by j.creada_en desc)
                     from app.justificacion j where j.estudiante_id = p_estudiante_id), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on table app.justificacion, app.justificacion_fecha, app.regularizacion
  from public, anon, authenticated, service_role;
revoke all on function app.periodo_abierto_o_error(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.ingreso_vigente(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.regularizacion_vigente(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.justificacion_aplicable(uuid, date, text) from public, anon, authenticated, service_role;
revoke all on function app.resumen_estado(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.presencia_regularizada(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.nombre_cuenta(uuid) from public, anon, authenticated, service_role;
revoke all on function app.resumen_justificacion(uuid) from public, anon, authenticated, service_role;
revoke all on function app.dia_estudiante(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.dia_corregible_o_error(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.exigir_fundamento(text) from public, anon, authenticated, service_role;
revoke all on function api.justificacion_registrar(uuid, uuid, date[], text, text) from public, anon, authenticated, service_role;
revoke all on function api.justificacion_anular(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.asistencia_regularizar(uuid, uuid, date, text, text, text) from public, anon, authenticated, service_role;
revoke all on function api.asistencia_confirmar_presencia(uuid, uuid, date, text) from public, anon, authenticated, service_role;
revoke all on function api.asistencia_anular_ingreso(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.asistencia_dia_estudiante(uuid, date) from public, anon, authenticated, service_role;
revoke all on function api.justificaciones_del_estudiante(uuid) from public, anon, authenticated, service_role;
grant execute on function api.justificacion_registrar(uuid, uuid, date[], text, text) to authenticated;
grant execute on function api.justificacion_anular(uuid, uuid, text) to authenticated;
grant execute on function api.asistencia_regularizar(uuid, uuid, date, text, text, text) to authenticated;
grant execute on function api.asistencia_confirmar_presencia(uuid, uuid, date, text) to authenticated;
grant execute on function api.asistencia_anular_ingreso(uuid, uuid, text) to authenticated;
grant execute on function api.asistencia_dia_estudiante(uuid, date) to authenticated;
grant execute on function api.justificaciones_del_estudiante(uuid) to authenticated;
