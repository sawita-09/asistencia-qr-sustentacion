-- =============================================================================
-- Calendario escolar
-- Requisitos: RF-ORG-03, RF-ORG-08 · Base Maestra §7.2, §10
-- Qué hace:
--   - Patrón base: lunes a viernes lectivos dentro del año escolar.
--   - app.calendario_excepcion: excepciones por fecha con alcance INSTITUCION,
--     GRADO o AULA y tipo NO_LECTIVO, JORNADA_ESPECIAL (lectiva, también en fin
--     de semana) o INTERRUPCION (posterior al inicio; informativa, con hora).
--     Dos reglas de la misma prioridad para la misma fecha se rechazan
--     (índice único). La jornada especial con horario propio se registra en
--     app.horario_excepcion (migración siguiente), con la misma precedencia.
--   - app.dia_escolar(aula, fecha): resuelve la precedencia
--     aula > grado > institución > patrón base. Es la función que usarán los
--     comandos de asistencia (F7). El bloqueo administrativo (C2) prevalecerá
--     sobre ella.
--   - RPC: crear y eliminar excepciones (ADMIN y AUXILIAR, Base §5), listar y
--     consultar un día. Un cambio sobre fechas con registros generará un caso
--     en revisión y un mes cerrado lo rechazará: se incorpora en F7–F9, cuando
--     existan registros y cierres.
-- Reversión:  no aplica (estructura nueva).
-- =============================================================================

create table app.calendario_excepcion (
  id                 uuid primary key default gen_random_uuid(),
  anio_id            uuid not null references app.anio_escolar (id) on delete restrict,
  fecha              date not null,
  alcance            text not null,
  grado              smallint references app.grado (numero),
  aula_id            uuid references app.aula (id) on delete restrict,
  tipo               text not null,
  hora_interrupcion  time,
  motivo             text not null,
  creada_por         uuid,
  creada_en          timestamptz not null default now(),
  constraint calendario_excepcion_alcance_valido check (alcance in ('INSTITUCION', 'GRADO', 'AULA')),
  constraint calendario_excepcion_tipo_valido check (tipo in ('NO_LECTIVO', 'JORNADA_ESPECIAL', 'INTERRUPCION')),
  constraint calendario_excepcion_objetivo_coherente check (
    (alcance = 'INSTITUCION' and grado is null and aula_id is null)
    or (alcance = 'GRADO' and grado is not null and aula_id is null)
    or (alcance = 'AULA' and aula_id is not null and grado is null)
  ),
  constraint calendario_excepcion_interrupcion_con_hora check (
    (tipo = 'INTERRUPCION') = (hora_interrupcion is not null)
  )
);
comment on table app.calendario_excepcion is
  'Excepciones del calendario por fecha y alcance (Base §7.2). Precedencia: aula > grado > institución > patrón.';
alter table app.calendario_excepcion enable row level security;
-- Misma prioridad y misma fecha: una sola regla.
create unique index calendario_excepcion_unica on app.calendario_excepcion (
  fecha, alcance, coalesce(grado, 0), coalesce(aula_id, '00000000-0000-0000-0000-000000000000'::uuid)
);
create index calendario_excepcion_anio_fecha_idx on app.calendario_excepcion (anio_id, fecha);

