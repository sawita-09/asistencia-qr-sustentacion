-- =============================================================================
-- Asistencia: hechos, estado diario e ingreso/salida (Corte 1)
-- Requisitos: RF-ASI-01 a RF-ASI-07, RF-QR-05, invariantes 3, 4, 5, 6 ·
--             Base Maestra §6.6, §7.1, §7.4, §7.5, §7.6, §9.5, §10 · ADR-03,
--             ADR-06, ADR-07 · escenarios E-09, E-10, E-11, E-12
-- Qué hace:
--   - app.hecho_asistencia: cada ingreso o salida (QR o manual) con sus horas
--     observada y de registro separadas (invariante 5), actor, operation_id
--     único y la asignación y el horario aplicados. Índice único parcial: un
--     INGRESO o PRESENCIA_CONFIRMADA por estudiante y fecha (invariante 3).
--   - app.estado_diario (+ historial solo de inserciones): clasificación
--     vigente del día. app.recalcular_estado_diario(estudiante, fecha) es la
--     ÚNICA función que la calcula (§7.5): ingreso físico (QR según horario,
--     manual según lo que eligió el auxiliar) > F derivada del cierre >
--     pendiente. Las justificaciones y regularizaciones (C2) se añadirán aquí.
--   - RPC: ingreso QR (ventana [apertura, límite_QR), hora del servidor,
--     duplicado informado sin cambios, «ya registrado manualmente»), ingreso
--     manual (clasificación elegida siempre, hora real opcional, motivo
--     opcional), salida QR (ventana [salida_regular, fin_salida)) y salida
--     manual (fuera de ventana, con motivo obligatorio, RF-ASI-07 en C1).
--   - Concurrencia: bloqueo consultivo por estudiante y fecha; dos laptops que
--     escanean al mismo alumno dejan un ingreso y un «duplicado» (E-10).
-- Reversión:  no aplica (estructura nueva).
-- =============================================================================

create table app.motivo_registro_manual (
  codigo  text primary key,
  nombre  text not null
);
alter table app.motivo_registro_manual enable row level security;
insert into app.motivo_registro_manual (codigo, nombre) values
  ('OLVIDO_CARNET', 'Olvidó el carnet'),
  ('CARNET_DANADO', 'Carnet dañado o ilegible'),
  ('FALLA_LECTOR', 'Falla de la cámara o del lector'),
  ('CARGA_CONTINGENCIA', 'Carga de contingencia (registro en papel)'),
  ('OTRO', 'Otro');

create table app.hecho_asistencia (
  id                    uuid primary key default gen_random_uuid(),
  estudiante_id         uuid not null references app.estudiante (id) on delete restrict,
  fecha                 date not null,
  tipo                  text not null,
  origen                text not null,
  hora_observada        time,
  registrada_en         timestamptz not null default clock_timestamp(),
  clasificacion         text,
  motivo_codigo         text references app.motivo_registro_manual (codigo),
  nota                  text,
  motivo                text,
  actor_id              uuid,
  operation_id          uuid not null unique,
  credencial_id         uuid references app.credencial (id) on delete restrict,
  asignacion_id         uuid not null references app.asignacion_estudiante (id) on delete restrict,
  aula_id               uuid not null references app.aula (id) on delete restrict,
  horario_version_id    uuid references app.horario_version (id) on delete restrict,
  horario_excepcion_id  uuid references app.horario_excepcion (id) on delete restrict,
  relacionado_id        uuid references app.hecho_asistencia (id) on delete restrict,
  constraint hecho_tipo_valido check (tipo in (
    'INGRESO', 'PRESENCIA_CONFIRMADA', 'SALIDA_REGULAR', 'SALIDA_MANUAL', 'SALIDA_ANTICIPADA',
    'SALIDA_TEMPORAL', 'RETORNO', 'REINGRESO', 'SALIDA_AUTOMATICA', 'CONFIRMACION_SALIDA')),
  constraint hecho_origen_valido check (origen in ('QR', 'MANUAL', 'SISTEMA')),
  constraint hecho_clasificacion_valida check (
    (tipo = 'INGRESO' and clasificacion in ('PUNTUAL', 'TARDANZA'))
    or (tipo <> 'INGRESO' and clasificacion is null)),
  constraint hecho_qr_con_hora check (origen <> 'QR' or hora_observada is not null),
  constraint hecho_qr_con_credencial check (origen <> 'QR' or credencial_id is not null),
  constraint hecho_nota_valida check (nota is null or char_length(nota) <= 300)
);
comment on table app.hecho_asistencia is
  'Hechos de asistencia (Base §10, ADR-06). hora_observada = hora real (null = desconocida); '
  'registrada_en = cuándo se registró. Nunca se inventa una hora (invariante 5).';
