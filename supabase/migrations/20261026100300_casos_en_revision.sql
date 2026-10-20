-- =============================================================================
-- Bandeja de casos en revisión y cambio de calendario sobre fechas con registros
-- Requisitos: RF-REV-01, RF-EST-08, RF-SUS-03, invariantes 7, 10 ·
--             Base Maestra §6.8, §7.2
-- Qué hace:
--   - api.casos_revision_listar: bandeja paginada por estado y tipo (ADMIN y
--     AUXILIAR) con el estudiante, el aula y las referencias de cada caso.
--   - api.caso_revision_resolver: RESUELTO o DESCARTADO con resolución
--     obligatoria, auditado. Solo los casos abiertos.
--   - Crear o eliminar una excepción NO_LECTIVO o JORNADA_ESPECIAL sobre una
--     fecha en la que alguna aula del alcance ya tiene hechos o cierre abre un
--     caso CAMBIO_CALENDARIO con esas aulas. No recalcula nada en silencio
--     (§7.2): la persona revisa y corrige (deshacer cierre, regularizar…). La
--     INTERRUPCION es informativa y se registra cuando ya hay asistencia: no
--     abre caso. La respuesta incluye caso_revision_id.
-- Reversión:  no aplica (funciones nuevas; las RPC del calendario se
--             reemplazan con la misma firma).
-- =============================================================================

-- El orden de la bandeja es el de creación: clock_timestamp() distingue también
-- dos casos abiertos en la misma transacción (now() no).
alter table app.caso_revision alter column creado_en set default clock_timestamp();