-- -----------------------------------------------------------------------------
-- Resolución del día escolar (una sola autoridad, Base §9.4)
-- -----------------------------------------------------------------------------
create function app.dia_escolar(p_aula_id uuid, p_fecha date)
returns table (
  lectivo boolean,
  origen text,          -- PATRON | EXCEPCION_AULA | EXCEPCION_GRADO | EXCEPCION_INSTITUCION | FUERA_DEL_ANIO
  tipo text,            -- NO_LECTIVO | JORNADA_ESPECIAL | INTERRUPCION | null
  excepcion_id uuid,
  hora_interrupcion time
)
language sql
stable
set search_path = ''
as $$
  with aula as (
    select x.id, x.grado, a.inicio, a.fin
      from app.aula x join app.anio_escolar a on a.id = x.anio_id
     where x.id = p_aula_id
  ),
  excepcion as (
    select e.*,
           case e.alcance when 'AULA' then 1 when 'GRADO' then 2 else 3 end as prioridad
      from app.calendario_excepcion e, aula
     where e.fecha = p_fecha
       and (e.alcance = 'INSTITUCION'
            or (e.alcance = 'GRADO' and e.grado = aula.grado)
            or (e.alcance = 'AULA' and e.aula_id = aula.id))
     order by prioridad
     limit 1
  )
  select
    case
      when aula.id is null or p_fecha < aula.inicio or p_fecha > aula.fin then false
      when excepcion.id is not null then excepcion.tipo <> 'NO_LECTIVO'
      else extract(isodow from p_fecha) between 1 and 5
    end as lectivo,
    case
      when aula.id is null or p_fecha < aula.inicio or p_fecha > aula.fin then 'FUERA_DEL_ANIO'
      when excepcion.id is not null then 'EXCEPCION_' || excepcion.alcance
      else 'PATRON'
    end as origen,
    excepcion.tipo,
    excepcion.id,
    excepcion.hora_interrupcion
  from (select 1) base
  left join aula on true
  left join excepcion on true;
$$;

comment on function app.dia_escolar(uuid, date) is
  'Día escolar de un aula y una fecha: lectivo o no, y qué regla lo decidió (Base §7.2).';

create function app.resumen_calendario_excepcion(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id,
    'anio_id', e.anio_id,
    'fecha', e.fecha,
    'alcance', e.alcance,
    'grado', e.grado,
    'aula_id', e.aula_id,
    'aula', case when e.aula_id is null then null else app.nombre_aula(x.grado, x.seccion) end,
    'tipo', e.tipo,
    'hora_interrupcion', e.hora_interrupcion,
    'motivo', e.motivo,
    'creada_en', e.creada_en
  )
  from app.calendario_excepcion e
  left join app.aula x on x.id = e.aula_id
  where e.id = p_id;
$$;