alter table app.hecho_asistencia enable row level security;
create unique index hecho_un_ingreso_por_dia on app.hecho_asistencia (estudiante_id, fecha)
  where tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA');
create index hecho_aula_fecha_idx on app.hecho_asistencia (aula_id, fecha);
create index hecho_estudiante_fecha_idx on app.hecho_asistencia (estudiante_id, fecha);

create table app.cierre_diario (
  id              uuid primary key default gen_random_uuid(),
  aula_id         uuid not null references app.aula (id) on delete restrict,
  fecha           date not null,
  modalidad       text not null,
  responsable_id  uuid,
  proceso         text,
  hora_prevista   timestamptz,
  hora_efectiva   timestamptz not null default clock_timestamp(),
  faltas          integer not null default 0,
  presentes       integer not null default 0,
  deshecho_en     timestamptz,
  deshecho_por    uuid,
  motivo_deshacer text,
  constraint cierre_modalidad_valida check (modalidad in ('MANUAL', 'AUTOMATICO')),
  constraint cierre_responsable_coherente check (
    (modalidad = 'MANUAL' and responsable_id is not null) or (modalidad = 'AUTOMATICO' and proceso is not null))
);
comment on table app.cierre_diario is
  'Cierre del ingreso por aula y fecha (Base §7.7). Convierte en F a quienes no tienen ingreso. Deshacer: C2.';
alter table app.cierre_diario enable row level security;
create unique index cierre_diario_vigente_unico on app.cierre_diario (aula_id, fecha) where deshecho_en is null;

create table app.estado_diario (
  estudiante_id         uuid not null references app.estudiante (id) on delete restrict,
  fecha                 date not null,
  asignacion_id         uuid not null references app.asignacion_estudiante (id) on delete restrict,
  aula_id               uuid not null references app.aula (id) on delete restrict,
  resultado_base        text not null,
  origen                text not null,
  hecho_id              uuid references app.hecho_asistencia (id) on delete restrict,
  cierre_id             uuid references app.cierre_diario (id) on delete restrict,
  horario_version_id    uuid references app.horario_version (id) on delete restrict,
  horario_excepcion_id  uuid references app.horario_excepcion (id) on delete restrict,
  justificacion_id      uuid,
  clasificacion_final   text not null,
  actualizado_en        timestamptz not null default clock_timestamp(),
  primary key (estudiante_id, fecha),
  constraint estado_resultado_valido check (resultado_base in ('PUNTUAL', 'TARDANZA', 'FALTA', 'PENDIENTE_PUNTUALIDAD')),
  constraint estado_origen_valido check (origen in ('QR', 'MANUAL', 'PRESENCIA', 'REGULARIZACION', 'CIERRE')),
  constraint estado_final_valido check (clasificacion_final in (
    'PUNTUAL', 'TARDANZA', 'FALTA', 'JUSTIFICADA', 'TARDANZA_JUSTIFICADA', 'PENDIENTE'))
);
comment on table app.estado_diario is
  'Clasificación vigente de un estudiante en una fecha (Base §7.5). La escribe solo app.recalcular_estado_diario.';
alter table app.estado_diario enable row level security;
create index estado_diario_aula_fecha_idx on app.estado_diario (aula_id, fecha);

create table app.estado_diario_historial (
  id                   bigint generated always as identity primary key,
  estudiante_id        uuid not null,
  fecha                date not null,
  resultado_base       text,
  origen               text,
  clasificacion_final  text,
  hecho_id             uuid,
  cierre_id            uuid,
  registrado_en        timestamptz not null default clock_timestamp()
);
comment on table app.estado_diario_historial is 'Cada recálculo del estado diario (solo inserciones).';
alter table app.estado_diario_historial enable row level security;
create index estado_historial_idx on app.estado_diario_historial (estudiante_id, fecha);

-- -----------------------------------------------------------------------------
-- Núcleo
-- -----------------------------------------------------------------------------
create function app.bloquear_estudiante_fecha(p_estudiante_id uuid, p_fecha date)
returns void
language sql
set search_path = ''
as $$
  select pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_estudiante_id::text || '|' || p_fecha::text, 7));
$$;

