-- =============================================================================
-- El docente ve a sus estudiantes y la tutora gestiona carnets antes del primer día
-- Requisitos: RF-EST-07, RF-QR-03, RF-QR-04 · Base Maestra §5 (matriz), N-216
--             (decidido el 12-11-2026 al preparar el piloto; precisa N-214)
-- Qué hace:
--   Con la nómina cargada para un año que todavía no empieza, el docente no
--   veía a ningún estudiante y la tutora no podía emitir los carnets de su
--   aula hasta el primer día. Desde ahora, antes del primer día del año valen
--   las asignaciones de ese día:
--   - app.estudiante_de_mis_aulas(cuenta, estudiante): el estudiante está en
--     un aula del docente hoy o, si el año del aula todavía no empieza, lo
--     estará su primer día (junto con app.aulas_asignadas_al_empezar).
--     La usan api.estudiantes_buscar y api.estudiante_obtener para el docente.
--   - app.aula_para_carnet(estudiante, fecha): el aula vigente o, si no tiene,
--     la próxima. La usan api.credenciales_emitir y api.credencial_historial
--     para decidir el ámbito (antes, sin aula vigente, solo pasaban el
--     administrador y el auxiliar); el lote guarda ahora esa aula.
--   - app.exigir_carnets_en_aula: para la tutora cuentan sus tutorías de hoy o
--     las del primer día.
--   Con el año ya empezado el docente ve lo mismo que antes. El administrador
--   y el auxiliar no cambian. La asistencia, la relación diaria, las
--   incidencias y las alertas siguen dependiendo de la fecha de cada registro.
-- Reversión:  recrear api.estudiantes_buscar (20261027100000),
--             api.estudiante_obtener (20261021100200),
--             app.exigir_carnets_en_aula, api.credenciales_emitir y
--             api.credencial_historial (20261024100000); eliminar
--             app.estudiante_de_mis_aulas y app.aula_para_carnet.
-- =============================================================================

create function app.estudiante_de_mis_aulas(p_cuenta_id uuid, p_estudiante_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from app.asignacion_estudiante s
      join app.anio_escolar a on a.id = s.anio_id
     where s.estudiante_id = p_estudiante_id
       and s.vigencia @> greatest(app.fecha_escolar(), a.inicio)
       and s.aula_id in (select app.aulas_asignadas_al_empezar(p_cuenta_id)));
$$;
comment on function app.estudiante_de_mis_aulas(uuid, uuid) is
  'N-216: el estudiante está en un aula del docente hoy o, si el año todavía no empieza, lo estará su primer día.';

create function app.aula_para_carnet(p_estudiante_id uuid, p_fecha date)
returns uuid
language sql
stable
set search_path = ''
as $$
  select s.aula_id from app.asignacion_estudiante s
   where s.estudiante_id = p_estudiante_id and upper(s.vigencia) > p_fecha
   order by lower(s.vigencia)
   limit 1;
$$;
comment on function app.aula_para_carnet(uuid, date) is
  'N-214, N-216: aula vigente del estudiante en la fecha o, si no tiene, la de su próxima asignación.';

