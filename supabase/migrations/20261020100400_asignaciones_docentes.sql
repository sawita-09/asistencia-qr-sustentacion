-- =============================================================================
-- Asignaciones docentes
-- Requisitos: RF-ACC-03, RF-ORG-02 · Base Maestra §4, §5, §10 · ADR-12
-- Qué hace:
--   - app.asignacion_docente: docente ↔ aula con tipo CURSO o TUTORIA y
--     vigencia [inicio, fin] dentro del año (por defecto, todo el año). Sin
--     solapes para la misma cuenta, aula y tipo (EXCLUDE con btree_gist). La
--     tutoría no es un rol: es un tipo de asignación.
--   - app.aulas_asignadas(cuenta, fecha, tipo): aulas vigentes de un docente,
--     para la autorización por ámbito de las fases siguientes (§5).
--   - Inhabilitar un aula exige terminar antes sus asignaciones vigentes o
--     futuras (RF-ORG-02): se amplía app.exigir_aula_inhabilitable.
--   - RPC: crear, terminar (con motivo) y listar (ADMIN); el docente consulta
--     las suyas.
-- Reversión:  no aplica (estructura nueva).
-- =============================================================================

create extension if not exists btree_gist with schema extensions;

create table app.asignacion_docente (
  id              uuid primary key default gen_random_uuid(),
  cuenta_id       uuid not null references app.cuenta (id) on delete restrict,
  aula_id         uuid not null references app.aula (id) on delete restrict,
  tipo            text not null,
  vigencia        daterange not null,
  motivo_termino  text,
  creada_por      uuid,
  creada_en       timestamptz not null default now(),
  terminada_por   uuid,
  terminada_en    timestamptz,
  constraint asignacion_docente_tipo_valido check (tipo in ('CURSO', 'TUTORIA')),
  constraint asignacion_docente_vigencia_no_vacia check (not isempty(vigencia) and lower_inc(vigencia) and not upper_inc(vigencia)),
  constraint asignacion_docente_sin_solapes exclude using gist (
    cuenta_id extensions.gist_uuid_ops with =,
    aula_id extensions.gist_uuid_ops with =,
    tipo extensions.gist_text_ops with =,
    vigencia with &&
  )
);
comment on table app.asignacion_docente is
  'Docente ↔ aula con tipo CURSO o TUTORIA y vigencia semiabierta [inicio, fin+1) dentro del año (Base §4, RF-ACC-03).';
alter table app.asignacion_docente enable row level security;
create index asignacion_docente_aula_idx on app.asignacion_docente (aula_id);
create index asignacion_docente_cuenta_idx on app.asignacion_docente (cuenta_id);

-- -----------------------------------------------------------------------------
-- Consultas del núcleo
-- -----------------------------------------------------------------------------
create function app.aulas_asignadas(p_cuenta_id uuid, p_fecha date, p_tipo text default null)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select distinct d.aula_id
    from app.asignacion_docente d
   where d.cuenta_id = p_cuenta_id
     and d.vigencia @> p_fecha
     and (p_tipo is null or d.tipo = p_tipo);
$$;

create or replace function app.exigir_aula_inhabilitable(p_aula_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from app.asignacion_docente
              where aula_id = p_aula_id and upper(vigencia) > app.fecha_escolar()) then
    perform app.lanzar('aula_con_asignaciones',
      'El aula tiene asignaciones docentes vigentes o futuras. Termínalas antes de inhabilitarla.', 409);
  end if;
end;
$$;

create function app.resumen_asignacion_docente(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', d.id,
    'cuenta', jsonb_build_object('id', c.id, 'nombres', c.nombres, 'apellidos', c.apellidos, 'correo', u.email),
    'aula', jsonb_build_object('id', x.id, 'anio_id', x.anio_id, 'anio', a.anio,
                               'nombre', app.nombre_aula(x.grado, x.seccion), 'estado', x.estado),
    'tipo', d.tipo,
    'inicio', lower(d.vigencia),
    'fin', upper(d.vigencia) - 1,
    'vigente', d.vigencia @> app.fecha_escolar(),
    'motivo_termino', d.motivo_termino,
    'creada_en', d.creada_en
  )
  from app.asignacion_docente d
  join app.cuenta c on c.id = d.cuenta_id
  join auth.users u on u.id = c.id
  join app.aula x on x.id = d.aula_id
  join app.anio_escolar a on a.id = x.anio_id
  where d.id = p_id;