-- La única función que decide la clasificación de un estudiante en una fecha (§7.5, §9.4).
create function app.recalcular_estado_diario(p_estudiante_id uuid, p_fecha date)
returns app.estado_diario
language plpgsql
set search_path = ''
as $$
declare
  v_asignacion app.asignacion_estudiante;
  v_ingreso app.hecho_asistencia;
  v_cierre app.cierre_diario;
  v_estado app.estado_diario;
  v_base text;
  v_origen text;
begin
  perform app.bloquear_estudiante_fecha(p_estudiante_id, p_fecha);
  v_asignacion := app.asignacion_en_fecha(p_estudiante_id, p_fecha);

  select * into v_ingreso from app.hecho_asistencia
   where estudiante_id = p_estudiante_id and fecha = p_fecha
     and tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA');
  if v_asignacion.id is not null then
    select * into v_cierre from app.cierre_diario
     where aula_id = v_asignacion.aula_id and fecha = p_fecha and deshecho_en is null;
  end if;

  if v_ingreso.id is not null then
    -- 1–2. Ingreso físico (QR según horario; manual según lo que eligió el auxiliar).
    v_base := coalesce(v_ingreso.clasificacion, 'PENDIENTE_PUNTUALIDAD');
    v_origen := case when v_ingreso.tipo = 'PRESENCIA_CONFIRMADA' then 'PRESENCIA' else v_ingreso.origen end;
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

  insert into app.estado_diario (estudiante_id, fecha, asignacion_id, aula_id, resultado_base, origen,
    hecho_id, cierre_id, horario_version_id, horario_excepcion_id, clasificacion_final)
  values (p_estudiante_id, p_fecha, coalesce(v_ingreso.asignacion_id, v_asignacion.id),
    coalesce(v_ingreso.aula_id, v_asignacion.aula_id), v_base, v_origen,
    v_ingreso.id, case when v_ingreso.id is null then v_cierre.id end,
    v_ingreso.horario_version_id, v_ingreso.horario_excepcion_id,
    case v_base when 'PENDIENTE_PUNTUALIDAD' then 'PENDIENTE' else v_base end)
  on conflict (estudiante_id, fecha) do update
    set asignacion_id = excluded.asignacion_id, aula_id = excluded.aula_id,
        resultado_base = excluded.resultado_base, origen = excluded.origen,
        hecho_id = excluded.hecho_id, cierre_id = excluded.cierre_id,
        horario_version_id = excluded.horario_version_id,
        horario_excepcion_id = excluded.horario_excepcion_id,
        clasificacion_final = excluded.clasificacion_final,
        actualizado_en = clock_timestamp()
  returning * into v_estado;

  insert into app.estado_diario_historial (estudiante_id, fecha, resultado_base, origen, clasificacion_final, hecho_id, cierre_id)
  values (p_estudiante_id, p_fecha, v_estado.resultado_base, v_estado.origen, v_estado.clasificacion_final,
          v_estado.hecho_id, v_estado.cierre_id);
  return v_estado;
end;
$$;

-- Horario que rige para un comando (tipo compuesto para usarlo desde PL/pgSQL).
create type app.horario_aplicado as (
  origen text, version_id uuid, excepcion_id uuid,
  apertura time, entrada time, tolerancia_minutos integer, limite_qr time, salida_regular time, fin_salida time
);

-- Asignación del estudiante en la fecha; exige que el día sea lectivo para su aula.
create function app.asignacion_lectiva_o_error(p_estudiante_id uuid, p_fecha date)
returns app.asignacion_estudiante
language plpgsql
set search_path = ''
as $$
declare
  v_asignacion app.asignacion_estudiante;
  v_dia record;
begin
  v_asignacion := app.asignacion_en_fecha(p_estudiante_id, p_fecha);
  if v_asignacion.id is null then
    perform app.lanzar('sin_asignacion', 'El estudiante no tiene aula asignada en esa fecha: no se le exige asistencia.', 409);
  end if;
  select * into v_dia from app.dia_escolar(v_asignacion.aula_id, p_fecha);
  if not v_dia.lectivo then
    perform app.lanzar('dia_no_lectivo', 'Ese día no es lectivo para el aula del estudiante.', 409);
  end if;
  return v_asignacion;
end;
$$;

create function app.horario_o_error(p_aula_id uuid, p_fecha date, p_instante timestamptz)
returns app.horario_aplicado
language plpgsql
set search_path = ''
as $$
declare
  v_h app.horario_aplicado;