create or replace function api.estudiantes_buscar(
  p_buscar text default null,
  p_aula_id uuid default null,
  p_anio_id uuid default null,
  p_fecha date default null,
  p_limite integer default 50,
  p_desplazamiento integer default 0,
  p_grado integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_sensible boolean;
  v_hoy date := app.fecha_escolar();
  v_fecha date;
  v_terminos text[];
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_total integer;
  v_filas jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_sensible := app.roles_vigentes(v_actor.id) && array['ADMIN', 'AUXILIAR'];
  -- El docente consulta solo el día de hoy (no puede recorrer otras fechas).
  v_fecha := case when v_sensible then coalesce(p_fecha, v_hoy) else v_hoy end;

  if nullif(app.texto_busqueda(p_buscar), '') is not null then
    select array_agg(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(t, '\', '\\'), '%', '\%'), '_', '\_'))
      into v_terminos
      from pg_catalog.regexp_split_to_table(app.texto_busqueda(p_buscar), ' ') as t;
  end if;

  with filtradas as (
    select e.id, e.numero, app.texto_busqueda(e.apellidos) as orden_apellidos,
           app.texto_busqueda(e.nombres) as orden_nombres
      from app.estudiante e
     -- Aula: vigente en la fecha o próxima (una incorporación con fecha efectiva futura).
     where (p_aula_id is null or exists (select 1 from app.asignacion_estudiante t
                                          where t.estudiante_id = e.id and t.aula_id = p_aula_id
                                            and upper(t.vigencia) > v_fecha))
       and (p_anio_id is null or exists (select 1 from app.asignacion_estudiante t
                                          where t.estudiante_id = e.id and t.anio_id = p_anio_id))
       -- Grado: con la misma regla que el aula (vigente en la fecha o próxima), dentro del año elegido.
       and (p_grado is null or exists (select 1 from app.asignacion_estudiante t
                                        join app.aula x on x.id = t.aula_id
                                        where t.estudiante_id = e.id and x.grado = p_grado
                                          and (p_anio_id is null or t.anio_id = p_anio_id)
                                          and upper(t.vigencia) > v_fecha))
       -- Docente: sus aulas de hoy o, antes del primer día del año, las de ese día (N-216).
       and (v_sensible or app.estudiante_de_mis_aulas(v_actor.id, e.id))
       and (v_terminos is null or not exists (
             select 1 from unnest(v_terminos) as q(termino)
              where not (
                app.texto_busqueda(e.apellidos || ' ' || e.nombres) like '%' || q.termino || '%'
                or pg_catalog.lower(e.codigo) like '%' || q.termino || '%'
                or (v_sensible and exists (
                      select 1 from app.documento_estudiante d
                       where d.estudiante_id = e.id and d.estado = 'VIGENTE'
                         and pg_catalog.lower(d.numero) like '%' || q.termino || '%')))))
  )
  select (select count(*)::integer from filtradas),
         coalesce((select jsonb_agg(app.resumen_estudiante(p.id, v_sensible, v_fecha)
                                    order by p.orden_apellidos, p.orden_nombres, p.numero)
                     from (select * from filtradas
                            order by orden_apellidos, orden_nombres, numero
                            limit v_limite offset v_desplazamiento) p), '[]'::jsonb)
    into v_total, v_filas;

  return jsonb_build_object('total', v_total, 'limite', v_limite, 'desplazamiento', v_desplazamiento,
                            'fecha', v_fecha, 'filas', v_filas);
end;
$$;

create or replace function api.estudiante_obtener(p_estudiante_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_hoy date := app.fecha_escolar();
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  if app.roles_vigentes(v_actor.id) && array['ADMIN', 'AUXILIAR'] then
    if not exists (select 1 from app.estudiante where id = p_estudiante_id) then
      perform app.lanzar('estudiante_no_encontrado', 'No existe ese estudiante.', 404);
    end if;
    return app.detalle_estudiante(p_estudiante_id);
  end if;

  -- Docente: solo estudiantes de sus aulas de hoy (o del primer día, si el año aún no empieza,
  -- N-216), sin datos sensibles.
  if not app.estudiante_de_mis_aulas(v_actor.id, p_estudiante_id) then
    perform app.lanzar('estudiante_no_encontrado', 'No existe ese estudiante.', 404);
  end if;
  return app.resumen_estudiante(p_estudiante_id, false, v_hoy);
end;
$$;

create or replace function app.exigir_carnets_en_aula(p_actor app.cuenta, p_aula_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if app.roles_vigentes(p_actor.id) && array['ADMIN', 'AUXILIAR'] then
    return;
  end if;
  if p_aula_id is null
     or not exists (select 1 from app.aulas_asignadas_al_empezar(p_actor.id, 'TUTORIA') a where a = p_aula_id) then
    perform app.lanzar('permiso_denegado', 'Solo puedes gestionar los carnets de tus aulas de tutoría.', 403);
  end if;
end;
$$;

create or replace function api.credenciales_emitir(
  p_operation_id uuid,
  p_items jsonb,
  p_reposicion boolean,
  p_motivo text,
  p_huella_lote text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_hoy date := app.fecha_escolar();
  v_motivo text;
  v_ids uuid[];
  v_hashes text[];
  v_contenido jsonb;
  v_previo jsonb;
  v_item record;
  v_aulas uuid[];
  v_aula uuid;
  v_lote_id uuid;
  v_anterior app.credencial;
  v_cred_id uuid;
  v_emitidas jsonb := '[]'::jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], true);
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    perform app.lanzar('items_requeridos', 'Indica al menos un estudiante.', 422);
  end if;
  if jsonb_array_length(p_items) > 200 then
    perform app.lanzar('demasiados_items', 'Se emiten como máximo 200 carnets por vez.', 422);
  end if;
  if p_huella_lote is null or p_huella_lote !~ '^[0-9a-f]{64}$' then
    perform app.lanzar('huella_invalida', 'La huella del lote no es válida.', 422);
  end if;
  v_motivo := case when coalesce(p_reposicion, false) then app.exigir_motivo(p_motivo) else null end;

  select array_agg((i ->> 'estudiante_id')::uuid order by i ->> 'estudiante_id'),
         array_agg(i ->> 'token_hash')
    into v_ids, v_hashes
    from jsonb_array_elements(p_items) i;
  if exists (select 1 from unnest(v_hashes) h where h is null or h !~ '^[0-9a-f]{64}$')
     or (select count(distinct h) from unnest(v_hashes) h) <> cardinality(v_hashes) then
    perform app.lanzar('token_invalido', 'Las huellas de los tokens no son válidas o se repiten.', 422);
  end if;
  if (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then
    perform app.lanzar('estudiante_repetido', 'Un estudiante aparece más de una vez.', 422);
  end if;

  -- Idempotencia sobre el contenido de negocio (no sobre los tokens, que cambian en cada intento).
  v_contenido := jsonb_build_object('estudiantes', to_jsonb(v_ids), 'reposicion', coalesce(p_reposicion, false), 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'credencial.emitir', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  -- Serializa por estudiante (E-08): dos reposiciones a la vez nunca dejan dos activas.
  perform 1 from app.estudiante where id = any (v_ids) order by id for update;
  if (select count(*) from app.estudiante where id = any (v_ids)) <> cardinality(v_ids) then
    perform app.lanzar('estudiante_no_encontrado', 'Uno de los estudiantes no existe.', 404);
  end if;

  for v_item in
    select (i ->> 'estudiante_id')::uuid as estudiante_id, i ->> 'token_hash' as token_hash
      from jsonb_array_elements(p_items) i
  loop
    -- El aula vigente o, si todavía no empieza, la próxima (N-214, N-216).
    v_aula := app.aula_para_carnet(v_item.estudiante_id, v_hoy);
    if v_aula is null then
      perform app.lanzar('estudiante_sin_asignacion',
        'Uno de los estudiantes no tiene asignación vigente ni próxima: no se le emite carnet.', 409);
    end if;
    perform app.exigir_carnets_en_aula(v_actor, v_aula);
    v_aulas := array_append(v_aulas, v_aula);
  end loop;

  insert into app.lote_credencial (tipo, aula_id, cantidad, motivo, huella_lote, emitido_por)
  values (case when coalesce(p_reposicion, false) then 'REPOSICION' else 'EMISION' end,
          case when (select count(distinct a) from unnest(v_aulas) a) = 1 then v_aulas[1] end,
          cardinality(v_ids), v_motivo, p_huella_lote, v_actor.id)
  returning id into v_lote_id;

  for v_item in
    select (i ->> 'estudiante_id')::uuid as estudiante_id, i ->> 'token_hash' as token_hash
      from jsonb_array_elements(p_items) i
  loop
    select * into v_anterior from app.credencial
     where estudiante_id = v_item.estudiante_id and estado = 'ACTIVA' for update;
    if found then
      if not coalesce(p_reposicion, false) then
        perform app.lanzar('credencial_ya_activa',
          'Uno de los estudiantes ya tiene un carnet activo. Usa la reposición para reemplazarlo.', 409);
      end if;
      update app.credencial
         set estado = 'REVOCADA', revocada_en = clock_timestamp(), revocada_por = v_actor.id, motivo_revocacion = v_motivo
       where id = v_anterior.id;
    end if;

    insert into app.credencial (estudiante_id, token_hash, lote_id, emitida_por, credencial_anterior_id)
    values (v_item.estudiante_id, v_item.token_hash, v_lote_id, v_actor.id,
            case when found then v_anterior.id end)
    returning id into v_cred_id;

    perform app.auditar(
      case when coalesce(p_reposicion, false) then 'credencial.reponer' else 'credencial.emitir' end,
      'credencial', v_cred_id::text,
      case when v_anterior.id is not null then app.resumen_credencial(v_anterior.id) end,
      app.resumen_credencial(v_cred_id), v_motivo);

    v_emitidas := v_emitidas || (app.datos_carnet(v_item.estudiante_id, v_hoy)
                                 || jsonb_build_object('credencial_id', v_cred_id));
    v_anterior := null;
  end loop;

  v_resultado := jsonb_build_object(
    'lote_id', v_lote_id,
    'tipo', case when coalesce(p_reposicion, false) then 'REPOSICION' else 'EMISION' end,
    'huella_lote', p_huella_lote,
    'emitido_en', now(),
    'institucion', (select jsonb_build_object('numero_ie', numero_ie, 'nombre_ie', nombre_ie) from app.institucion where id),
    'emitidas', v_emitidas);
  perform app.idempotencia_registrar(p_operation_id, 'credencial.emitir', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create or replace function api.credencial_historial(p_estudiante_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  perform app.estudiante_o_error(p_estudiante_id);
  perform app.exigir_carnets_en_aula(v_actor, app.aula_para_carnet(p_estudiante_id, app.fecha_escolar()));
  return coalesce((select jsonb_agg(app.resumen_credencial(c.id) order by c.emitida_en desc)
                     from app.credencial c where c.estudiante_id = p_estudiante_id), '[]'::jsonb);
end;
$$;

revoke all on function app.estudiante_de_mis_aulas(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function app.aula_para_carnet(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.exigir_carnets_en_aula(app.cuenta, uuid) from public, anon, authenticated, service_role;
revoke all on function api.estudiantes_buscar(text, uuid, uuid, date, integer, integer, integer) from public, anon, authenticated, service_role;
revoke all on function api.estudiante_obtener(uuid) from public, anon, authenticated, service_role;
revoke all on function api.credenciales_emitir(uuid, jsonb, boolean, text, text) from public, anon, authenticated, service_role;
revoke all on function api.credencial_historial(uuid) from public, anon, authenticated, service_role;
grant execute on function api.estudiantes_buscar(text, uuid, uuid, date, integer, integer, integer) to authenticated;
grant execute on function api.estudiante_obtener(uuid) to authenticated;
grant execute on function api.credenciales_emitir(uuid, jsonb, boolean, text, text) to authenticated;
grant execute on function api.credencial_historial(uuid) to authenticated;