$$;

-- -----------------------------------------------------------------------------
-- RPC
-- -----------------------------------------------------------------------------
create function api.asignacion_docente_crear(
  p_operation_id uuid,
  p_cuenta_id uuid,
  p_aula_id uuid,
  p_tipo text,
  p_inicio date default null,
  p_fin date default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_docente app.cuenta;
  v_aula app.aula;
  v_anio app.anio_escolar;
  v_inicio date;
  v_fin date;
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  if p_tipo is null or p_tipo not in ('CURSO', 'TUTORIA') then
    perform app.lanzar('tipo_invalido', 'El tipo debe ser CURSO o TUTORIA.', 422);
  end if;
  if p_cuenta_id is null or p_aula_id is null then
    perform app.lanzar('datos_incompletos', 'Indica el docente y el aula.', 422);
  end if;

  v_contenido := jsonb_build_object('cuenta_id', p_cuenta_id, 'aula_id', p_aula_id, 'tipo', p_tipo,
                                    'inicio', p_inicio, 'fin', p_fin);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asignacion_docente.crear', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  -- Serializa las asignaciones de un mismo docente (además del EXCLUDE).
  v_docente := app.cuenta_personal_o_error(p_cuenta_id);
  if v_docente.estado <> 'ACTIVA' then
    perform app.lanzar('cuenta_inactiva', 'La cuenta del docente está desactivada.', 409);
  end if;
  if not ('DOCENTE' = any (app.roles_vigentes(p_cuenta_id))) then
    perform app.lanzar('docente_requerido', 'La cuenta no tiene el rol de docente.', 422);
  end if;
  v_aula := app.aula_o_error(p_aula_id);
  if v_aula.estado <> 'ACTIVA' then
    perform app.lanzar('aula_inhabilitada', 'El aula está inhabilitada.', 409);
  end if;
  v_anio := app.anio_o_error(v_aula.anio_id);
  perform app.exigir_anio_modificable(v_anio);

  v_inicio := coalesce(p_inicio, v_anio.inicio);
  v_fin := coalesce(p_fin, v_anio.fin);
  if v_inicio > v_fin then
    perform app.lanzar('rango_invalido', 'La fecha de inicio debe ser anterior o igual a la de fin.', 422);
  end if;
  if v_inicio < v_anio.inicio or v_fin > v_anio.fin then
    perform app.lanzar('vigencia_fuera_del_anio', 'La vigencia debe estar dentro del año escolar.', 422);
  end if;
  if exists (select 1 from app.asignacion_docente
              where cuenta_id = p_cuenta_id and aula_id = p_aula_id and tipo = p_tipo
                and vigencia && daterange(v_inicio, v_fin, '[]')) then
    perform app.lanzar('asignacion_se_solapa',
      'El docente ya tiene una asignación de ese tipo en esa aula durante esas fechas.', 409);
  end if;

  insert into app.asignacion_docente (cuenta_id, aula_id, tipo, vigencia, creada_por)
  values (p_cuenta_id, p_aula_id, p_tipo, daterange(v_inicio, v_fin, '[]'), v_actor.id)
  returning id into v_id;

  v_resultado := app.resumen_asignacion_docente(v_id);
  perform app.auditar('asignacion_docente.crear', 'asignacion_docente', v_id::text, null, v_resultado);
  perform app.idempotencia_registrar(p_operation_id, 'asignacion_docente.crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- Termina (o acorta) una asignación: la vigencia pasa a [inicio, p_fin].
create function api.asignacion_docente_terminar(
  p_operation_id uuid,
  p_asignacion_id uuid,
  p_fin date,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_asignacion app.asignacion_docente;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_fin is null then
    perform app.lanzar('fecha_requerida', 'Indica la fecha de fin.', 422);
  end if;
  v_contenido := jsonb_build_object('asignacion_id', p_asignacion_id, 'fin', p_fin, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asignacion_docente.terminar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v_asignacion from app.asignacion_docente where id = p_asignacion_id for update;
  if not found then
    perform app.lanzar('asignacion_no_encontrada', 'No existe esa asignación docente.', 404);
  end if;
  perform app.exigir_anio_modificable(app.anio_o_error((select anio_id from app.aula where id = v_asignacion.aula_id)));
  if p_fin < lower(v_asignacion.vigencia) then
    perform app.lanzar('rango_invalido', 'La fecha de fin no puede ser anterior al inicio.', 422);
  end if;
  -- upper() es exclusivo: el fin inclusivo actual es upper() - 1.
  if p_fin >= upper(v_asignacion.vigencia) - 1 then
    perform app.lanzar('fin_no_anterior', 'La nueva fecha de fin debe ser anterior a la actual.', 422);
  end if;

  v_antes := app.resumen_asignacion_docente(p_asignacion_id);
  update app.asignacion_docente
     set vigencia = daterange(lower(vigencia), p_fin, '[]'),
         motivo_termino = v_motivo, terminada_por = v_actor.id, terminada_en = now()
   where id = p_asignacion_id;
  v_resultado := app.resumen_asignacion_docente(p_asignacion_id);
  perform app.auditar('asignacion_docente.terminar', 'asignacion_docente', p_asignacion_id::text, v_antes, v_resultado, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'asignacion_docente.terminar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.asignaciones_docentes_listar(
  p_anio_id uuid,
  p_aula_id uuid default null,
  p_cuenta_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN'], false);
  return coalesce(
    (select jsonb_agg(app.resumen_asignacion_docente(d.id) order by x.grado, x.seccion, d.tipo, lower(d.vigencia), c.apellidos)
       from app.asignacion_docente d
       join app.aula x on x.id = d.aula_id
       join app.cuenta c on c.id = d.cuenta_id
      where x.anio_id = p_anio_id
        and (p_aula_id is null or d.aula_id = p_aula_id)
        and (p_cuenta_id is null or d.cuenta_id = p_cuenta_id)),
    '[]'::jsonb);
end;
$$;

-- El docente consulta sus propias asignaciones de los años no cerrados.
create function api.mis_asignaciones_docentes()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cuenta app.cuenta;
begin
  v_cuenta := app.exigir_personal(null, false);
  return coalesce(
    (select jsonb_agg(app.resumen_asignacion_docente(d.id) order by a.anio desc, x.grado, x.seccion, d.tipo)
       from app.asignacion_docente d
       join app.aula x on x.id = d.aula_id
       join app.anio_escolar a on a.id = x.anio_id
      where d.cuenta_id = v_cuenta.id and a.estado <> 'CERRADO'),
    '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on table app.asignacion_docente from public, anon, authenticated, service_role;
revoke all on function app.aulas_asignadas(uuid, date, text) from public, anon, authenticated, service_role;
revoke all on function app.resumen_asignacion_docente(uuid) from public, anon, authenticated, service_role;
revoke all on function api.asignacion_docente_crear(uuid, uuid, uuid, text, date, date) from public, anon, authenticated, service_role;
revoke all on function api.asignacion_docente_terminar(uuid, uuid, date, text) from public, anon, authenticated, service_role;
revoke all on function api.asignaciones_docentes_listar(uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function api.mis_asignaciones_docentes() from public, anon, authenticated, service_role;

grant execute on function api.asignacion_docente_crear(uuid, uuid, uuid, text, date, date) to authenticated;
grant execute on function api.asignacion_docente_terminar(uuid, uuid, date, text) to authenticated;
grant execute on function api.asignaciones_docentes_listar(uuid, uuid, uuid) to authenticated;
grant execute on function api.mis_asignaciones_docentes() to authenticated;
