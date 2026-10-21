-- =============================================================================
-- Horario general versionado y excepciones de horario
-- Requisitos: RF-ORG-04 · Base Maestra §7.3, §7.4, §10
-- Qué hace:
--   - app.horario_version: versiones del horario general con vigente_desde.
--     Validación (§7.3): apertura ≤ entrada ≤ entrada + tolerancia < límite_QR,
--     tolerancia ≥ 0, salida_regular < fin_salida. Una versión nueva rige
--     para las operaciones siguientes; nada se reclasifica (invariante 7).
--     No se siembra ninguna versión: la entrada, la tolerancia y el fin de
--     salida se configuran al instalar (§7.3).
--   - app.horario_excepcion: horario propio por fecha y alcance (institución,
--     grado o aula), con la misma precedencia que el calendario (§7.2).
--   - app.horario_efectivo(aula, fecha, instante): excepción de aula > grado >
--     institución > versión general vigente en el instante. Única autoridad
--     para F7.
--   - RPC: crear versiones y excepciones (ADMIN y AUXILIAR, Base §5), eliminar
--     excepciones, listar y consultar el horario efectivo.
-- Reversión:  no aplica (estructura nueva).
-- =============================================================================

create function app.validar_horario(
  p_apertura time,
  p_entrada time,
  p_tolerancia_minutos integer,
  p_limite_qr time,
  p_salida_regular time,
  p_fin_salida time
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_apertura is null or p_entrada is null or p_tolerancia_minutos is null
     or p_limite_qr is null or p_salida_regular is null or p_fin_salida is null then
    perform app.lanzar('horario_incompleto', 'Indica apertura, entrada, tolerancia, límite QR, salida regular y fin de salida.', 422);
  end if;
  if p_tolerancia_minutos < 0 or p_tolerancia_minutos > 180 then
    perform app.lanzar('horario_invalido', 'La tolerancia debe estar entre 0 y 180 minutos.', 422);
  end if;
  if p_apertura > p_entrada then
    perform app.lanzar('horario_invalido', 'La apertura no puede ser posterior a la hora de entrada.', 422);
  end if;
  if p_entrada + make_interval(mins => p_tolerancia_minutos) >= p_limite_qr then
    perform app.lanzar('horario_invalido', 'El límite QR debe ser posterior a la entrada más la tolerancia.', 422);
  end if;
  if p_salida_regular >= p_fin_salida then
    perform app.lanzar('horario_invalido', 'El fin de salida debe ser posterior a la salida regular.', 422);
  end if;
end;
$$;

create table app.horario_version (
  id                  uuid primary key default gen_random_uuid(),
  numero              integer generated always as identity unique,
  apertura            time not null,
  entrada             time not null,
  tolerancia_minutos  integer not null,
  limite_qr           time not null,
  salida_regular      time not null,
  fin_salida          time not null,
  vigente_desde       timestamptz not null default now(),
  motivo              text not null,
  creada_por          uuid,
  creada_en           timestamptz not null default now(),
  constraint horario_version_tolerancia_valida check (tolerancia_minutos between 0 and 180),
  constraint horario_version_entrada_valida check (apertura <= entrada),
  constraint horario_version_limite_valido check (entrada + make_interval(mins => tolerancia_minutos) < limite_qr),
  constraint horario_version_salida_valida check (salida_regular < fin_salida)
);
comment on table app.horario_version is
  'Horario general versionado (Base §7.3). Rige la versión con mayor vigente_desde ≤ instante.';
alter table app.horario_version enable row level security;
create index horario_version_vigente_idx on app.horario_version (vigente_desde desc, numero desc);

create table app.horario_excepcion (
  id                  uuid primary key default gen_random_uuid(),
  anio_id             uuid not null references app.anio_escolar (id) on delete restrict,
  fecha               date not null,
  alcance             text not null,
  grado               smallint references app.grado (numero),
  aula_id             uuid references app.aula (id) on delete restrict,
  apertura            time not null,
  entrada             time not null,
  tolerancia_minutos  integer not null,
  limite_qr           time not null,
  salida_regular      time not null,
  fin_salida          time not null,
  motivo              text not null,
  creada_por          uuid,
  creada_en           timestamptz not null default now(),
  constraint horario_excepcion_alcance_valido check (alcance in ('INSTITUCION', 'GRADO', 'AULA')),
  constraint horario_excepcion_objetivo_coherente check (
    (alcance = 'INSTITUCION' and grado is null and aula_id is null)
    or (alcance = 'GRADO' and grado is not null and aula_id is null)
    or (alcance = 'AULA' and aula_id is not null and grado is null)
  ),
  constraint horario_excepcion_tolerancia_valida check (tolerancia_minutos between 0 and 180),
  constraint horario_excepcion_entrada_valida check (apertura <= entrada),
  constraint horario_excepcion_limite_valido check (entrada + make_interval(mins => tolerancia_minutos) < limite_qr),
  constraint horario_excepcion_salida_valida check (salida_regular < fin_salida)
);
comment on table app.horario_excepcion is
  'Horario propio de una fecha por alcance (Base §7.3), con la precedencia del calendario (§7.2).';
alter table app.horario_excepcion enable row level security;
create unique index horario_excepcion_unica on app.horario_excepcion (
  fecha, alcance, coalesce(grado, 0), coalesce(aula_id, '00000000-0000-0000-0000-000000000000'::uuid)
);
create index horario_excepcion_anio_fecha_idx on app.horario_excepcion (anio_id, fecha);

-- -----------------------------------------------------------------------------
-- Resolución (una sola autoridad, Base §9.4)
-- -----------------------------------------------------------------------------
create function app.horario_vigente(p_instante timestamptz default now())
returns app.horario_version
language sql
stable
set search_path = ''
as $$
  select * from app.horario_version
   where vigente_desde <= p_instante
   order by vigente_desde desc, numero desc
   limit 1;
$$;

create function app.horario_efectivo(p_aula_id uuid, p_fecha date, p_instante timestamptz default now())
returns table (
  origen text,              -- EXCEPCION_AULA | EXCEPCION_GRADO | EXCEPCION_INSTITUCION | GENERAL | SIN_HORARIO
  version_id uuid,
  version_numero integer,
  excepcion_id uuid,
  apertura time,
  entrada time,
  tolerancia_minutos integer,
  limite_qr time,
  salida_regular time,
  fin_salida time
)
language sql
stable
set search_path = ''
as $$
  with aula as (
    select x.id, x.grado from app.aula x where x.id = p_aula_id
  ),
  excepcion as (
    select e.*, case e.alcance when 'AULA' then 1 when 'GRADO' then 2 else 3 end as prioridad
      from app.horario_excepcion e, aula
     where e.fecha = p_fecha
       and (e.alcance = 'INSTITUCION'
            or (e.alcance = 'GRADO' and e.grado = aula.grado)
            or (e.alcance = 'AULA' and e.aula_id = aula.id))
     order by prioridad
     limit 1
  ),
  general as (
    select * from app.horario_vigente(p_instante) v where v.id is not null
  )
  select
    case when excepcion.id is not null then 'EXCEPCION_' || excepcion.alcance
         when general.id is not null then 'GENERAL'
         else 'SIN_HORARIO' end,
    general.id,
    general.numero,
    excepcion.id,
    coalesce(excepcion.apertura, general.apertura),
    coalesce(excepcion.entrada, general.entrada),
    coalesce(excepcion.tolerancia_minutos, general.tolerancia_minutos),
    coalesce(excepcion.limite_qr, general.limite_qr),
    coalesce(excepcion.salida_regular, general.salida_regular),
    coalesce(excepcion.fin_salida, general.fin_salida)
  from (select 1) base
  left join excepcion on true
  left join general on true;
$$;

comment on function app.horario_efectivo(uuid, date, timestamptz) is
  'Horario que rige para un aula en una fecha e instante: excepción (aula > grado > institución) o versión general.';

create function app.resumen_horario_version(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', v.id, 'numero', v.numero,
    'apertura', v.apertura, 'entrada', v.entrada, 'tolerancia_minutos', v.tolerancia_minutos,
    'limite_qr', v.limite_qr, 'salida_regular', v.salida_regular, 'fin_salida', v.fin_salida,
    'vigente_desde', v.vigente_desde, 'motivo', v.motivo, 'creada_en', v.creada_en
  )
  from app.horario_version v where v.id = p_id;
$$;

create function app.resumen_horario_excepcion(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id, 'anio_id', e.anio_id, 'fecha', e.fecha, 'alcance', e.alcance,
    'grado', e.grado, 'aula_id', e.aula_id,
    'aula', case when e.aula_id is null then null else app.nombre_aula(x.grado, x.seccion) end,
    'apertura', e.apertura, 'entrada', e.entrada, 'tolerancia_minutos', e.tolerancia_minutos,
    'limite_qr', e.limite_qr, 'salida_regular', e.salida_regular, 'fin_salida', e.fin_salida,
    'motivo', e.motivo, 'creada_en', e.creada_en
  )
  from app.horario_excepcion e
  left join app.aula x on x.id = e.aula_id
  where e.id = p_id;
$$;

-- -----------------------------------------------------------------------------
-- RPC: versiones del horario general
-- -----------------------------------------------------------------------------
create function api.horario_version_crear(
  p_operation_id uuid,
  p_apertura time,
  p_entrada time,
  p_tolerancia_minutos integer,
  p_limite_qr time,
  p_salida_regular time,
  p_fin_salida time,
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
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  perform app.validar_horario(p_apertura, p_entrada, p_tolerancia_minutos, p_limite_qr, p_salida_regular, p_fin_salida);

  v_contenido := jsonb_build_object('apertura', p_apertura, 'entrada', p_entrada,
    'tolerancia_minutos', p_tolerancia_minutos, 'limite_qr', p_limite_qr,
    'salida_regular', p_salida_regular, 'fin_salida', p_fin_salida, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'horario.version_crear', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  -- Una versión a la vez: la secuencia de vigencia debe ser monótona.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('app.horario_version'));
  v_antes := app.resumen_horario_version((app.horario_vigente()).id);
  insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo, creada_por)
  values (p_apertura, p_entrada, p_tolerancia_minutos, p_limite_qr, p_salida_regular, p_fin_salida, v_motivo, v_actor.id)
  returning id into v_id;

  v_resultado := app.resumen_horario_version(v_id);
  perform app.auditar('horario.version_crear', 'horario_version', v_id::text, v_antes, v_resultado, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'horario.version_crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.horario_versiones_listar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(null, false);
  return coalesce(
    (select jsonb_agg(app.resumen_horario_version(v.id) order by v.vigente_desde desc, v.numero desc)
       from app.horario_version v),
    '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: excepciones de horario
-- -----------------------------------------------------------------------------
create function api.horario_excepcion_crear(
  p_operation_id uuid,
  p_anio_id uuid,
  p_fecha date,
  p_alcance text,
  p_grado integer,
  p_aula_id uuid,
  p_apertura time,
  p_entrada time,
  p_tolerancia_minutos integer,
  p_limite_qr time,
  p_salida_regular time,
  p_fin_salida time,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_anio app.anio_escolar;
  v_aula app.aula;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_fecha is null then
    perform app.lanzar('fecha_requerida', 'Indica la fecha.', 422);
  end if;
  if p_alcance is null or p_alcance not in ('INSTITUCION', 'GRADO', 'AULA') then
    perform app.lanzar('alcance_invalido', 'El alcance debe ser INSTITUCION, GRADO o AULA.', 422);
  end if;
  if p_alcance = 'GRADO' and (p_grado is null or not exists (select 1 from app.grado where numero = p_grado)) then
    perform app.lanzar('grado_invalido', 'El grado debe estar entre 1 y 5.', 422);
  end if;
  if p_alcance = 'AULA' and p_aula_id is null then
    perform app.lanzar('aula_requerida', 'Indica el aula.', 422);
  end if;
  perform app.validar_horario(p_apertura, p_entrada, p_tolerancia_minutos, p_limite_qr, p_salida_regular, p_fin_salida);

  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'fecha', p_fecha, 'alcance', p_alcance,
    'grado', case when p_alcance = 'GRADO' then p_grado end,
    'aula_id', case when p_alcance = 'AULA' then p_aula_id end,
    'apertura', p_apertura, 'entrada', p_entrada, 'tolerancia_minutos', p_tolerancia_minutos,
    'limite_qr', p_limite_qr, 'salida_regular', p_salida_regular, 'fin_salida', p_fin_salida,
    'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'horario.excepcion_crear', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_anio := app.anio_o_error(p_anio_id);
  perform app.exigir_anio_modificable(v_anio);
  if p_fecha < v_anio.inicio or p_fecha > v_anio.fin then
    perform app.lanzar('fecha_fuera_del_anio', 'La fecha debe estar dentro del año escolar.', 422);
  end if;
  if p_alcance = 'AULA' then
    v_aula := app.aula_o_error(p_aula_id);
    if v_aula.anio_id <> p_anio_id then
      perform app.lanzar('aula_de_otro_anio', 'El aula no pertenece a ese año escolar.', 422);
    end if;
  end if;
  if exists (select 1 from app.horario_excepcion
              where fecha = p_fecha and alcance = p_alcance
                and coalesce(grado, 0) = coalesce(case when p_alcance = 'GRADO' then p_grado end, 0)
                and coalesce(aula_id, '00000000-0000-0000-0000-000000000000'::uuid)
                    = coalesce(case when p_alcance = 'AULA' then p_aula_id end, '00000000-0000-0000-0000-000000000000'::uuid)) then
    perform app.lanzar('excepcion_duplicada',
      'Ya existe un horario con el mismo alcance para esa fecha. Elimínalo antes de crear otro.', 409);
  end if;

  insert into app.horario_excepcion (anio_id, fecha, alcance, grado, aula_id, apertura, entrada,
    tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo, creada_por)
  values (p_anio_id, p_fecha, p_alcance,
          case when p_alcance = 'GRADO' then p_grado end,
          case when p_alcance = 'AULA' then p_aula_id end,
          p_apertura, p_entrada, p_tolerancia_minutos, p_limite_qr, p_salida_regular, p_fin_salida,
          v_motivo, v_actor.id)
  returning id into v_id;

  v_resultado := app.resumen_horario_excepcion(v_id);
  perform app.auditar('horario.excepcion_crear', 'horario_excepcion', v_id::text, null, v_resultado, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'horario.excepcion_crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.horario_excepcion_eliminar(
  p_operation_id uuid,
  p_excepcion_id uuid,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_anio_id uuid;
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('excepcion_id', p_excepcion_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'horario.excepcion_eliminar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select anio_id into v_anio_id from app.horario_excepcion where id = p_excepcion_id for update;
  if not found then
    perform app.lanzar('excepcion_no_encontrada', 'No existe esa excepción de horario.', 404);
  end if;
  perform app.exigir_anio_modificable(app.anio_o_error(v_anio_id));
  v_antes := app.resumen_horario_excepcion(p_excepcion_id);
  delete from app.horario_excepcion where id = p_excepcion_id;
  perform app.auditar('horario.excepcion_eliminar', 'horario_excepcion', p_excepcion_id::text, v_antes, null, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'horario.excepcion_eliminar', v_contenido, v_antes);
  return v_antes;
end;
$$;

create function api.horario_excepciones_listar(
  p_anio_id uuid,
  p_desde date default null,
  p_hasta date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(null, false);
  return coalesce(
    (select jsonb_agg(app.resumen_horario_excepcion(e.id) order by e.fecha, e.alcance, e.grado, e.aula_id)
       from app.horario_excepcion e
      where e.anio_id = p_anio_id
        and (p_desde is null or e.fecha >= p_desde)
        and (p_hasta is null or e.fecha <= p_hasta)),
    '[]'::jsonb);
end;
$$;

-- Horario que rige ahora para un aula y una fecha (para la interfaz y las pruebas).
create function api.horario_efectivo_consultar(p_aula_id uuid, p_fecha date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_h record;
begin
  perform app.exigir_personal(null, false);
  perform app.aula_o_error(p_aula_id);
  select * into v_h from app.horario_efectivo(p_aula_id, p_fecha, now());
  return jsonb_build_object('aula_id', p_aula_id, 'fecha', p_fecha, 'origen', v_h.origen,
    'version_id', v_h.version_id, 'version_numero', v_h.version_numero, 'excepcion_id', v_h.excepcion_id,
    'apertura', v_h.apertura, 'entrada', v_h.entrada, 'tolerancia_minutos', v_h.tolerancia_minutos,
    'limite_qr', v_h.limite_qr, 'salida_regular', v_h.salida_regular, 'fin_salida', v_h.fin_salida);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on table app.horario_version, app.horario_excepcion from public, anon, authenticated, service_role;
revoke all on function app.validar_horario(time, time, integer, time, time, time) from public, anon, authenticated, service_role;
revoke all on function app.horario_vigente(timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.horario_efectivo(uuid, date, timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.resumen_horario_version(uuid) from public, anon, authenticated, service_role;
revoke all on function app.resumen_horario_excepcion(uuid) from public, anon, authenticated, service_role;
revoke all on function api.horario_version_crear(uuid, time, time, integer, time, time, time, text) from public, anon, authenticated, service_role;
revoke all on function api.horario_versiones_listar() from public, anon, authenticated, service_role;
revoke all on function api.horario_excepcion_crear(uuid, uuid, date, text, integer, uuid, time, time, integer, time, time, time, text) from public, anon, authenticated, service_role;
revoke all on function api.horario_excepcion_eliminar(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.horario_excepciones_listar(uuid, date, date) from public, anon, authenticated, service_role;
revoke all on function api.horario_efectivo_consultar(uuid, date) from public, anon, authenticated, service_role;

grant execute on function api.horario_version_crear(uuid, time, time, integer, time, time, time, text) to authenticated;
grant execute on function api.horario_versiones_listar() to authenticated;
grant execute on function api.horario_excepcion_crear(uuid, uuid, date, text, integer, uuid, time, time, integer, time, time, time, text) to authenticated;
grant execute on function api.horario_excepcion_eliminar(uuid, uuid, text) to authenticated;
grant execute on function api.horario_excepciones_listar(uuid, date, date) to authenticated;
grant execute on function api.horario_efectivo_consultar(uuid, date) to authenticated;
