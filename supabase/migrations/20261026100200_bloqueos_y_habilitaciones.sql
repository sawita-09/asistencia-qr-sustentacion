-- =============================================================================
-- Bloqueos administrativos y habilitaciones excepcionales
-- Requisitos: RF-ORG-06, RF-ORG-07, invariantes 7, 10 · Base Maestra §5, §7.2,
--             §7.4 · matriz: solo el administrador los gestiona
-- Qué hace:
--   - app.bloqueo: operación (INGRESO, SALIDA, RETORNO) × medio (QR, MANUAL,
--     AMBOS) × alcance (INSTITUCION, GRADO, AULA) × vigencia inmediata o
--     programada [desde, hasta) (hasta nulo = hasta que se termine). Siempre
--     prevalece (§7.2): el comando se rechaza con 409 operacion_bloqueada. No
--     bloquea consultas. RETORNO se aplicará con los movimientos de E2.
--   - app.habilitacion: solo amplía la ventana horaria (ingreso QR y salida)
--     durante [desde, hasta) en días lectivos; nunca anula un bloqueo ni hace
--     lectivo un día que no lo es (para eso, una jornada especial). El hecho
--     guarda la habilitación aplicada. El ingreso QR habilitado se clasifica
--     según el horario (después de entrada + tolerancia, tardanza).
--   - RPC del administrador para crear y terminar o anular; consultas para el
--     administrador y el auxiliar (que necesita saber por qué se rechaza algo).
-- Reversión:  no aplica (estructura nueva; las funciones de las migraciones
--             anteriores se reemplazan con la misma firma).
-- =============================================================================

create table app.bloqueo (
  id              uuid primary key default gen_random_uuid(),
  operacion       text not null,
  medio           text not null,
  alcance         text not null,
  grado           smallint references app.grado (numero),
  aula_id         uuid references app.aula (id) on delete restrict,
  desde           timestamptz not null,
  hasta           timestamptz,
  motivo          text not null,
  creado_por      uuid not null,
  creado_en       timestamptz not null default clock_timestamp(),
  terminado_en    timestamptz,
  terminado_por   uuid,
  motivo_termino  text,
  constraint bloqueo_operacion_valida check (operacion in ('INGRESO', 'SALIDA', 'RETORNO')),
  constraint bloqueo_medio_valido check (medio in ('QR', 'MANUAL', 'AMBOS')),
  constraint bloqueo_alcance_valido check (alcance in ('INSTITUCION', 'GRADO', 'AULA')),
  constraint bloqueo_objetivo_coherente check (
    (alcance = 'INSTITUCION' and grado is null and aula_id is null)
    or (alcance = 'GRADO' and grado is not null and aula_id is null)
    or (alcance = 'AULA' and aula_id is not null and grado is null)),
  constraint bloqueo_rango_valido check (hasta is null or hasta > desde),
  constraint bloqueo_termino_coherente check ((terminado_en is null) = (motivo_termino is null))
);
comment on table app.bloqueo is
  'Bloqueo administrativo de una operación (Base RF-ORG-06). Prevalece sobre calendario, horario y habilitaciones.';
alter table app.bloqueo enable row level security;
create index bloqueo_vigencia_idx on app.bloqueo (desde) where terminado_en is null;

create table app.habilitacion (
  id              uuid primary key default gen_random_uuid(),
  operacion       text not null,
  medio           text not null,
  alcance         text not null,
  grado           smallint references app.grado (numero),
  aula_id         uuid references app.aula (id) on delete restrict,
  desde           timestamptz not null,
  hasta           timestamptz not null,
  motivo          text not null,
  creada_por      uuid not null,
  creada_en       timestamptz not null default clock_timestamp(),
  anulada_en      timestamptz,
  anulada_por     uuid,
  motivo_anulacion text,
  constraint habilitacion_operacion_valida check (operacion in ('INGRESO', 'SALIDA')),
  constraint habilitacion_medio_valido check (medio in ('QR', 'MANUAL', 'AMBOS')),
  constraint habilitacion_alcance_valido check (alcance in ('INSTITUCION', 'GRADO', 'AULA')),
  constraint habilitacion_objetivo_coherente check (
    (alcance = 'INSTITUCION' and grado is null and aula_id is null)
    or (alcance = 'GRADO' and grado is not null and aula_id is null)
    or (alcance = 'AULA' and aula_id is not null and grado is null)),
  constraint habilitacion_rango_valido check (hasta > desde),
  constraint habilitacion_anulacion_coherente check ((anulada_en is null) = (motivo_anulacion is null))
);
comment on table app.habilitacion is
  'Habilitación excepcional (Base RF-ORG-07): solo amplía la ventana horaria en días lectivos; nunca anula un bloqueo.';