-- -----------------------------------------------------------------------------
-- RPC
-- -----------------------------------------------------------------------------
create function api.calendario_excepcion_crear(
  p_operation_id uuid,
  p_anio_id uuid,
  p_fecha date,
  p_alcance text,
  p_grado integer,
  p_aula_id uuid,
  p_tipo text,
  p_hora_interrupcion time,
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
  if p_tipo is null or p_tipo not in ('NO_LECTIVO', 'JORNADA_ESPECIAL', 'INTERRUPCION') then
    perform app.lanzar('tipo_invalido', 'El tipo debe ser NO_LECTIVO, JORNADA_ESPECIAL o INTERRUPCION.', 422);
  end if;
  if (p_tipo = 'INTERRUPCION') <> (p_hora_interrupcion is not null) then
    perform app.lanzar('hora_interrupcion_invalida', 'La interrupción lleva hora; los demás tipos, no.', 422);
  end if;
  if p_alcance = 'GRADO' and (p_grado is null or not exists (select 1 from app.grado where numero = p_grado)) then
    perform app.lanzar('grado_invalido', 'El grado debe estar entre 1 y 5.', 422);
  end if;
  if p_alcance = 'AULA' and p_aula_id is null then
    perform app.lanzar('aula_requerida', 'Indica el aula.', 422);
  end if;

  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'fecha', p_fecha, 'alcance', p_alcance,
    'grado', case when p_alcance = 'GRADO' then p_grado end,
    'aula_id', case when p_alcance = 'AULA' then p_aula_id end,
    'tipo', p_tipo, 'hora_interrupcion', p_hora_interrupcion, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'calendario.excepcion_crear', v_contenido);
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
  if exists (select 1 from app.calendario_excepcion
              where fecha = p_fecha and alcance = p_alcance
                and coalesce(grado, 0) = coalesce(case when p_alcance = 'GRADO' then p_grado end, 0)
                and coalesce(aula_id, '00000000-0000-0000-0000-000000000000'::uuid)
                    = coalesce(case when p_alcance = 'AULA' then p_aula_id end, '00000000-0000-0000-0000-000000000000'::uuid)) then
    perform app.lanzar('excepcion_duplicada',
      'Ya existe una regla con el mismo alcance para esa fecha. Elimínala antes de crear otra.', 409);
  end if;

  insert into app.calendario_excepcion (anio_id, fecha, alcance, grado, aula_id, tipo, hora_interrupcion, motivo, creada_por)
  values (p_anio_id, p_fecha, p_alcance,
          case when p_alcance = 'GRADO' then p_grado end,
          case when p_alcance = 'AULA' then p_aula_id end,
          p_tipo, p_hora_interrupcion, v_motivo, v_actor.id)
  returning id into v_id;

  v_resultado := app.resumen_calendario_excepcion(v_id);
  perform app.auditar('calendario.excepcion_crear', 'calendario_excepcion', v_id::text, null, v_resultado, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'calendario.excepcion_crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.calendario_excepcion_eliminar(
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
  v_previo := app.idempotencia_iniciar(p_operation_id, 'calendario.excepcion_eliminar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select anio_id into v_anio_id from app.calendario_excepcion where id = p_excepcion_id for update;
  if not found then
    perform app.lanzar('excepcion_no_encontrada', 'No existe esa excepción del calendario.', 404);
  end if;
  perform app.exigir_anio_modificable(app.anio_o_error(v_anio_id));
  v_antes := app.resumen_calendario_excepcion(p_excepcion_id);
  delete from app.calendario_excepcion where id = p_excepcion_id;
  perform app.auditar('calendario.excepcion_eliminar', 'calendario_excepcion', p_excepcion_id::text, v_antes, null, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'calendario.excepcion_eliminar', v_contenido, v_antes);
  return v_antes;
end;
$$;

create function api.calendario_listar(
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
    (select jsonb_agg(app.resumen_calendario_excepcion(e.id) order by e.fecha, e.alcance, e.grado, e.aula_id)
       from app.calendario_excepcion e
      where e.anio_id = p_anio_id
        and (p_desde is null or e.fecha >= p_desde)
        and (p_hasta is null or e.fecha <= p_hasta)),
    '[]'::jsonb);
end;
$$;

-- Consulta del día escolar efectivo de un aula (para la interfaz y las pruebas).
create function api.calendario_dia(p_aula_id uuid, p_fecha date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dia record;
begin
  perform app.exigir_personal(null, false);
  perform app.aula_o_error(p_aula_id);
  select * into v_dia from app.dia_escolar(p_aula_id, p_fecha);
  return jsonb_build_object('aula_id', p_aula_id, 'fecha', p_fecha, 'lectivo', v_dia.lectivo,
    'origen', v_dia.origen, 'tipo', v_dia.tipo, 'excepcion_id', v_dia.excepcion_id,
    'hora_interrupcion', v_dia.hora_interrupcion);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on table app.calendario_excepcion from public, anon, authenticated, service_role;
revoke all on function app.dia_escolar(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.resumen_calendario_excepcion(uuid) from public, anon, authenticated, service_role;
revoke all on function api.calendario_excepcion_crear(uuid, uuid, date, text, integer, uuid, text, time, text) from public, anon, authenticated, service_role;
revoke all on function api.calendario_excepcion_eliminar(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.calendario_listar(uuid, date, date) from public, anon, authenticated, service_role;
revoke all on function api.calendario_dia(uuid, date) from public, anon, authenticated, service_role;

grant execute on function api.calendario_excepcion_crear(uuid, uuid, date, text, integer, uuid, text, time, text) to authenticated;
grant execute on function api.calendario_excepcion_eliminar(uuid, uuid, text) to authenticated;
grant execute on function api.calendario_listar(uuid, date, date) to authenticated;
grant execute on function api.calendario_dia(uuid, date) to authenticated;
