-- =============================================================================
-- Suspensiones individuales y deshacer el cierre diario
-- Requisitos: RF-SUS-01 a RF-SUS-04, RF-ASI-13, N-24, invariantes 6, 10, 11 ·
--             Base Maestra §5, §6.7, §7.5 · escenarios E-16 (deshacer), E-23
-- Qué hace:
--   - app.suspension: estudiante, rango de fechas, referencia y motivo. Es
--     distinta de un día sin clases: el día sigue siendo exigible (sin
--     ingreso: J con justificación, F sin ella, al cierre). Dos suspensiones
--     vigentes del mismo estudiante no se superponen.
--   - Bloquea el ingreso QR y manual: el intento se responde RECHAZADO con el
--     motivo, queda auditado y no crea asistencia. (Un error revertiría la
--     auditoría; por eso es un resultado y no un error, como prevé RF-ASI-05.)
--     También bloquea la presencia confirmada y la regularización de presencia.
--   - Solo el administrador la levanta (desde una fecha) o autoriza una
--     excepción: fechas en las que el estudiante sí puede ingresar (N-24).
--   - Una suspensión que abarca días con presencia ya registrada abre un caso
--     en revisión (SUSPENSION_RETROACTIVA) y no cambia nada.
--   - api.cierre_diario_deshacer (solo administrador, con motivo): el cierre
--     queda marcado como deshecho; solo las F y J derivadas de él vuelven a
--     pendiente (el recálculo lo decide). Después se puede volver a cerrar.
-- Reversión:  no aplica (estructura nueva; las funciones de la migración
--             anterior se reemplazan con la misma firma).
-- =============================================================================

create table app.suspension (
  id                     uuid primary key default gen_random_uuid(),
  estudiante_id          uuid not null references app.estudiante (id) on delete restrict,
  desde                  date not null,
  hasta                  date not null,
  referencia             text not null,
  motivo                 text not null,
  creada_por             uuid not null,
  creada_en              timestamptz not null default clock_timestamp(),
  levantada_desde        date,
  levantada_por          uuid,
  levantada_en           timestamptz,
  motivo_levantamiento   text,
  constraint suspension_rango_valido check (desde <= hasta and hasta - desde <= 366),
  constraint suspension_referencia_valida check (char_length(referencia) between 3 and 200),
  constraint suspension_levantamiento_coherente check (
    (levantada_desde is null and levantada_en is null and motivo_levantamiento is null)
    or (levantada_desde between desde and hasta + 1 and levantada_en is not null and motivo_levantamiento is not null))
);
comment on table app.suspension is
  'Suspensión individual autorizada por la institución (Base §6.7). Rige en [desde, hasta], hasta el levantamiento si lo hay.';
alter table app.suspension enable row level security;
create index suspension_estudiante_idx on app.suspension (estudiante_id, desde);

create table app.suspension_excepcion (
  suspension_id   uuid not null references app.suspension (id) on delete restrict,
  fecha           date not null,
  motivo          text not null,
  autorizada_por  uuid not null,
  creada_en       timestamptz not null default clock_timestamp(),
  primary key (suspension_id, fecha)
);
comment on table app.suspension_excepcion is
  'Fechas de una suspensión en las que el administrador autoriza el ingreso (RF-SUS-04, N-24).';
alter table app.suspension_excepcion enable row level security;

-- Último día en que rige una suspensión (considera el levantamiento).
create function app.suspension_hasta_efectivo(p_suspension app.suspension)
returns date
language sql
immutable
set search_path = ''
as $$
  select case when p_suspension.levantada_desde is null then p_suspension.hasta
              else least(p_suspension.hasta, p_suspension.levantada_desde - 1) end;
$$;

-- Suspensión que impide el ingreso en una fecha (sin excepción autorizada), o NULL.
create function app.suspension_aplicable(p_estudiante_id uuid, p_fecha date)
returns uuid
language sql
stable
set search_path = ''
as $$
  select s.id from app.suspension s
   where s.estudiante_id = p_estudiante_id
     and p_fecha between s.desde and app.suspension_hasta_efectivo(s)
     and not exists (select 1 from app.suspension_excepcion x where x.suspension_id = s.id and x.fecha = p_fecha)
   limit 1;
$$;

