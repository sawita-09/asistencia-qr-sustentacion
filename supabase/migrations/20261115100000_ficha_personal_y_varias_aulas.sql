-- =============================================================================
-- Ficha del personal y varias aulas por asignación docente
-- Requisitos: RF-ACC-01, RF-ACC-03, invariante 10 · Base Maestra §5 (matriz),
--             N-175, N-177 · revisión de la usuaria U2 y U5 (F13b)
-- Qué hace:
--   - api.personal_obtener: la ficha de una persona del personal (datos,
--     roles, estado, último ingreso y última actividad). El administrador
--     abre cualquiera; el auxiliar, solo la suya; el docente no tiene ficha.
--   - api.personal_actualizar_datos: además del administrador, el auxiliar
--     corrige sus propios nombres y apellidos (con motivo, igual que antes).
--   - api.asignaciones_docentes_crear: varias aulas del mismo año con el
--     mismo tipo y fechas, en una sola transacción: se guardan todas o
--     ninguna. Si alguna está inhabilitada o ya está asignada en esas fechas,
--     el mensaje nombra todas las que impiden guardar. Un registro de
--     auditoría por aula. Hasta 40 aulas; las repetidas cuentan una vez.
--   - api.asignacion_docente_crear (una sola aula) usa la misma regla
--     (app.crear_asignaciones_docentes) y conserva su respuesta y mensajes.
--   - Orden de bloqueo: la cuenta del docente y luego las aulas por id, igual
--     en las dos RPC; inhabilitar un aula bloquea solo el aula, así que no hay
--     ciclos.
-- Reversión:  recrear api.personal_actualizar_datos (20261019230100) y
--             api.asignacion_docente_crear (20261020100400); eliminar las
--             funciones nuevas (no toca datos).
-- =============================================================================