begin
  select origen, version_id, excepcion_id, apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida
    into v_h from app.horario_efectivo(p_aula_id, p_fecha, p_instante);
  if v_h.origen is null or v_h.origen = 'SIN_HORARIO' then
    perform app.lanzar('sin_horario', 'No hay horario configurado: configúralo en Horarios antes de registrar asistencia.', 409);
  end if;
  return v_h;
end;
$$;

create function app.credencial_por_token(p_token text)
returns app.credencial
language plpgsql
set search_path = ''
as $$
declare
  v_token text := pg_catalog.upper(pg_catalog.regexp_replace(coalesce(p_token, ''), '\s', '', 'g'));
  v_cred app.credencial;
begin
  if v_token !~ '^[A-Z0-9]{20,64}$' then
    perform app.lanzar('credencial_desconocida', 'El código QR no corresponde a ningún carnet.', 404);
  end if;
  select * into v_cred from app.credencial
   where token_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')), 'hex');
  if not found then
    perform app.lanzar('credencial_desconocida', 'El código QR no corresponde a ningún carnet.', 404);
  end if;
  if v_cred.estado <> 'ACTIVA' then
    perform app.lanzar('credencial_revocada', 'Este carnet fue repuesto y ya no es válido.', 409);
  end if;
  return v_cred;
end;
$$;

create function app.resumen_hecho(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', h.id, 'tipo', h.tipo, 'origen', h.origen, 'fecha', h.fecha,
    'hora_observada', h.hora_observada, 'registrada_en', h.registrada_en,
    'clasificacion', h.clasificacion, 'motivo_codigo', h.motivo_codigo, 'nota', h.nota, 'motivo', h.motivo,
    'aula_id', h.aula_id, 'aula', app.nombre_aula(x.grado, x.seccion))
  from app.hecho_asistencia h join app.aula x on x.id = h.aula_id where h.id = p_id;
$$;

-- Resultado que ve el auxiliar en cada escaneo (RF-ASI-02): nombre, ID, aula y clasificación.
create function app.resultado_asistencia(p_resultado text, p_estudiante_id uuid, p_hecho_id uuid, p_fecha date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'resultado', p_resultado,
    'fecha', p_fecha,
    'estudiante', app.resumen_estudiante(p_estudiante_id, false, p_fecha),
    'hecho', app.resumen_hecho(p_hecho_id),
    'estado', (select jsonb_build_object('resultado_base', e.resultado_base, 'origen', e.origen,
                                         'clasificacion_final', e.clasificacion_final)
                 from app.estado_diario e where e.estudiante_id = p_estudiante_id and e.fecha = p_fecha));
$$;