-- §7.2: caso por un cambio de calendario sobre fechas con registros, o NULL.
create function app.revisar_cambio_calendario(p_excepcion jsonb, p_accion text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_fecha date := (p_excepcion ->> 'fecha')::date;
  v_aulas jsonb;
  v_caso uuid;
begin
  if p_excepcion ->> 'tipo' = 'INTERRUPCION' then
    return null;
  end if;
  select jsonb_agg(jsonb_build_object('aula_id', x.id, 'aula', app.nombre_aula(x.grado, x.seccion))
                   order by x.grado, x.seccion)
    into v_aulas
    from app.aula x
   where x.anio_id = (p_excepcion ->> 'anio_id')::uuid
     and app.alcance_abarca_aula(p_excepcion ->> 'alcance', (p_excepcion ->> 'grado')::smallint,
                                 (p_excepcion ->> 'aula_id')::uuid, x.id)
     and app.aula_tiene_registros_entre(x.id, v_fecha, v_fecha);
  if v_aulas is null then
    return null;
  end if;

  insert into app.caso_revision (tipo, aula_id, desde, hasta, referencias, creado_por)
  values ('CAMBIO_CALENDARIO',
          case when jsonb_array_length(v_aulas) = 1 then (v_aulas -> 0 ->> 'aula_id')::uuid end,
          v_fecha, v_fecha,
          jsonb_build_object('accion', p_accion, 'excepcion', p_excepcion, 'aulas', v_aulas),
          (select actor_id from app.actor_actual()))
  returning id into v_caso;
  perform app.auditar('caso_revision.abrir', 'caso_revision', v_caso::text, null,
    jsonb_build_object('tipo', 'CAMBIO_CALENDARIO', 'accion', p_accion, 'fecha', v_fecha, 'aulas', v_aulas));
  return v_caso;
end;
$$;

create function app.resumen_caso(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id, 'tipo', c.tipo, 'estado', c.estado,
    'estudiante', case when e.id is null then null else jsonb_build_object(
      'id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres) end,
    'aula_id', c.aula_id, 'aula', case when x.id is null then null else app.nombre_aula(x.grado, x.seccion) end,
    'desde', c.desde, 'hasta', c.hasta, 'referencias', c.referencias,
    'creado_en', c.creado_en, 'creado_por', app.nombre_cuenta(c.creado_por),
    'resuelto_en', c.resuelto_en, 'resuelto_por', app.nombre_cuenta(c.resuelto_por), 'resolucion', c.resolucion)
  from app.caso_revision c
  left join app.estudiante e on e.id = c.estudiante_id
  left join app.aula x on x.id = c.aula_id
  where c.id = p_id;
$$;

-- RF-REV-01: bandeja (ADMIN y AUXILIAR). Los abiertos, los más antiguos primero.
create function api.casos_revision_listar(
  p_estado text default 'ABIERTO',
  p_tipo text default null,
  p_limite integer default 50,
  p_desplazamiento integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  if p_estado is not null and p_estado not in ('ABIERTO', 'RESUELTO', 'DESCARTADO') then
    perform app.lanzar('estado_invalido', 'El estado debe ser ABIERTO, RESUELTO o DESCARTADO.', 422);
  end if;
  return jsonb_build_object(
    'total', (select count(*) from app.caso_revision c
               where (p_estado is null or c.estado = p_estado) and (p_tipo is null or c.tipo = p_tipo)),
    'abiertos', (select count(*) from app.caso_revision where estado = 'ABIERTO'),
    'limite', v_limite,
    'desplazamiento', v_desplazamiento,
    'filas', coalesce((
      select jsonb_agg(app.resumen_caso(t.id) order by t.orden)
        from (select c.id, row_number() over (
                       order by case when c.estado = 'ABIERTO' then c.creado_en end asc nulls last,
                                c.resuelto_en desc nulls last, c.id) as orden
                from app.caso_revision c
               where (p_estado is null or c.estado = p_estado) and (p_tipo is null or c.tipo = p_tipo)
               order by orden
               limit v_limite offset v_desplazamiento) t), '[]'::jsonb));
end;
$$;

-- RF-REV-01: resolución auditada.
create function api.caso_revision_resolver(p_operation_id uuid, p_caso_id uuid, p_estado text, p_resolucion text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_resolucion text := pg_catalog.btrim(coalesce(p_resolucion, ''));
  v_caso app.caso_revision;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  if p_estado is null or p_estado not in ('RESUELTO', 'DESCARTADO') then
    perform app.lanzar('estado_invalido', 'Indica si el caso queda RESUELTO o DESCARTADO.', 422);
  end if;
  if char_length(v_resolucion) < 3 or char_length(v_resolucion) > 500 then
    perform app.lanzar('resolucion_requerida', 'Describe qué se hizo o por qué se descarta (entre 3 y 500 caracteres).', 422);
  end if;
  v_contenido := jsonb_build_object('caso_id', p_caso_id, 'estado', p_estado, 'resolucion', v_resolucion);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'caso_revision.resolver', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v_caso from app.caso_revision where id = p_caso_id for update;
  if not found then
    perform app.lanzar('caso_no_encontrado', 'El caso no existe.', 404);
  end if;
  if v_caso.estado <> 'ABIERTO' then
    perform app.lanzar('caso_cerrado', 'Ese caso ya fue atendido.', 409);
  end if;

  v_antes := app.resumen_caso(v_caso.id);
  update app.caso_revision
     set estado = p_estado, resuelto_por = v_actor.id, resuelto_en = clock_timestamp(), resolucion = v_resolucion
   where id = v_caso.id;
  v_resultado := app.resumen_caso(v_caso.id);
  perform app.auditar('caso_revision.resolver', 'caso_revision', v_caso.id::text, v_antes, v_resultado, v_resolucion);
  perform app.idempotencia_registrar(p_operation_id, 'caso_revision.resolver', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Calendario: abre un caso al cambiar fechas con registros (§7.2)
-- -----------------------------------------------------------------------------
create or replace function api.calendario_excepcion_crear(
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
  -- §7.2: sobre fechas con registros, caso en revisión; nada se recalcula en silencio.
  v_resultado := v_resultado || jsonb_build_object('caso_revision_id', app.revisar_cambio_calendario(v_resultado, 'CREAR'));
  perform app.idempotencia_registrar(p_operation_id, 'calendario.excepcion_crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create or replace function api.calendario_excepcion_eliminar(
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
  v_antes := v_antes || jsonb_build_object('caso_revision_id', app.revisar_cambio_calendario(v_antes, 'ELIMINAR'));
  perform app.idempotencia_registrar(p_operation_id, 'calendario.excepcion_eliminar', v_contenido, v_antes);
  return v_antes;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.revisar_cambio_calendario(jsonb, text) from public, anon, authenticated, service_role;
revoke all on function app.resumen_caso(uuid) from public, anon, authenticated, service_role;
revoke all on function api.casos_revision_listar(text, text, integer, integer) from public, anon, authenticated, service_role;
revoke all on function api.caso_revision_resolver(uuid, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function api.casos_revision_listar(text, text, integer, integer) to authenticated;
grant execute on function api.caso_revision_resolver(uuid, uuid, text, text) to authenticated;