-- RF-SUS-02: si hay suspensión, responde RECHAZADO, audita el intento y lo
-- registra como resultado idempotente (sin crear asistencia). NULL si no aplica.
create function app.rechazo_por_suspension(
  p_operation_id uuid,
  p_comando text,
  p_contenido jsonb,
  p_estudiante_id uuid,
  p_fecha date
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_suspension uuid := app.suspension_aplicable(p_estudiante_id, p_fecha);
  v_resultado jsonb;
begin
  if v_suspension is null then
    return null;
  end if;
  perform app.auditar('asistencia.ingreso_rechazado', 'suspension', v_suspension::text, null,
    jsonb_build_object('estudiante_id', p_estudiante_id, 'fecha', p_fecha, 'comando', p_comando,
                       'codigo', 'suspension_activa'));
  v_resultado := app.resultado_asistencia('RECHAZADO', p_estudiante_id, null, p_fecha)
    || jsonb_build_object('rechazo', jsonb_build_object(
         'codigo', 'suspension_activa', 'mensaje', 'Estudiante con suspensión activa'));
  perform app.idempotencia_registrar(p_operation_id, p_comando, p_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function app.resumen_suspension(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', s.id, 'estudiante_id', s.estudiante_id, 'desde', s.desde, 'hasta', s.hasta,
    'hasta_efectivo', app.suspension_hasta_efectivo(s),
    'referencia', s.referencia, 'motivo', s.motivo,
    'creada_en', s.creada_en, 'creada_por', app.nombre_cuenta(s.creada_por),
    'levantada_desde', s.levantada_desde, 'levantada_en', s.levantada_en,
    'motivo_levantamiento', s.motivo_levantamiento,
    'excepciones', coalesce((select jsonb_agg(jsonb_build_object('fecha', x.fecha, 'motivo', x.motivo,
                                                                  'autorizada_por', app.nombre_cuenta(x.autorizada_por))
                                              order by x.fecha)
                               from app.suspension_excepcion x where x.suspension_id = s.id), '[]'::jsonb))
  from app.suspension s where s.id = p_id;
$$;

-- RF-SUS-03: días de la suspensión (hasta hoy) que ya tienen presencia registrada.
create function app.revisar_suspension(p_suspension_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_s app.suspension;
  v_fechas date[];
  v_caso uuid;
begin
  select * into v_s from app.suspension where id = p_suspension_id;
  select array_agg(e.fecha order by e.fecha) into v_fechas
    from app.estado_diario e
   where e.estudiante_id = v_s.estudiante_id
     and e.fecha between v_s.desde and least(app.suspension_hasta_efectivo(v_s), app.fecha_escolar())
     and e.resultado_base in ('PUNTUAL', 'TARDANZA', 'PENDIENTE_PUNTUALIDAD');
  if v_fechas is null then
    return null;
  end if;
  insert into app.caso_revision (tipo, estudiante_id, aula_id, desde, hasta, referencias, creado_por)
  values ('SUSPENSION_RETROACTIVA', v_s.estudiante_id,
          (app.asignacion_en_fecha(v_s.estudiante_id, v_fechas[1])).aula_id,
          v_fechas[1], v_fechas[cardinality(v_fechas)],
          jsonb_build_object('suspension_id', v_s.id, 'fechas', to_jsonb(v_fechas)),
          (select actor_id from app.actor_actual()))
  returning id into v_caso;
  perform app.auditar('caso_revision.abrir', 'caso_revision', v_caso::text, null,
    jsonb_build_object('tipo', 'SUSPENSION_RETROACTIVA', 'suspension_id', v_s.id, 'fechas', to_jsonb(v_fechas)));
  return v_caso;
end;
$$;

-- -----------------------------------------------------------------------------
-- Comandos de suspensión
-- -----------------------------------------------------------------------------

-- RF-SUS-01: ADMIN y AUXILIAR.
create function api.suspension_registrar(
  p_operation_id uuid,
  p_estudiante_id uuid,
  p_desde date,
  p_hasta date,
  p_referencia text,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_referencia text := pg_catalog.btrim(coalesce(p_referencia, ''));
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_choque app.suspension;
  v_id uuid;
  v_caso uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if char_length(v_referencia) < 3 or char_length(v_referencia) > 200 or v_referencia ~ '[[:cntrl:]]' then
    perform app.lanzar('referencia_requerida', 'Indica la referencia de la suspensión (entre 3 y 200 caracteres).', 422);
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde then
    perform app.lanzar('rango_invalido', 'Indica las fechas de inicio y fin de la suspensión (el fin no puede ser anterior).', 422);
  end if;
  if p_hasta - p_desde > 366 then
    perform app.lanzar('rango_invalido', 'Una suspensión no puede durar más de un año.', 422);
  end if;
  perform app.estudiante_o_error(p_estudiante_id);

  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'desde', p_desde, 'hasta', p_hasta,
    'referencia', v_referencia, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'suspension.registrar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('suspension|' || p_estudiante_id::text, 7));
  select * into v_choque from app.suspension s
   where s.estudiante_id = p_estudiante_id
     and s.desde <= p_hasta and app.suspension_hasta_efectivo(s) >= p_desde
   limit 1;
  if v_choque.id is not null then
    perform app.lanzar('suspension_superpuesta',
      'Ya hay una suspensión del ' || to_char(v_choque.desde, 'DD/MM/YYYY') || ' al '
      || to_char(app.suspension_hasta_efectivo(v_choque), 'DD/MM/YYYY') || ' que se cruza con esas fechas.', 409);
  end if;

  insert into app.suspension (estudiante_id, desde, hasta, referencia, motivo, creada_por)
  values (p_estudiante_id, p_desde, p_hasta, v_referencia, v_motivo, v_actor.id)
  returning id into v_id;
  perform app.auditar('suspension.registrar', 'suspension', v_id::text, null, app.resumen_suspension(v_id), v_motivo);
  v_caso := app.revisar_suspension(v_id);

  v_resultado := jsonb_build_object('suspension', app.resumen_suspension(v_id), 'caso_revision_id', v_caso);
  perform app.idempotencia_registrar(p_operation_id, 'suspension.registrar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- RF-SUS-04: solo el administrador. Deja de regir desde p_desde (desde = inicio la anula entera).
create function api.suspension_levantar(p_operation_id uuid, p_suspension_id uuid, p_desde date, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_s app.suspension;
  v_desde date;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_desde := coalesce(p_desde, app.fecha_escolar());
  v_contenido := jsonb_build_object('suspension_id', p_suspension_id, 'desde', v_desde, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'suspension.levantar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v_s from app.suspension where id = p_suspension_id for update;
  if not found then
    perform app.lanzar('suspension_no_encontrada', 'La suspensión no existe.', 404);
  end if;
  if v_s.levantada_desde is not null then
    perform app.lanzar('suspension_levantada', 'La suspensión ya fue levantada.', 409);
  end if;
  if v_desde < v_s.desde or v_desde > v_s.hasta then
    perform app.lanzar('fecha_fuera_de_suspension',
      'La fecha de levantamiento debe estar entre el ' || to_char(v_s.desde, 'DD/MM/YYYY') || ' y el '
      || to_char(v_s.hasta, 'DD/MM/YYYY') || '.', 422);
  end if;

  v_antes := app.resumen_suspension(v_s.id);
  update app.suspension
     set levantada_desde = v_desde, levantada_por = v_actor.id, levantada_en = clock_timestamp(),
         motivo_levantamiento = v_motivo
   where id = v_s.id;
  perform app.auditar('suspension.levantar', 'suspension', v_s.id::text, v_antes, app.resumen_suspension(v_s.id), v_motivo);
  v_resultado := jsonb_build_object('suspension', app.resumen_suspension(v_s.id));
  perform app.idempotencia_registrar(p_operation_id, 'suspension.levantar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- RF-SUS-04, N-24: solo el administrador; una fecha dentro de la suspensión vigente.
create function api.suspension_autorizar_excepcion(p_operation_id uuid, p_suspension_id uuid, p_fecha date, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_s app.suspension;
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('suspension_id', p_suspension_id, 'fecha', p_fecha, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'suspension.excepcion', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v_s from app.suspension where id = p_suspension_id for update;
  if not found then
    perform app.lanzar('suspension_no_encontrada', 'La suspensión no existe.', 404);
  end if;
  if p_fecha is null or p_fecha < v_s.desde or p_fecha > app.suspension_hasta_efectivo(v_s) then
    perform app.lanzar('fecha_fuera_de_suspension', 'La fecha debe estar dentro de la suspensión vigente.', 422);
  end if;
  if exists (select 1 from app.suspension_excepcion where suspension_id = v_s.id and fecha = p_fecha) then
    perform app.lanzar('excepcion_existente', 'Esa fecha ya tiene una excepción autorizada.', 409);
  end if;

  insert into app.suspension_excepcion (suspension_id, fecha, motivo, autorizada_por)
  values (v_s.id, p_fecha, v_motivo, v_actor.id);
  perform app.auditar('suspension.excepcion', 'suspension', v_s.id::text, null,
    jsonb_build_object('fecha', p_fecha), v_motivo);
  v_resultado := jsonb_build_object('suspension', app.resumen_suspension(v_s.id));
  perform app.idempotencia_registrar(p_operation_id, 'suspension.excepcion', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.suspensiones_del_estudiante(p_estudiante_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  perform app.estudiante_o_error(p_estudiante_id);
  return coalesce((select jsonb_agg(app.resumen_suspension(s.id) order by s.desde desc)
                     from app.suspension s where s.estudiante_id = p_estudiante_id), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- RF-ASI-13: deshacer un cierre diario (solo administrador, con motivo)
-- -----------------------------------------------------------------------------
create function api.cierre_diario_deshacer(p_operation_id uuid, p_aula_id uuid, p_fecha date, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_cierre app.cierre_diario;
  v_est record;
  v_revertidos integer := 0;
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_fecha is null then
    perform app.lanzar('fecha_requerida', 'Indica la fecha.', 422);
  end if;
  v_contenido := jsonb_build_object('aula_id', p_aula_id, 'fecha', p_fecha, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'cierre_diario.deshacer', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  perform app.aula_o_error(p_aula_id);

  -- Misma serialización que el cierre del aula.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cierre|' || p_aula_id::text || '|' || p_fecha::text, 7));
  select * into v_cierre from app.cierre_diario
   where aula_id = p_aula_id and fecha = p_fecha and deshecho_en is null
   for update;
  if not found then
    perform app.lanzar('sin_cierre', 'El aula no tiene un cierre vigente en esa fecha.', 409);
  end if;
  perform app.periodo_abierto_o_error(p_aula_id, p_fecha);

  update app.cierre_diario
     set deshecho_en = clock_timestamp(), deshecho_por = v_actor.id, motivo_deshacer = v_motivo
   where id = v_cierre.id;
  -- Solo cambian quienes tenían su resultado por el cierre (F o J derivadas).
  for v_est in select e.estudiante_id from app.estado_diario e
                where e.cierre_id = v_cierre.id and e.fecha = p_fecha loop
    perform app.recalcular_estado_diario(v_est.estudiante_id, p_fecha);
    v_revertidos := v_revertidos + 1;
  end loop;

  perform app.auditar('cierre_diario.deshacer', 'cierre_diario', v_cierre.id::text,
    jsonb_build_object('faltas', v_cierre.faltas, 'presentes', v_cierre.presentes),
    jsonb_build_object('aula_id', p_aula_id, 'fecha', p_fecha, 'revertidos', v_revertidos), v_motivo);
  v_resultado := app.evaluar_cierre_aula(p_aula_id, p_fecha, clock_timestamp())
    || jsonb_build_object('revertidos', v_revertidos);
  perform app.idempotencia_registrar(p_operation_id, 'cierre_diario.deshacer', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Comandos que registran presencia: respetan la suspensión (RF-SUS-02)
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

create or replace function api.asistencia_regularizar(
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
  if v_base in ('PUNTUAL', 'TARDANZA') and app.suspension_aplicable(p_estudiante_id, p_fecha) is not null then
    perform app.lanzar('suspension_activa',
      'Estudiante con suspensión activa ese día: no se registra su presencia. Un administrador puede autorizar una excepción.', 409);
  end if;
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

create or replace function api.asistencia_confirmar_presencia(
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
  if app.suspension_aplicable(p_estudiante_id, v_fecha) is not null then
    perform app.lanzar('suspension_activa',
      'Estudiante con suspensión activa ese día: no se registra su presencia. Un administrador puede autorizar una excepción.', 409);
  end if;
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
-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on table app.suspension, app.suspension_excepcion from public, anon, authenticated, service_role;
revoke all on function app.suspension_hasta_efectivo(app.suspension) from public, anon, authenticated, service_role;
revoke all on function app.suspension_aplicable(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.rechazo_por_suspension(uuid, text, jsonb, uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.resumen_suspension(uuid) from public, anon, authenticated, service_role;
revoke all on function app.revisar_suspension(uuid) from public, anon, authenticated, service_role;
revoke all on function api.suspension_registrar(uuid, uuid, date, date, text, text) from public, anon, authenticated, service_role;
revoke all on function api.suspension_levantar(uuid, uuid, date, text) from public, anon, authenticated, service_role;
revoke all on function api.suspension_autorizar_excepcion(uuid, uuid, date, text) from public, anon, authenticated, service_role;
revoke all on function api.suspensiones_del_estudiante(uuid) from public, anon, authenticated, service_role;
revoke all on function api.cierre_diario_deshacer(uuid, uuid, date, text) from public, anon, authenticated, service_role;
grant execute on function api.suspension_registrar(uuid, uuid, date, date, text, text) to authenticated;
grant execute on function api.suspension_levantar(uuid, uuid, date, text) to authenticated;
grant execute on function api.suspension_autorizar_excepcion(uuid, uuid, date, text) to authenticated;
grant execute on function api.suspensiones_del_estudiante(uuid) to authenticated;
grant execute on function api.cierre_diario_deshacer(uuid, uuid, date, text) to authenticated;