alter table app.habilitacion enable row level security;

alter table app.hecho_asistencia
  add column habilitacion_id uuid references app.habilitacion (id) on delete restrict;

-- ¿El alcance (institución, grado o aula) abarca el aula?
create function app.alcance_abarca_aula(p_alcance text, p_grado smallint, p_aula_objetivo uuid, p_aula_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_alcance = 'INSTITUCION'
      or (p_alcance = 'AULA' and p_aula_objetivo = p_aula_id)
      or (p_alcance = 'GRADO' and exists (select 1 from app.aula x where x.id = p_aula_id and x.grado = p_grado));
$$;

create function app.bloqueo_vigente(p_aula_id uuid, p_operacion text, p_medio text, p_instante timestamptz)
returns app.bloqueo
language sql
stable
set search_path = ''
as $$
  select * from app.bloqueo b
   where b.operacion = p_operacion and b.medio in (p_medio, 'AMBOS')
     and b.desde <= p_instante and (b.hasta is null or p_instante < b.hasta)
     and (b.terminado_en is null or p_instante < b.terminado_en)
     and app.alcance_abarca_aula(b.alcance, b.grado, b.aula_id, p_aula_id)
   order by b.desde
   limit 1;
$$;

-- RF-ORG-06: el bloqueo siempre prevalece (§7.2).
create function app.exigir_no_bloqueado(p_aula_id uuid, p_operacion text, p_medio text, p_instante timestamptz)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_bloqueo app.bloqueo := app.bloqueo_vigente(p_aula_id, p_operacion, p_medio, p_instante);
begin
  if v_bloqueo.id is not null then
    perform app.lanzar('operacion_bloqueada',
      'Operación bloqueada por la administración: ' || v_bloqueo.motivo, 409);
  end if;
end;
$$;

create function app.habilitacion_vigente(p_aula_id uuid, p_operacion text, p_medio text, p_instante timestamptz)
returns uuid
language sql
stable
set search_path = ''
as $$
  select h.id from app.habilitacion h
   where h.operacion = p_operacion and h.medio in (p_medio, 'AMBOS') and h.anulada_en is null
     and h.desde <= p_instante and p_instante < h.hasta
     and app.alcance_abarca_aula(h.alcance, h.grado, h.aula_id, p_aula_id)
   order by h.desde
   limit 1;
$$;

-- Validación común de operación, medio, alcance y fechas.
create function app.validar_regla_operativa(
  p_tipo text,
  p_operacion text,
  p_medio text,
  p_alcance text,
  p_grado integer,
  p_aula_id uuid,
  p_desde timestamptz,
  p_hasta timestamptz
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_operacion is null or p_operacion not in ('INGRESO', 'SALIDA', 'RETORNO')
     or (p_tipo = 'HABILITACION' and p_operacion = 'RETORNO') then
    perform app.lanzar('operacion_invalida',
      case when p_tipo = 'HABILITACION' then 'La operación debe ser INGRESO o SALIDA.'
           else 'La operación debe ser INGRESO, SALIDA o RETORNO.' end, 422);
  end if;
  if p_medio is null or p_medio not in ('QR', 'MANUAL', 'AMBOS') then
    perform app.lanzar('medio_invalido', 'El medio debe ser QR, MANUAL o AMBOS.', 422);
  end if;
  if p_alcance is null or p_alcance not in ('INSTITUCION', 'GRADO', 'AULA') then
    perform app.lanzar('alcance_invalido', 'El alcance debe ser INSTITUCION, GRADO o AULA.', 422);
  end if;
  if p_alcance = 'GRADO' and (p_grado is null or not exists (select 1 from app.grado where numero = p_grado)) then
    perform app.lanzar('grado_invalido', 'El grado debe estar entre 1 y 5.', 422);
  end if;
  if p_alcance = 'AULA' then
    perform app.aula_o_error(p_aula_id);
  end if;
  if p_desde < clock_timestamp() - interval '5 minutes' then
    perform app.lanzar('inicio_pasado', 'El inicio no puede estar en el pasado: rige desde ahora o desde una hora futura.', 422);
  end if;
  if p_hasta is not null and p_hasta <= p_desde then
    perform app.lanzar('rango_invalido', 'El fin debe ser posterior al inicio.', 422);
  end if;
end;
$$;

create function app.resumen_bloqueo(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', b.id, 'operacion', b.operacion, 'medio', b.medio, 'alcance', b.alcance, 'grado', b.grado,
    'aula_id', b.aula_id, 'aula', case when b.aula_id is null then null else app.nombre_aula(x.grado, x.seccion) end,
    'desde', b.desde, 'hasta', b.hasta, 'motivo', b.motivo,
    'creado_en', b.creado_en, 'creado_por', app.nombre_cuenta(b.creado_por),
    'terminado_en', b.terminado_en, 'motivo_termino', b.motivo_termino)
  from app.bloqueo b left join app.aula x on x.id = b.aula_id where b.id = p_id;
$$;

create function app.resumen_habilitacion(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', h.id, 'operacion', h.operacion, 'medio', h.medio, 'alcance', h.alcance, 'grado', h.grado,
    'aula_id', h.aula_id, 'aula', case when h.aula_id is null then null else app.nombre_aula(x.grado, x.seccion) end,
    'desde', h.desde, 'hasta', h.hasta, 'motivo', h.motivo,
    'creado_en', h.creada_en, 'creado_por', app.nombre_cuenta(h.creada_por),
    'terminado_en', h.anulada_en, 'motivo_termino', h.motivo_anulacion)
  from app.habilitacion h left join app.aula x on x.id = h.aula_id where h.id = p_id;
$$;

-- -----------------------------------------------------------------------------
-- Comandos (solo ADMIN)
-- -----------------------------------------------------------------------------
create function api.bloqueo_crear(
  p_operation_id uuid,
  p_operacion text,
  p_medio text,
  p_alcance text,
  p_grado integer,
  p_aula_id uuid,
  p_desde timestamptz,
  p_hasta timestamptz,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_desde timestamptz := coalesce(p_desde, clock_timestamp());
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('operacion', p_operacion, 'medio', p_medio, 'alcance', p_alcance,
    'grado', p_grado, 'aula_id', p_aula_id, 'desde', p_desde, 'hasta', p_hasta, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'bloqueo.crear', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  perform app.validar_regla_operativa('BLOQUEO', p_operacion, p_medio, p_alcance, p_grado, p_aula_id, v_desde, p_hasta);

  insert into app.bloqueo (operacion, medio, alcance, grado, aula_id, desde, hasta, motivo, creado_por)
  values (p_operacion, p_medio, p_alcance,
          case when p_alcance = 'GRADO' then p_grado end, case when p_alcance = 'AULA' then p_aula_id end,
          v_desde, p_hasta, v_motivo, v_actor.id)
  returning id into v_id;
  perform app.auditar('bloqueo.crear', 'bloqueo', v_id::text, null, app.resumen_bloqueo(v_id), v_motivo);
  v_resultado := app.resumen_bloqueo(v_id);
  perform app.idempotencia_registrar(p_operation_id, 'bloqueo.crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- Termina un bloqueo ahora (o lo cancela antes de empezar).
create function api.bloqueo_terminar(p_operation_id uuid, p_bloqueo_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_b app.bloqueo;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('bloqueo_id', p_bloqueo_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'bloqueo.terminar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  select * into v_b from app.bloqueo where id = p_bloqueo_id for update;
  if not found then
    perform app.lanzar('bloqueo_no_encontrado', 'El bloqueo no existe.', 404);
  end if;
  if v_b.terminado_en is not null or (v_b.hasta is not null and v_b.hasta <= clock_timestamp()) then
    perform app.lanzar('bloqueo_terminado', 'Ese bloqueo ya terminó.', 409);
  end if;
  v_antes := app.resumen_bloqueo(v_b.id);
  update app.bloqueo set terminado_en = clock_timestamp(), terminado_por = v_actor.id, motivo_termino = v_motivo
   where id = v_b.id;
  perform app.auditar('bloqueo.terminar', 'bloqueo', v_b.id::text, v_antes, app.resumen_bloqueo(v_b.id), v_motivo);
  v_resultado := app.resumen_bloqueo(v_b.id);
  perform app.idempotencia_registrar(p_operation_id, 'bloqueo.terminar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.habilitacion_crear(
  p_operation_id uuid,
  p_operacion text,
  p_medio text,
  p_alcance text,
  p_grado integer,
  p_aula_id uuid,
  p_desde timestamptz,
  p_hasta timestamptz,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_desde timestamptz := coalesce(p_desde, clock_timestamp());
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('operacion', p_operacion, 'medio', p_medio, 'alcance', p_alcance,
    'grado', p_grado, 'aula_id', p_aula_id, 'desde', p_desde, 'hasta', p_hasta, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'habilitacion.crear', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  if p_hasta is null then
    perform app.lanzar('fin_requerido', 'Indica hasta cuándo rige la habilitación.', 422);
  end if;
  perform app.validar_regla_operativa('HABILITACION', p_operacion, p_medio, p_alcance, p_grado, p_aula_id, v_desde, p_hasta);

  insert into app.habilitacion (operacion, medio, alcance, grado, aula_id, desde, hasta, motivo, creada_por)
  values (p_operacion, p_medio, p_alcance,
          case when p_alcance = 'GRADO' then p_grado end, case when p_alcance = 'AULA' then p_aula_id end,
          v_desde, p_hasta, v_motivo, v_actor.id)
  returning id into v_id;
  perform app.auditar('habilitacion.crear', 'habilitacion', v_id::text, null, app.resumen_habilitacion(v_id), v_motivo);
  v_resultado := app.resumen_habilitacion(v_id);
  perform app.idempotencia_registrar(p_operation_id, 'habilitacion.crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.habilitacion_anular(p_operation_id uuid, p_habilitacion_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_h app.habilitacion;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('habilitacion_id', p_habilitacion_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'habilitacion.anular', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  select * into v_h from app.habilitacion where id = p_habilitacion_id for update;
  if not found then
    perform app.lanzar('habilitacion_no_encontrada', 'La habilitación no existe.', 404);
  end if;
  if v_h.anulada_en is not null or v_h.hasta <= clock_timestamp() then
    perform app.lanzar('habilitacion_terminada', 'Esa habilitación ya terminó.', 409);
  end if;
  v_antes := app.resumen_habilitacion(v_h.id);
  update app.habilitacion set anulada_en = clock_timestamp(), anulada_por = v_actor.id, motivo_anulacion = v_motivo
   where id = v_h.id;
  perform app.auditar('habilitacion.anular', 'habilitacion', v_h.id::text, v_antes, app.resumen_habilitacion(v_h.id), v_motivo);
  v_resultado := app.resumen_habilitacion(v_h.id);
  perform app.idempotencia_registrar(p_operation_id, 'habilitacion.anular', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- Vigentes y futuros primero; los terminados de los últimos 30 días después.
create function api.reglas_operativas_listar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz := clock_timestamp();
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  return jsonb_build_object(
    'generado_en', v_ahora,
    'bloqueos', coalesce((select jsonb_agg(app.resumen_bloqueo(b.id) order by b.desde desc) from app.bloqueo b
                           where coalesce(b.terminado_en, b.hasta, 'infinity'::timestamptz) > v_ahora - interval '30 days'), '[]'::jsonb),
    'habilitaciones', coalesce((select jsonb_agg(app.resumen_habilitacion(h.id) order by h.desde desc) from app.habilitacion h
                                 where coalesce(h.anulada_en, h.hasta) > v_ahora - interval '30 days'), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Ingresos y salidas: el bloqueo siempre prevalece; la habilitación amplía la ventana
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
  v_rechazo jsonb;
  v_habilitacion uuid;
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

  v_rechazo := app.rechazo_por_suspension(p_operation_id, 'asistencia.ingreso_qr', v_contenido, v_cred.estudiante_id, v_fecha);
  if v_rechazo is not null then
    return v_rechazo;
  end if;
  v_asig := app.asignacion_lectiva_o_error(v_cred.estudiante_id, v_fecha);
  perform app.exigir_no_bloqueado(v_asig.aula_id, 'INGRESO', 'QR', v_ahora);
  v_h := app.horario_o_error(v_asig.aula_id, v_fecha, v_ahora);
  if v_hora < v_h.apertura or v_hora >= v_h.limite_qr then
    -- Fuera de la ventana solo con una habilitación excepcional vigente (RF-ORG-07).
    v_habilitacion := app.habilitacion_vigente(v_asig.aula_id, 'INGRESO', 'QR', v_ahora);
  end if;
  if (v_hora < v_h.apertura or v_hora >= v_h.limite_qr) and v_habilitacion is null then
    perform app.lanzar('fuera_de_ventana',
      'El ingreso por QR solo se registra entre las ' || to_char(v_h.apertura, 'HH24:MI')
      || ' y las ' || to_char(v_h.limite_qr, 'HH24:MI') || '. Usa el registro manual.', 409);
  end if;
  v_clasificacion := case
    when v_hora <= v_h.entrada + make_interval(mins => v_h.tolerancia_minutos) then 'PUNTUAL'
    else 'TARDANZA' end;
  v_reemplaza_ausente := (app.regularizacion_vigente(v_cred.estudiante_id, v_fecha)).id is not null;

  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, clasificacion, actor_id,
    operation_id, credencial_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id, habilitacion_id)
  values (v_cred.estudiante_id, v_fecha, 'INGRESO', 'QR', v_hora, v_clasificacion, v_actor.id,
    p_operation_id, v_cred.id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id, v_habilitacion)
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
  v_habilitacion uuid;
  v_motivo text;
  v_hecho_id uuid;
  v_resultado jsonb;
begin
  perform app.bloquear_estudiante_fecha(p_estudiante_id, p_fecha);
  v_asig := app.asignacion_lectiva_o_error(p_estudiante_id, p_fecha);
  perform app.exigir_no_bloqueado(v_asig.aula_id, 'SALIDA', p_origen, v_ahora);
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

  -- Una habilitación vigente amplía la ventana de salida de hoy (RF-ORG-07).
  if p_fecha = app.fecha_escolar(v_ahora)
     and not (p_hora is not null and p_hora >= v_h.salida_regular and p_hora < v_h.fin_salida) then
    v_habilitacion := app.habilitacion_vigente(v_asig.aula_id, 'SALIDA', p_origen, v_ahora);
  end if;
  if (p_hora is not null and p_hora >= v_h.salida_regular and p_hora < v_h.fin_salida)
     or v_habilitacion is not null then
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
    credencial_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id, relacionado_id, habilitacion_id)
  values (p_estudiante_id, p_fecha, v_tipo, p_origen, p_hora, v_motivo, p_actor.id, p_operation_id,
    p_credencial_id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id, v_ingreso.id, v_habilitacion)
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
revoke all on table app.bloqueo, app.habilitacion from public, anon, authenticated, service_role;
revoke all on function app.alcance_abarca_aula(text, smallint, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function app.bloqueo_vigente(uuid, text, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.exigir_no_bloqueado(uuid, text, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.habilitacion_vigente(uuid, text, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.validar_regla_operativa(text, text, text, text, integer, uuid, timestamptz, timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.resumen_bloqueo(uuid) from public, anon, authenticated, service_role;
revoke all on function app.resumen_habilitacion(uuid) from public, anon, authenticated, service_role;
revoke all on function api.bloqueo_crear(uuid, text, text, text, integer, uuid, timestamptz, timestamptz, text) from public, anon, authenticated, service_role;
revoke all on function api.bloqueo_terminar(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.habilitacion_crear(uuid, text, text, text, integer, uuid, timestamptz, timestamptz, text) from public, anon, authenticated, service_role;
revoke all on function api.habilitacion_anular(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.reglas_operativas_listar() from public, anon, authenticated, service_role;
grant execute on function api.bloqueo_crear(uuid, text, text, text, integer, uuid, timestamptz, timestamptz, text) to authenticated;
grant execute on function api.bloqueo_terminar(uuid, uuid, text) to authenticated;
grant execute on function api.habilitacion_crear(uuid, text, text, text, integer, uuid, timestamptz, timestamptz, text) to authenticated;
grant execute on function api.habilitacion_anular(uuid, uuid, text) to authenticated;
grant execute on function api.reglas_operativas_listar() to authenticated;