-- -----------------------------------------------------------------------------
-- Ingreso QR (RF-ASI-03, RF-ASI-05, RF-ASI-06)
-- -----------------------------------------------------------------------------
create function api.asistencia_ingreso_qr(p_operation_id uuid, p_token text)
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
  select * into v_existente from app.hecho_asistencia
   where estudiante_id = v_cred.estudiante_id and fecha = v_fecha and tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA');
  if found then
    -- Escaneo repetido (misma o distinta laptop): se informa y no cambia nada (RF-QR-05, §7.5).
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

  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, clasificacion, actor_id,
    operation_id, credencial_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id)
  values (v_cred.estudiante_id, v_fecha, 'INGRESO', 'QR', v_hora, v_clasificacion, v_actor.id,
    p_operation_id, v_cred.id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id)
  returning id into v_hecho_id;

  perform app.recalcular_estado_diario(v_cred.estudiante_id, v_fecha);
  perform app.auditar('asistencia.ingreso', 'hecho_asistencia', v_hecho_id::text, null, app.resumen_hecho(v_hecho_id));
  v_resultado := app.resultado_asistencia('CONFIRMADO', v_cred.estudiante_id, v_hecho_id, v_fecha);
  perform app.idempotencia_registrar(p_operation_id, 'asistencia.ingreso_qr', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Ingreso manual (RF-ASI-04, §7.6): el auxiliar elige siempre la clasificación.
-- -----------------------------------------------------------------------------
create function api.asistencia_ingreso_manual(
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
  if exists (select 1 from app.hecho_asistencia where estudiante_id = p_estudiante_id and fecha = v_fecha
              and tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA')) then
    perform app.lanzar('ingreso_ya_registrado', 'El estudiante ya tiene un ingreso registrado ese día.', 409);
  end if;
  v_asig := app.asignacion_lectiva_o_error(p_estudiante_id, v_fecha);
  v_h := app.horario_o_error(v_asig.aula_id, v_fecha, v_ahora);

  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, clasificacion, motivo_codigo, nota,
    actor_id, operation_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id)
  values (p_estudiante_id, v_fecha, 'INGRESO', 'MANUAL', p_hora_observada, p_clasificacion, p_motivo_codigo, v_nota,
    v_actor.id, p_operation_id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id)
  returning id into v_hecho_id;

  perform app.recalcular_estado_diario(p_estudiante_id, v_fecha);
  perform app.auditar('asistencia.ingreso_manual', 'hecho_asistencia', v_hecho_id::text, null, app.resumen_hecho(v_hecho_id));
  v_resultado := app.resultado_asistencia('CONFIRMADO', p_estudiante_id, v_hecho_id, v_fecha);
  perform app.idempotencia_registrar(p_operation_id, 'asistencia.ingreso_manual', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Salida (RF-ASI-07). En C1 una salida por día: regular dentro de la ventana;
-- fuera de ella solo manual con motivo (convertible en E2).
-- -----------------------------------------------------------------------------
create function app.registrar_salida(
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
  v_h := app.horario_o_error(v_asig.aula_id, p_fecha, v_ahora);
  select * into v_salida from app.hecho_asistencia
   where estudiante_id = p_estudiante_id and fecha = p_fecha and tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL');
  if found then
    if p_origen = 'QR' then
      v_resultado := app.resultado_asistencia('DUPLICADO', p_estudiante_id, v_salida.id, p_fecha);
      perform app.idempotencia_registrar(p_operation_id, p_comando, p_contenido, v_resultado);
      return v_resultado;
    end if;
    perform app.lanzar('salida_ya_registrada', 'El estudiante ya tiene una salida registrada ese día.', 409);
  end if;
  select * into v_ingreso from app.hecho_asistencia
   where estudiante_id = p_estudiante_id and fecha = p_fecha and tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA');
  if not found then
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

create function api.asistencia_salida_qr(p_operation_id uuid, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_cred app.credencial;
  v_ahora timestamptz := clock_timestamp();
  v_contenido jsonb;
  v_previo jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_cred := app.credencial_por_token(p_token);
  v_contenido := jsonb_build_object('credencial_id', v_cred.id, 'operacion', 'salida_qr');
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asistencia.salida_qr', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  return app.registrar_salida(p_operation_id, v_actor, v_cred.estudiante_id, app.fecha_escolar(v_ahora), 'QR',
    v_cred.id, app.hora_escolar(v_ahora), null, 'asistencia.salida_qr', v_contenido);
end;
$$;

create function api.asistencia_salida_manual(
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
  return app.registrar_salida(p_operation_id, v_actor, p_estudiante_id, v_fecha, 'MANUAL', null,
    p_hora_observada, p_motivo, 'asistencia.salida_manual', v_contenido);
end;
$$;

create function api.motivos_registro_manual()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(null, false);
  return (select jsonb_agg(jsonb_build_object('codigo', codigo, 'nombre', nombre) order by codigo) from app.motivo_registro_manual);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on table app.motivo_registro_manual, app.hecho_asistencia, app.cierre_diario, app.estado_diario, app.estado_diario_historial
  from public, anon, authenticated, service_role;
revoke all on function app.bloquear_estudiante_fecha(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.recalcular_estado_diario(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.asignacion_lectiva_o_error(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.horario_o_error(uuid, date, timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.credencial_por_token(text) from public, anon, authenticated, service_role;
revoke all on function app.resumen_hecho(uuid) from public, anon, authenticated, service_role;
revoke all on function app.resultado_asistencia(text, uuid, uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.registrar_salida(uuid, app.cuenta, uuid, date, text, uuid, time, text, text, jsonb) from public, anon, authenticated, service_role;
revoke all on function api.asistencia_ingreso_qr(uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.asistencia_ingreso_manual(uuid, uuid, date, text, time, text, text) from public, anon, authenticated, service_role;
revoke all on function api.asistencia_salida_qr(uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.asistencia_salida_manual(uuid, uuid, date, time, text) from public, anon, authenticated, service_role;
revoke all on function api.motivos_registro_manual() from public, anon, authenticated, service_role;
grant execute on function api.asistencia_ingreso_qr(uuid, text) to authenticated;
grant execute on function api.asistencia_ingreso_manual(uuid, uuid, date, text, time, text, text) to authenticated;
grant execute on function api.asistencia_salida_qr(uuid, text) to authenticated;
grant execute on function api.asistencia_salida_manual(uuid, uuid, date, time, text) to authenticated;
grant execute on function api.motivos_registro_manual() to authenticated;