-- «a», «a y b», «a, b y c».
create function app.lista_legible(p_partes text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when cardinality(p_partes) <= 1 then p_partes[1]
    else array_to_string(p_partes[1:cardinality(p_partes) - 1], ', ') || ' y ' || p_partes[cardinality(p_partes)]
  end;
$$;

-- -----------------------------------------------------------------------------
-- Regla común de las asignaciones docentes (después de la idempotencia).
-- p_aula_ids llega sin repetidos y ordenado (orden de bloqueo).
-- -----------------------------------------------------------------------------
create function app.crear_asignaciones_docentes(
  p_actor_id uuid,
  p_cuenta_id uuid,
  p_aula_ids uuid[],
  p_tipo text,
  p_inicio date,
  p_fin date
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_docente app.cuenta;
  v_aula app.aula;
  v_aula_id uuid;
  v_anio_id uuid;
  v_anio app.anio_escolar;
  v_inicio date;
  v_fin date;
  v_varias boolean := cardinality(p_aula_ids) > 1;
  v_inhabilitadas text[];
  v_solapadas text[];
  v_id uuid;
  v_resultado jsonb := '[]'::jsonb;
begin
  -- Serializa las asignaciones de un mismo docente (además del EXCLUDE).
  v_docente := app.cuenta_personal_o_error(p_cuenta_id);
  if v_docente.estado <> 'ACTIVA' then
    perform app.lanzar('cuenta_inactiva', 'La cuenta del docente está desactivada.', 409);
  end if;
  if not ('DOCENTE' = any (app.roles_vigentes(p_cuenta_id))) then
    perform app.lanzar('docente_requerido', 'La cuenta no tiene el rol de docente.', 422);
  end if;

  foreach v_aula_id in array p_aula_ids loop
    v_aula := app.aula_o_error(v_aula_id);
    if v_anio_id is not null and v_aula.anio_id <> v_anio_id then
      perform app.lanzar('aulas_de_distintos_anios', 'Las aulas elegidas deben ser del mismo año escolar.', 422);
    end if;
    v_anio_id := v_aula.anio_id;
  end loop;

  select array_agg(app.nombre_aula(x.grado, x.seccion) order by x.grado, x.seccion) into v_inhabilitadas
    from app.aula x where x.id = any (p_aula_ids) and x.estado <> 'ACTIVA';
  if v_inhabilitadas is not null then
    if not v_varias then
      perform app.lanzar('aula_inhabilitada', 'El aula está inhabilitada.', 409);
    end if;
    perform app.lanzar('aula_inhabilitada', 'No se guardó nada: '
      || case when cardinality(v_inhabilitadas) = 1 then 'está inhabilitada ' else 'están inhabilitadas ' end
      || app.lista_legible(v_inhabilitadas) || '.', 409);
  end if;

  v_anio := app.anio_o_error(v_anio_id);
  perform app.exigir_anio_modificable(v_anio);
  v_inicio := coalesce(p_inicio, v_anio.inicio);
  v_fin := coalesce(p_fin, v_anio.fin);
  if v_inicio > v_fin then
    perform app.lanzar('rango_invalido', 'La fecha de inicio debe ser anterior o igual a la de fin.', 422);
  end if;
  if v_inicio < v_anio.inicio or v_fin > v_anio.fin then
    perform app.lanzar('vigencia_fuera_del_anio', 'La vigencia debe estar dentro del año escolar.', 422);
  end if;

  select array_agg(app.nombre_aula(x.grado, x.seccion) order by x.grado, x.seccion) into v_solapadas
    from app.aula x
   where x.id = any (p_aula_ids)
     and exists (select 1 from app.asignacion_docente d
                  where d.cuenta_id = p_cuenta_id and d.aula_id = x.id and d.tipo = p_tipo
                    and d.vigencia && daterange(v_inicio, v_fin, '[]'));
  if v_solapadas is not null then
    if not v_varias then
      perform app.lanzar('asignacion_se_solapa',
        'El docente ya tiene una asignación de ese tipo en esa aula durante esas fechas.', 409);
    end if;
    perform app.lanzar('asignacion_se_solapa', 'No se guardó nada: el docente ya tiene esa asignación en '
      || app.lista_legible(v_solapadas) || ' durante esas fechas.', 409);
  end if;

  for v_aula_id in select x.id from app.aula x where x.id = any (p_aula_ids) order by x.grado, x.seccion loop
    insert into app.asignacion_docente (cuenta_id, aula_id, tipo, vigencia, creada_por)
    values (p_cuenta_id, v_aula_id, p_tipo, daterange(v_inicio, v_fin, '[]'), p_actor_id)
    returning id into v_id;
    v_resultado := v_resultado || jsonb_build_array(app.resumen_asignacion_docente(v_id));
    perform app.auditar('asignacion_docente.crear', 'asignacion_docente', v_id::text, null, v_resultado -> -1);
  end loop;
  return v_resultado;
end;
$$;

create function api.asignaciones_docentes_crear(
  p_operation_id uuid,
  p_cuenta_id uuid,
  p_aula_ids uuid[],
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
  v_aulas uuid[];
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  if p_tipo is null or p_tipo not in ('CURSO', 'TUTORIA') then
    perform app.lanzar('tipo_invalido', 'El tipo debe ser CURSO o TUTORIA.', 422);
  end if;
  v_aulas := array(select distinct a from unnest(p_aula_ids) a order by a);
  if p_cuenta_id is null or cardinality(v_aulas) = 0 or array_position(v_aulas, null) is not null then
    perform app.lanzar('datos_incompletos', 'Indica el docente y al menos un aula.', 422);
  end if;
  if cardinality(v_aulas) > 40 then
    perform app.lanzar('demasiadas_aulas', 'Elige como máximo 40 aulas a la vez.', 422);
  end if;

  v_contenido := jsonb_build_object('cuenta_id', p_cuenta_id, 'aula_ids', to_jsonb(v_aulas), 'tipo', p_tipo,
                                    'inicio', p_inicio, 'fin', p_fin);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asignacion_docente.crear_varias', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_resultado := jsonb_build_object('asignaciones',
    app.crear_asignaciones_docentes(v_actor.id, p_cuenta_id, v_aulas, p_tipo, p_inicio, p_fin));
  perform app.idempotencia_registrar(p_operation_id, 'asignacion_docente.crear_varias', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- Una sola aula: misma regla, misma respuesta y mismos mensajes que antes.
create or replace function api.asignacion_docente_crear(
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
  v_contenido jsonb;
  v_previo jsonb;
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

  v_resultado := app.crear_asignaciones_docentes(v_actor.id, p_cuenta_id, array[p_aula_id], p_tipo, p_inicio, p_fin) -> 0;
  perform app.idempotencia_registrar(p_operation_id, 'asignacion_docente.crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Ficha del personal (N-175)
-- -----------------------------------------------------------------------------
create function api.personal_obtener(p_cuenta_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ficha jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  if not (app.roles_vigentes(v_actor.id) && array['ADMIN']) and p_cuenta_id is distinct from v_actor.id then
    perform app.lanzar('permiso_denegado', 'Solo puedes ver tu propia ficha.', 403);
  end if;
  v_ficha := app.resumen_personal(p_cuenta_id);
  if v_ficha is null then
    perform app.lanzar('cuenta_no_encontrada', 'No existe esa cuenta de personal.', 404);
  end if;
  return v_ficha || jsonb_build_object('ultima_actividad',
    (select max(s.ultima_actividad_humana) from app.sesion_actividad s where s.cuenta_id = p_cuenta_id));
end;
$$;

-- El auxiliar corrige sus propios nombres (N-175); el resto, igual que en 20261019230100.
create or replace function api.personal_actualizar_datos(
  p_operation_id uuid,
  p_cuenta_id uuid,
  p_nombres text,
  p_apellidos text,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_nombres text;
  v_apellidos text;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  if not (app.roles_vigentes(v_actor.id) && array['ADMIN']) and p_cuenta_id is distinct from v_actor.id then
    perform app.lanzar('permiso_denegado', 'Solo puedes corregir tus propios nombres.', 403);
  end if;
  v_nombres := app.normalizar_nombre(p_nombres);
  v_apellidos := app.normalizar_nombre(p_apellidos);
  v_motivo := app.exigir_motivo(p_motivo);

  v_contenido := jsonb_build_object('cuenta_id', p_cuenta_id, 'nombres', v_nombres,
                                    'apellidos', v_apellidos, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'personal.actualizar_datos', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform app.cuenta_personal_o_error(p_cuenta_id);
  v_antes := app.resumen_personal(p_cuenta_id);
  update app.cuenta set nombres = v_nombres, apellidos = v_apellidos
   where id = p_cuenta_id and (nombres, apellidos) is distinct from (v_nombres, v_apellidos);
  v_resultado := app.resumen_personal(p_cuenta_id);

  if v_antes is distinct from v_resultado then
    perform app.auditar('personal.actualizar_datos', 'cuenta', p_cuenta_id::text, v_antes, v_resultado, v_motivo);
  end if;

  perform app.idempotencia_registrar(p_operation_id, 'personal.actualizar_datos', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios (create or replace conserva los de las funciones existentes)
-- -----------------------------------------------------------------------------
revoke all on function app.lista_legible(text[]) from public, anon, authenticated, service_role;
revoke all on function app.crear_asignaciones_docentes(uuid, uuid, uuid[], text, date, date)
  from public, anon, authenticated, service_role;
revoke all on function api.asignaciones_docentes_crear(uuid, uuid, uuid[], text, date, date)
  from public, anon, authenticated, service_role;
revoke all on function api.personal_obtener(uuid) from public, anon, authenticated, service_role;

grant execute on function api.asignaciones_docentes_crear(uuid, uuid, uuid[], text, date, date) to authenticated;
grant execute on function api.personal_obtener(uuid) to authenticated;
